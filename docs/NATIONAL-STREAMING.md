# National coordinates and transactional package streaming

## Acceptance scope

This increment implements the coordinate and loading machinery needed by D01 and G02/G03/G15/G24. It does **not** establish any complete release gate. The committed Ottawa-v2 candidate covers 5,844,195.535394364 metres of canonical chainage in 234 source packages. Its 521,166 sample rows still contain null verified road-surface heights. Those packages retain false road/collision/production readiness, unresolved structure and town coverage, and their offline publication policy.

`national-data.ts` reads that actual source schema, including its separately labelled ground observations and reconstruction candidates. It never replaces a missing verified road height with ground or a numeric reconstruction candidate. The future `verified-national-world-*` schema kind is an explicit promotion boundary, not permission to relabel a candidate: promotion requires source, reconstructed surfaces, road/structure/town continuity, collision and visual evidence. The current runtime is still the previously installed Horseshoe Bay excerpt; no national package has been published to it by this increment.

**The race today.** This file describes the tile coordinator as it was first built, for one package. The race
from Horseshoe Bay to Borden-Carleton streams 2,671 tiles of 47 packages through it. The packages
themselves load on demand, and a baked index and centreline stand in for them until then:
[RACE-ROUTE.md](RACE-ROUTE.md#loading).

## Exact coordinate contract

### Check the refined height proposals offline

The original national packages reference the first Ottawa-v2 road profile.
The `national-overlays-ottawa-v2-refined-v1` directory pairs each package with
the later native-repair profile. An overlay records the base tile hash, refined
profile hash, distance along the route, profile index and proposed heights in
both vertical datums. Neither height is a verified road surface.

From the repository root, run `python3 tools/geodata/audit_refined_overlays.py`.
It needs Python 3 and the checked-in geography, not a network connection. The
audit walks consecutive source observations independently of the packager and
checks every output station. It should report 234 packages, 233 equal seams
and 1,077 rows without a numeric proposal out of 521,166 rows including seams.
`verifiedRoadSamples` must still be zero. Consult each referenced profile's
`blockingReasons` and its adjacent `transitionAudits` before using its heights.

To reproduce the overlays, run `python3 tools/geodata/package_refined_overlays.py`.
It checks existing output bytes rather than replacing a conflicting file.
Do not copy these files into `public/world`.

### Reference frames

`LocalFrame` uses WGS84 ECEF Cartesian metres and local **east/up/north** axes. The affine point conversion and direction conversion are separate:

```ts
const oldFrame = new LocalFrame(oldOrigin);
const newFrame = new LocalFrame(newOrigin);
const change = oldFrame.transformTo(newFrame);
const position = change.point(oldPosition);
const linearVelocity = change.direction(oldLinearVelocity);
const angularVelocity = change.direction(oldAngularVelocity);
const rotation = change.rotation(oldRotation);
```

`change` contains a unit-scale 3×3 rotation matrix, translation and quaternion. Point conversion is `R*p+t`; both velocities, directions, gravity and forces use `R*v`. Quaternion conversion premultiplies the old body orientation by the frame quaternion. `rebaseKinematics` returns these four converted fields while preserving all other fields, including resource, damage and time values. Body-local wheel/suspension coordinates remain body-local; do not rotate them twice.

`localToEcef` and `ecefToLocal` operate directly on Cartesian coordinates. No geographic approximation or geodetic inverse is used during a frame change. The local origin and cached ECEF origin are copied and frozen. EUN is an axis permutation of the usual ENU convention; changing between two EUN frames is a proper rotation with determinant +1. Tests reject scaled and reflected matrices and exercise the quaternion branches, polar origins and national extent.

The independent published numerical example comes from [PROJ's geocentric/topocentric documentation](https://proj.org/en/stable/operations/conversions/topocentric.html), which describes the EPSG 9836/9837 conversion. Its ENU output is explicitly reordered to EUN in the regression test. Numerical round-trip errors in our tests measure floating-point implementation behavior; they are not claims about the geographic source's surveying accuracy or coordinate epoch.

## Loading and installation contract

Create `NationalStreamingCoordinator` with a manifest, initial origin, URL resolver and an installer. Package URLs remain an injected mapping because the existing files are offline build evidence. Serving a `.gz` file must yield the same stored compressed bytes after HTTP transfer decoding; do not accidentally configure a second automatic gzip decode that changes the bytes being hashed.

```ts
const coordinator = new NationalStreamingCoordinator(manifest, {
  origin,
  resolveUrl: tile => approvedPublicUrl(tile),
  installer: {
    async prepare(tile, context) {
      // Allocate verified source meshes in context.frame, outside the live world.
      // Observe context.signal; obey context.maximumResidentBytes.
      return {
        tileId: tile.id,
        sourceContentSha256: descriptor.contentSha256,
        residentBytes: accountedAllocation,
        commit() { /* Install actual colliders and return their disposal lease. */ },
        discard() { /* Dispose staging and undo any partial failed commit. */ },
      };
    },
  },
});
```

The code snippet specifies adapter responsibilities; it is not a production installer. The opt-in Horseshoe Bay pilot implements those responsibilities for two tiles. Each tile stores a road, shoulder and terrain mesh in its own local frame. The loader checks the road and shoulder endpoints in Earth-centred coordinates to within 2 mm before installing either tile. It then converts the vertices into the excerpt frame and passes the same mesh to Babylon and Rapier. This exercises mesh-frame conversion, not a live rotation of the simulation frame.

The adapter must account for its own allocations and return a lease only after all critical collision is installed. `commit`, `discard`, lease `dispose` and rebase callbacks must be synchronous at the mutation boundary. Disposers must be idempotent. A partial commit must be reversible by `discard`. There is no public `markCollisionReady` method.

Before invoking the installer, the coordinator validates the manifest, package identity, exact compressed and decompressed byte counts and SHA-256 hashes, field units, finite geographic values, canonical coverage, maximum source spacing, local horizontal scale and adjacent ECEF seams. Stream readers stop at the declared byte bound, including gzip expansion. Every adjoining package needed for a demand loads and passes its seam check before any newly requested collision commits. Independent ceilings prevent a manifest from declaring arbitrarily large single packages.

`prepareCoverage({chainage, velocityMps, latencySeconds, brakingDecelerationMps2})` covers the signed direction of travel, configured retention distance, measured loading latency with a two-second allowance, and `v²/(2a)` stopping distance. The caller must supply a conservative deceleration for the actual weather/surface. A false readiness result requires the game to prevent entry into absent collision coverage; the coordinator never supplies substitute ground. Missing, corrupt or unsafe packages throw and leave previously installed near collision pinned.

Repeated requests for the same pending tile set share one preparation. Changed demand, a frame change, `clear` or `dispose` invalidates the generation and aborts old requests. A stale stage is discarded and cannot commit into a new frame. Reservations remain charged until asynchronous work actually settles, even if a custom fetcher or installer ignores cancellation, so ignored aborts cannot create unbounded parallel allocation. The next request can fail its budget while that bounded obsolete work settles.

The resident tile count and accounted source/installation bytes are bounded. The source allowance is compressed bytes plus four times serialized JSON bytes; this is a conservative engineering allowance, **not** a measured JavaScript heap size. Installation accounting is provided by the real allocator and has a hard per-tile and total cap. Current near collision remains pinned until all new near coverage is ready. If their union cannot fit, loading fails rather than removing the current road. Once replacement coverage is ready, old leases are disposed. `clear` attempts every disposer even when one fails.

## Atomic full-frame changes

Call `coordinator.rebase(newOrigin, adapter)` between fixed simulation ticks. The adapter's synchronous `prepare(change, {oldFrame,newFrame,installed})` must capture all affected state without mutation and return `commit` and `rollback` functions. `commit` must transform all live dynamic bodies, static collision bodies, their linear and angular velocities, render parents, camera/listener state, pending local effects and any local cached route positions exactly once. The immutable geographic source samples remain unchanged. Preserve vehicle resources, chassis/body-local state, opponent identity, elapsed time and canonical chainage.

The coordinator changes its current frame only after successful commit. A partial failure calls rollback and retains the old frame. If rollback fails, readiness becomes unavailable and the instance stays poisoned: clearing package leases cannot prove that dynamic-body coordinates were restored. Recreate the world and coordinator from a known snapshot. An asynchronous commit is rejected for the same reason. This replaces neither the actual application adapter nor its required adversarial integration audit.

## Executed evidence and remaining work

- `world-national-final-tests.json`: 23 focused coordinate/streaming tests pass, including actual synthetic Rapier triangle installation, ray hits, moving-body velocity/orientation rebase and disposal.
- `world-national-source-walk-tests.json` and `world-national-source-walk.json`: all 234 real Ottawa-v2 packages traverse the same decoder, with both hashes, all 521,166 samples, adjacent seams and local metric scale checked. All samples remain unresolved for verified road height; zero packages are installation-eligible.
- The initial all-package walk measured maximum source sample spacing 11.999991800636053 m, maximum absolute local horizontal scale discrepancy 0.000005491510812305478 m, zero ECEF endpoint seam separation, and maximum local/ECEF round-trip error 0.000000001337510218503426 m. These are numerical comparisons of existing source data, not surveyed road/structure accuracy.
- `world-national-adversarial-before-tests.json` retains two reproduced failures: three identical pending requests caused three fetches and canceled their predecessors; `clear` erased a failed frame rollback and incorrectly permitted readiness again. Both have focused passing regressions after repair.
- `world-national-existing-regressions.json` records the separate existing geodesy/tile/terrain/excerpt road/actual physics regression run. The audit JSON contains exact counts and source hashes; no numerical vehicle acceptance is inferred from the coordinate tests.

Still required: source-supported road profile and structure seam reconciliation; documented lane/width/camber estimates; actual shared road/terrain/bridge/tunnel meshes; bounded application renderer/Rapier installation and full-frame adapter; whole-town routes and scenery; real national streamed simulation traversal; representative browser driving, visuals and measured performance. No readiness or release gate is promoted by the source-package walk.
