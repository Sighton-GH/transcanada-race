# Adding a highway leg

One command makes everything the game reads about a route, for this highway or any other road:

```
npm run make:leg -- --route tools/legs/highway-1.json
npm run make:leg -- --route tools/legs/birch.json
```

`highway-1.json` is the highway in the game. `birch.json` is a made-up road of 10 km with a river, a bridge, a tunnel, a junction
on the joint of two tiles and a hill of 8%: it shows that nothing depends on Highway 1. **Run it in a copy of the repository**
(`git worktree add --detach ../roads`), because it replaces the active route in `src/`.

A route file holds the legs in road order (or names their file) and, under `generator`, what the tools need to know about it: the
highway's own numbers and road classes, regions and where they end, roadside files, signs, structures, snow sheds, and the
places that need a hand-made answer. Nothing of the kind belongs in the tools themselves. Fields that a road leaves out are empty.

What it runs, in this order: legs, active route, protection, signs, structures, roadside, mapped land, ramps and crossroads,
places, land fitted to the road, water levels, map check. Good to know:

- **Python** needs numpy, scipy, pyproj and shapely 2.1 or newer for the water levels.
- **Large inputs** that are not in the repository stand under `offline` with their SHA-256. When they are missing, the mapped
  land in the packages stays as it is and the command says so. A different file stops it.
- **It goes on where it stopped** when the same command is run again. It starts over when a script, an input or the route file
  has changed, or when something else has replaced what it wrote. `--restart` starts over in any case.
- **`--check`** builds the route again in a copy and names every stored file that comes out different. Nothing in the checkout changes.
- **`--no-audit`** leaves out the map check at the end, which takes longest.
- **`--reference <checkout>`** compares the packages with another checkout, file by file.
- The last step is the map check. It ends with an error as long as it finds faults that are not in `tools/audit/known-faults.json`;
  the route is built all the same.

Run `npm run audit:map -- --leg <route-id>` then `npm run audit:map`. For a global kilometre range use `-- --from 440 --to 470`. Archive audit-map.json outside the checkout. Every finding fails the command, including existing faults.

* Grade exceeds 12% or changes faster than two percentage points per five metres. Inspect the constrained profile and both approach anchors.
* Missing wing or isolated deck means the span or footing needs review against the lower route. Inspect both edges before extending a span.
* Overlap means a majority of one source footprint appears inside another. Compare source IDs before regenerating the roadside.

Add further checks to inspect(section) in scripts/audit-map.mjs. Report local metres and signed lateral distance. Water checks sample polygon interiors every 32 m. Wire checks flag unmatched cell edges and single poles. Verify rendered water, terminal poles, object support and triangle intersections separately.

To inspect alternate geometry run `npm run audit:map -- --trial roads:d,ends:c,rivers:b`. The launch estimate follows a point in both directions at 50, 100 and 200 km/h. The thresholds are 30 cm at 50 and 100 and 2 m at 200. Treat these as screening estimates. Check suspension separately.

The command streams overlapping tile windows through the installer without a browser. Ground gaps, doubled sheets and pavement intrusion come from ground-audit. Solid coverage uses solid-check. Loose wire means a thin segment ends away from another segment or post. Review terminal poles. Floating bases use support heights under local solids. Coplanar area compares triangles from different surface families. Run on a short range before scheduling the full map.
audit-water.json records estimated mapped area, final sheet area in square metres and missing fraction per installed tile. Deficits over 3% fail the audit.

For a second pass use `npm run audit:map -- --trial roads:f,ends:d,rivers:d,lots:b,slopes:c,towns:b,seams:b`. Compare rejection counts and inspect the reported steep lot edges, matching-material roof overlaps and water deficits in audit-water.json. The coverage estimate uses mapped terrain vertices and projected sheet area. Confirm small channels and protected ground separately.
