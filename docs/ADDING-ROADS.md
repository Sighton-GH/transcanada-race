# Adding a highway leg

Register the package in tools/legs/highway-1-legs.json with its world directory and served path. Regenerate the race leg index, road links, land cells, roadside and water data together. Confirm the package appears in loadRaceWorld.

Run `npm run audit:map -- --leg <route-id>` then `npm run audit:map`. For a global kilometre range use `-- --from 440 --to 470`. Archive audit-map.json outside the checkout. Every finding fails the command, including existing faults.

* Grade exceeds 12% or changes faster than two percentage points per five metres. Inspect the constrained profile and both approach anchors.
* Missing wing or isolated deck means the span or footing needs review against the lower route. Inspect both edges before extending a span.
* Overlap means a majority of one source footprint appears inside another. Compare source IDs before regenerating the roadside.

Add further checks to inspect(section) in scripts/audit-map.mjs. Report local metres and signed lateral distance. Water checks sample polygon interiors every 32 m. Wire checks flag unmatched cell edges and single poles. Verify rendered water, terminal poles, object support and triangle intersections separately.

To inspect alternate geometry run `npm run audit:map -- --trial roads:d,ends:c,rivers:b`. The launch estimate follows a point in both directions at 50, 100 and 200 km/h. The thresholds are 30 cm at 50 and 100 and 2 m at 200. Treat these as screening estimates. Check suspension separately.

The command streams overlapping tile windows through the installer without a browser. Ground gaps, doubled sheets and pavement intrusion come from ground-audit. Solid coverage uses solid-check. Loose wire means a thin segment ends away from another segment or post. Review terminal poles. Floating bases use support heights under local solids. Coplanar area compares triangles from different surface families. Run on a short range before scheduling the full map.
audit-water.json records estimated mapped area, final sheet area in square metres and missing fraction per installed tile. Deficits over 3% fail the audit.

For a second pass use `npm run audit:map -- --trial roads:f,ends:d,rivers:d,lots:b,slopes:c,towns:b,seams:b`. Compare rejection counts and inspect the reported steep lot edges, matching-material roof overlaps and water deficits in audit-water.json. The coverage estimate uses mapped terrain vertices and projected sheet area. Confirm small channels and protected ground separately.
