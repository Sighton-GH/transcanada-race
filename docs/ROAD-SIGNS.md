# Road signs (Hope drive)

Highway 1 eastbound from Horseshoe Bay to Hope carries road signs drawn for the game in the
style of BC (MUTCDC) highway signs. Code: `src/world/road-signs.ts` (what stands where),
`src/world/road-sign-meshes.ts` (faces, backs, posts and cantilevers of a streamed tile),
`src/render/road-sign-art.ts` (the faces, drawn on a canvas) and `src/render/road-sign-atlas.ts`
(texture pages). Tests: `tests/road-signs.test.ts`, `tests/road-sign-tiles.test.ts` and a case
in `tests/world-streamed-render.test.ts`.

## What stands on the road

| Sign | Where | Status |
| --- | --- | --- |
| Exit advance (EXIT tab, route shields, legend, distance) | about 1 km before the gore, halfway back to the last crossroad where exits are closer, and 2 km where an exit has more than 3 km of room | exit and kilometre sourced, legend wording and position modelled |
| Exit direction (EXIT tab, legend, up-right arrow) | at the gore | gore surveyed where the corridor has the interchange, otherwise 400 m before the crossroad (modelled) |
| EXIT gore sign | in the painted gore of each surveyed interchange's eastbound exit | surveyed interchanges with an eastbound off-ramp only (exits 7, 18 and 37 are westbound-only and get none); a split exit such as 29A/29B or 119A/119B signs as its list number (29, 119) |
| Next exits (three rows, distances) | after each on-ramp west of 216 Street (km 62) | modelled, after the format seen in Burnaby |
| Town distances (Langley, Abbotsford, Chilliwack, Hope) | after exits 61, 73, 92, 109, 135 and 153 | modelled, distances to the exit that serves the town |
| Trans-Canada route marker (EAST over the maple leaf shield) | after on-ramps with room | modelled |
| Speed limit | where each zone starts, then every 5 km | see below |
| Community boundary | at municipal boundaries (after the bridge where the line is mid-river) | Vancouver at the Ironworkers bridge and Burnaby at Boundary Road sourced, the others modelled |
| Curve warning | 180 m before curves tighter than about 420 m (100 km/h), 330 m (90) or 250 m (80), from the route's own heading | modelled |
| Deer warning | km 141 and 156 | modelled |

Overhead cantilevers carry the exit and next-exit signs west of km 62.5 (the multi-lane metro
freeway); east of it they are ground mounted. Overhead panels hang over the right lane with
their lowest edge 5.4 m above the road; ground signs stand 2.5 m clear of the paved edge with
their lowest edge 2 m above the road or ground. Signs keep 70 m apart, move off bridges and
tunnels, and step outward past ramp pavement. About 240 signs, 175 different faces.

## Sources

- **Exit numbers and roads.** BC Ministry of Transportation and Infrastructure, highway exits
  list (exit numbers are kilometres east of Horseshoe Bay):
  https://www2.gov.bc.ca/gov/content/transportation/transportation-reports-and-reference/reference-information/highway-exits
- **Kilometre of each crossroad.** The Highway 1 exit list on Wikipedia (CC BY-SA facts).
  Exits left out: 0 (at the start line), 15 and 120 (westbound), 28B, 49 and 59 (HOV only), 38
  (transit only).
- **Kilometre to chainage.** Interpolated between features both share: the Ironworkers Memorial
  bridge ends (22865 and 24196 m), the Cassiar tunnel (25120 to 25844 m), the Port Mann bridge
  ends (44564 and 46631 m), and exit 66. The nine surveyed interchanges sit within 250 m of
  where this puts them (tested).
- **Speed limits.** 80 km/h on the North Shore (news reports of enforcement in the 80 km/h zone);
  100 km/h from Whatcom Road to Hope (BC government, November 2018, rolled back from 110):
  https://news.gov.bc.ca/releases/2018TRAN0187-002139. Modelled: 80 km/h in West Vancouver,
  90 km/h from the Ironworkers bridge to the Port Mann bridge, 100 km/h from the Port Mann bridge
  to Whatcom Road. `postedSpeedKmh(chainage)` reports them; traffic and the wanted level do not
  read it yet.
- **Appearance.** Street-level imagery was looked at as a reference only (overhead "next exits"
  panels in Burnaby, ground guide signs and a blue services sign in Abbotsford, gantries at
  Hope). Nothing is traced or copied: every face is drawn by `road-sign-art.ts` with generic
  sans-serif lettering, and the maple leaf and route shields are simplified drawings.
- OpenStreetMap `traffic_sign` and `destination` tags were not used: Overpass could not be
  reached from the session that built this.

## Rendering

Faces are drawn once into 512 x 256 slots of 2048 x 2048 canvas pages (32 faces a page, about
21 MB with mipmaps), shared by signs that look the same and freed when the last tile using
them is removed. A page is added only when every slot is taken; two to three pages cover six
resident tiles in the metro. The faces cut out their shape (alpha test), are culled from behind
so they never read mirrored, and add 16 % of their own colour as emission so they stay legible
in low light (a stand-in for retroreflective sheeting; there is no headlight-driven
reflection). Backs, posts, poles and arms are galvanised steel and are solid in the physics
world; faces are drawn only.

## Not done

- No GPU browser check of the signs yet: the cloud session had no Chromium. The images in the
  project's `playtest/2026-12-21-road-signs/` are a canvas drawing of the faces and schematic
  placement views from the real meshes, not game renders.
- Westbound signs (the mirrored carriageway), blue services and rest area signs, overhead
  gantries with lane arrows, and lane-specific signing are not drawn.
- Exits without a surveyed interchange are signed but have no ramp to take yet.
