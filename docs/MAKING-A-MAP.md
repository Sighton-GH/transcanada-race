# Make a road

Use Node 24 and run `npm ci` once. Install Python with numpy, scipy, shapely and pyproj for the water stage. Keep your original map outside the project. Work in a detached copy, with its node_modules linked to the installed dependencies. The command creates another detached copy beside it to protect the live game. Keep that directory private and never commit its contents.

1. Start with a folder following [the format](MAP-FORMAT.md). For a flat export, run `npm run import-flat -- --input /path/to/data --table /path/to/table.json --out coast`. For real places, paste scripts/map-maker/colab.py into Google Colab and enter a public line and width. Unzip locally. Install GDAL command-line tools and use `npm run import-osm -- --osm osm.json --ref 12 --from 1,2 --to 1.1,2.1 --dem a.tif,b.tif --licence "DEM licence" --out coast`. Coordinates are longitude,latitude. Use distinct output names. Check unknown.json, especially for relations and branches.
2. Run `npm run map:check -- --map node_modules/.cache/maps/coast`. Fix each STOP. If a road has no ground, extend the grid. A missing speed uses the class limit. Check that river lines run downstream.
3. Run `npm run make:map -- --map node_modules/.cache/maps/coast`. The command prints both the output folder and the separate game copy. Open report.md first. A missing output or failed step means the road needs work. Generated routes stay out of the live menu.
4. To compare alternatives add `--try ground:b,line:a`. Use `--try now` for the plain starting line and heights. Read scripts/map-maker/trials.ts for all options. Use `--fixture short` in place of the map option for a small synthetic example. The comparison command is `npm run map:compare`. It needs disk space for separate copies.

## Resume and compare

Rerun the same command after an interruption. The cache key includes map data, options and committed code. The downstream generator resumes automatically. Use `--restart` to repeat it. Stages in order are check, ground, design, land, package, horizon, leg, audit, make-leg. Select a range with `--from` and `--to` or a stage with `--only`. The in-memory prerequisites and diagnostics can run again. Use `--check` to regenerate the selected output, switching between one and up to eight workers. A full comparison includes downstream game data and writes differences.json. It excludes elapsed times and drive results. Use `--workers 8` for parallel horizon tiles. The default is one worker. Large grids lower the worker count to bound memory. Other stages run in order.

## Size and limits

Allow roughly 1 MB per km of compressed road data as a planning estimate, plus separate map and horizon assets. Divide totalPackageBytes in each stream-pilot/manifest.json by the leg length in km for actual tile costs. To reduce size shorten the build interval, simplify distant footprints, or omit horizon generation during experiments. Keep heights and street connections near the road. Timings cover the parent process and do not establish peak child memory. Kinematic estimates cannot demonstrate that a car or the game handles a road safely. Review each missing feature and check the downstream audit before using the result.

## Driving audit

Full builds run the game autopilot and vehicle physics at speed limits of 60, 100, 140 and 200 km/h in both directions for each leg. This can take much longer than generating the map. It loads the package tiles within 400 metres, including banked pavement, shoulders and terrain, plus nearby building walls. Traffic, signs, vegetation and compiled junction details need separate checks. The report includes elapsed simulation time, peak speed, roll, events and completion status. Use `--no-drive` to skip physics, `--no-audit` to skip the scene audit and default drives, or `--drive` to request drives explicitly. Multiple build entries produce separate roads in separate caches.

## Reading the result

The report gives compressed tile bytes and MB per km for the selected package stage. A zero total when that stage was omitted means no tile was counted. The JSON file records the selected trial keys. Compare `--try section:a` against `--try section:b` to trade denser ground rows for smaller tiles. Inspect the first reported clearance, curve or grade failure in the map editor. The reported kilometre is along the fitted road. Inspect the original and generated footprints together before accepting moved houses. Keep the route cache, the generated copy and any downstream audit files out of public commits.

## Choosing the terrain

Add `--only ground --compare-ground` to produce ground.md and ground.json for every terrain trial. Land excludes channel beds. Coast compares the vertical change at supplied shoreline vertices. Change in fall compares the two endpoints of each river. Uphill step shows the worst rise between consecutive bed samples. The default samples up to 100,000 heights per grid. Add `--all-heights` to inspect every available grid point in this comparison. A large grid can take much longer.

A bare `npm run map:check` keeps the original minimap check. Always give the new checker `--map FOLDER` or `--fixture NAME`. The default coverage trial checks grid crossings across the pavement and both shoulders.
