# Codex prompt 2 of 2: real bridges, tunnels, snow sheds and walls

Repo: `Sighton-GH/transcanada-race` (public), a browser driving game along the Trans-Canada from Horseshoe Bay to Banff, 944 km. TypeScript, Babylon.js, Rapier physics.

## What I want

I drove Kicking Horse Canyon Phase 4 and it doesn't look like the real thing. **Make the structures on and over the highway match the real ones along the whole route, starting with Phase 4.**

Another session moves the highway's line and lanes to where they really are, at the same time. You own what stands on, over and beside it.

## What is known

- Overpasses from Horseshoe Bay to Hope come from BC's own bridge records. **East of Hope they don't.** `docs/HIGHWAY-STRUCTURES.md` says how it was done.
- **Snow sheds** at Rogers Pass (km 701 to 704 and 728 to 731) are drawn as closed tunnels. The real ones have an open side.
- `audit-result.txt` compares the game with the OpenStreetMap roads in the repo. It lists places where the map has a bridge and the game has plain road (among them km 292 to 296, 471, 644.5, 761, 808.6, 809.2, 810.8 and 814.9), and the reverse. It also shows the China Bar tunnel (km 227.8 to 228.3) covering only a short part of its length. Check each one.
- `docs/KNOWN-ISSUES.md` lists more: the Cassiar Tunnel's south portal, level overpass decks, missing retaining walls.

**Phase 4, km 808 to 813, published facts to check at the source** (Engineering News-Record, July 2023; Parsons, the project's own site kickinghorsecanyon.ca):

- 4.8 km, four lanes, divided.
- Four bridges: Sheep, 108 m, concrete girders. Bighorn, 160 m, steel. Frenchman's, 134 m, steel. Blackwall, 110 m, steel. Spans of 30 to 70 m over gullies up to 65 m deep.
- Nine viaducts, over 1.8 km together, with spans of about 23 m, mostly under 5 m above the ground.
- Seven mechanically stabilized earth retaining walls, 1,203 m together, and a 95 m concrete wall.
- Four rock cuts up to 60 m high, ditches 6 to 20 m wide, and 1.2 km of rockfall fence.

## Start

Check out `acff39f` (main) and make a branch. Use Node 24 or newer and `npm ci`. Read `AGENTS.md`, `docs/HIGHWAY-STRUCTURES.md`, `docs/KNOWN-ISSUES.md`, `docs/DATA-PROVENANCE.md`, `src/world/highway-structures.ts` and `scripts/highway-structures.mjs`.

**Place everything by latitude and longitude, never by a fixed kilometre.** The other session will move the road and shift kilometres. Yours has to land in the right place on the road as it is now and as it will be. Work out the kilometre from the position when building.

## Do, in this order

1. **Structure list east of Hope.** Fetch BC's road structure records for the rest of the route and an open source for Banff National Park, and build overpasses, railway bridges, footbridges and wildlife crossings from them, as was done to Hope.
2. **Phase 4:** its bridges, viaducts, walls, rock cuts, ditches and rockfall fences. The new road isn't in main yet, so build them as parts that follow whatever line the road has, and test them on a stand-in line made from the OpenStreetMap roads in `tools/road-links/highway-1-roads.json.gz`.
3. **Snow sheds** with their open side, columns, roof and light coming in. The car, traffic and camera fit through them.
4. **The highway's own bridges:** the right type for the well-known ones (Park Bridge, Yoho Bridge, Columbia River at Revelstoke, Bruhn, Donald, the Fraser and Thompson canyon bridges) and a fitting plain type for the rest: girders, trusses or arches, piers, railings.
5. **Tunnels:** right length and portals, one or two bores.
6. **Retaining walls** from the records, where the ground needs one.
7. **A test** that compares the list with the map and fails on a missing, doubled or misplaced structure, with allowed exceptions and reasons.

## Watch for

- Don't change the highway's line, lanes, heights or road data. If one is wrong, put it in your report with its position.
- Other sessions change ramps, side roads, footbridge ends, road edges, trees, water and police. Keep your work in the structures code and new files.
- Overpasses that belong to a mapped interchange are already drawn from the map. Don't draw them twice.
- Every structure is solid, clears the road by its real height or at least 5 m, and blocks no lane.
- Use only sources the project may use: Canadian and provincial open data and OpenStreetMap, each with its credit. Look at photos to compare, and never trace or copy from them. Say what is measured and what is modelled.
- Keep it cheap: shared shapes, simple versions far away and on low levels, and no shader built in the middle of a drive. My target is 144 frames a second at 2560 x 1440 on Extreme, on an RTX 5060.

## Prove it

- A table of all structures: name, position, source, real figures, what is drawn, measured or modelled.
- Pictures from the driver's view and from the side, beside the old ones. Say how Phase 4, Park Bridge and the snow sheds compare with public photos.
- A car drives through and over every one without touching anything it shouldn't.
- `npm run verify` passes, run alone, and the browser tests if your machine can run them. Speed, memory and drawing calls before and after at Phase 4, Rogers Pass and km 60.

## Rules

- Commit each kind on its own, once it works. **If your usage runs low, stop at a commit that passes its tests** and say exactly what is left.
- No AI attribution in commits: no Co-Authored-By line and no "generated by" line. Don't push and don't open a pull request.
- Never skip or loosen a test. If one must change, say which and why.

## What to give me

1. **`highway-structures.bundle`**, as a file I can download: `git bundle create highway-structures.bundle acff39f..HEAD`. Check it in a fresh clone.
2. A short report: the table, what changed, wrong road data you found, and what is left.
