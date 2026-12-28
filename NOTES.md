# Pack 6 • G02 G12 G13 G15 G17 G23 G27 G32
Base f8ca4843. No runs or type checks. Unlisted jobs pending. Use the newest bundle for all trials. Earlier checkpoints are incremental work in progress, including a surface plugin startup issue fixed in 25. All switches in src/trials/pack-6.ts default to now for comparison. Each entry includes a tests/pack6-*.test.ts file. Paths below relative to src/render or look unless specified.

1 Partial • light a/b/c. renderer, atmosphere, daylight, scene-light, exposure. Compare canyon dawn shade and tunnel exits. Probes follow the car and affect valley density, not per-object irradiance. Directional fill uses horizon and dome averages. Existing film replacement retained (look/film.ts overrides Babylon ACES).

2 Partial • clouds a/b/c in sky-dome, cloud-cache. Compare summer noon and overcast passes. Atlas c refreshes every two seconds. Watch first sweep cost, seam and temporal steps. No explicit seasonal cloud types yet.

3 Partial • forest a/b/c in forest, forest-shaders, limbs. Compare coastal midday crown turns. Two views with normal-based relief, crossed limbs or spiral clusters in model range. Check view pops and Auto budget changes. No new far skyline or understory models.

4 Written • grass a/b/c in surface-look, verge, forest-shaders. Check dry belt noon at 15–60 m for nets, raised allocation and shrub transitions. Existing near blade counts retained.

5 Partial • shadows a/b/c in stand-shade, forest, surface-look, sun-shadows, contact-shade. Check forest dusk across origin changes and sampler limits. Far slices alternate culling only, depth is still redrawn. Screen rays use fixed orientation.

6 Partial • road a in surface-look and scene-light. Compare wet winter highway near and grazing. Adds aggregate, sand, ice, worn markings, grooves and drainage to existing patches and slush. Joints follow concrete coordinates, no bridge metadata or actual drying history.

7 Partial • weather a in weather, renderer, windscreen-rain. Follow truck on snowy pass, compare autumn and summer night. Insects use nearby air, not individual lamps. Gravel dust and extra roof deposits pending.

8 Partial • night a/b in night-lights, stand-shade, scene-light and surface-look. Compare urban night pools on Auto. Grid prioritizes coverage within live cap. B bakes road/ground only. Check PBR emission, tile overlaps, automatic beam tilt. No deer eyes.

9 Partial • water a in water. Compare Fraser shallows and mountain lake winter. Uses existing packed current and shore distance, falls back to inferred depth. No separate bed-depth channel found. Check distant aliasing.

10 Partial • mirrors a/b, prepare a, textures a/b. cockpit-mirrors, renderer, idle-materials, land-ground and ui/interface. Compare cockpit pass count and Auto late programs near town. Shared view loses side angles. Idle preparation only covers resident variants. Shared land arrays use 22/30 slots and existing oldest-first eviction. Check near coverage before adopting. Progress displays reported fractions only.

11 Partial • studio a and hud a/b/c. showroom, renderer, ui/photo-options, interface and style. Check arrival canvas for blank capture, room clipping, 320px HUD and controls. Lens, aim and sun shift are visual only. Elevation profile instead of map relief, no optical focus blur.

12 Partial • place a in audio/place and surroundings plus environment hooks only in audio/engine. Compare cabin rain, wooded grades, gallery and canyon returns. Added 73 s noise source, retained existing birds. Grade approximates falls. No dedicated horn event found. Check pause and cabin levels.

1 revisited • light a now samples canopy probes from tile contributions on both material paths. Corrected c selection, samples four sky directions. Added light d combining them. Shared lamp texture reserves an extra row for a/d. Check origin shifts, seams and forest sunset. Probe colour estimates vegetation from density.

2 revisited • Lower winter cloud decks, seasonal aurora intensity and moving near-road cloud shadows. Check road contrast at coastal noon. Shadow field approximates cloud drift.

3 revisited • hill-forest and limbs. Increase variation of grouped skyline crowns, add fallen wood in c. Inspect steep slopes for suspended branches. No independent fern asset.

4 revisited • grass d in verge. Prepares up to 30 m ahead inside existing eviction margin. Compare fast starts and reversals, watch strip build cost.

5 revisited • shadows d selects contact hardening on High and above in sun-shadows, renderer. Compare noon and dusk penumbra under barriers. Check support and GPU cost.

6 revisited • road b adds gradual speed-dependent film removal and rainfall refill on resolved wheel paths. Resets across replay seeks. Global weather history only. Compare wet bridge exits and gravel margins.

7 revisited • weather a reuses rear spray cards for dry shoulder dust. Compare chase camera on divided and undivided roads, inspect tunnel and bridge exclusions. Player only.

8 revisited • automatic low beam by nearby vehicles and streetlights, plus deer and elk eye retroreflection. Small optional face addition in shared src/world/wildlife.ts and render/land-animals.ts. Check across all poses at dusk. Also fixes job 7 dust to use rear wheel grounded flags.

9 revisited • src/app/inland-water preserves optional generated depth, render/world packs it alongside signed flow for water a. Existing vec3 becomes vec4 on the same slot. Clipped and older sheets omit depth and use shore estimate. Check worker transfer and UV precision.

10 revisited • prepare a overlaps actor preparation with scene readiness and reports actual completed graphics stages via src/app/game and renderer. Verify loading concurrency and fence order on both APIs. Bar describes stages, not remaining time.

11 revisited • studio a adds focus distance to photo-options, post and renderer. Only on presets with a post pipeline. Refresh the arrival photograph immediately after drawing the finish frame if the results dialog exists. Check camera return, late dialog and pipeline rebuild.

12 revisited • place a replaces short river, town, train and bird beds with a long noise stream and varied habitat calls. Check cuts and user volume controls. The shared canyon return affects driving buses including vehicle sounds. No horn-specific emitter.

1 additional film a/b • look/film on all levels. Compare bright peaks behind shaded rock at noon. Also fixed surface shader declarations during Babylon plugin construction, cloud cache texture enumeration and mirror selection. Shared files outside render include app/game, app/inland-water and world/wildlife. No tests, builds, type checks or performance measurements.

1 • bounce:a in daylight, scene-light, renderer and world. Weighted tile normals plus actual land tint now modulate reflected light. Canopy fallback for missing tiles. Compare a forest edge and exposed rock at sunset. Overrides light:b when combined.

2 • clouds:d shares the same periodic density field and solar projection across dome and receivers. A/C now crossfade complete sweeps, freeze sunlight during each sweep and avoid the initial synchronous march. Check first 16 frames, horizon and 4 km repetition. cloud-field, sky-dome, scene-light, cloud-cache, renderer.

3 • forest:d generates fern fans under moisture-loving tree models. Forest:a now blends both atlas angles and relief. ferns, forest, forest-shaders. Inspect coastal stands while turning, especially near steep ground. Geometry follows prototype budgets.

4 • verge:a retains cards/blades through tint, season and quality transitions, replaces within existing strip budgets. Combine with grass:d. Check cold starts, return trips and Auto tier changes. Minimum and Low still release disabled vegetation.

5 • shadows:b follows projected sunlight. C retains alternating far depth layers and matrices on stable frames. See cascade-retention, contact-shade, sun-shadows, renderer cascadeWork. Babylon internal hooks are version sensitive. Inspect camera cuts, WebGPU and edges.

6 • joints:a can combine with road a/b. Uses nearest two route bridge transitions for rubber and steel seams. bridge-joints, renderer, surface-look. Check short decks and parallel carriageways within 12 m. High detail PBR only.

7 • weather:a anchors insect orbits below the closest active streetlight, using previous frame world coordinates. Adds drifts on sloped object surfaces including roof and sign tops using snow-cover. Check lamp handover, origin shifts and sign legibility.

8 • night:b keeps LED and sodium pools distinct and subtracts tile contributions on unload. C eases static lights at the live budget boundary. Compare urban junctions at night. Tied lamps can dim together. stand-shade, surface-look, night-lights.

9 • shore:a darkens the exposed bank with filtered wet pebbles. Water a keeps generated depth through clips. Shared changes in src/world/pavement-cut and src/app/inland-water. Compare clipped streams and lakeshores on Low. Older sheets still use inferred depth.

10 • mirrors:c rotates independent views for up to three frames. textures:c combines velocity and capped land pages, recovers stale requests. prepare:a distinguishes vertex layouts including road-scene-laid and reports idleWarmup. Check mirror turns, stale worker replies and Auto drops. Still needs resident variants. Shared land-ground.ts.

11 • studio:a adds terrain hillshade to Freeplay using the loaded grid only. Garage wheel and body camera buttons. Finish frame retained for late results. ui/map-relief, minimap, highway-map, photo-options, interface, app/game, renderer. Check map panning cost, portrait garage and WebGPU capture.

12 • place:a adds approach-triggered train horns with a second canyon reflection and samples same-run water height change over 60 m instead of highway grade. audio/place and surroundings. Check mapped gradients, pause, galleries and volume. No player horn input.

1 • light:b now derives a local terrain tangent from four actual elevation samples with streamed tint, no grid. Reuses it for 4 m, smooths changes and resets after large jumps. See daylight, renderer and scene-light. Compare two sides of a steep cut in late afternoon.

2 • clouds:a/c show a coarse preview until the first complete sweep. Winter stratus and taller summer convection change depth. B stretches cold clouds into bands. cloud-cache and sky-dome. Inspect the first 30 frames, including a parked menu camera.

3 • forest:d adds juvenile conifers under pine, spruce and larch with quality-dependent whorls. Bounds include every appended limb, fern and sapling. forest and ferns. Compare mountain forest against coastal understory. Slopes and repeats still need inspection.

4 • verge:b fills up to 24 closest card and blade strips before first draw and retains old strips during replacement. Renderer and verge. Check the first moving frame and loading duration. Late tiles still arrive asynchronously.

5 • shadows:a now samples projected stand cover along the solar direction and follows the active quality reach when fading out of real shadows. surface-look, renderer. Check low sun moving through a stand, particularly after Auto switches.

6 • road:c records the last twelve player axle segments in unused lamp cells, dries actual tyre lines and restores film in rain. tyre-trail, scene-light, surface-look, renderer. Compare bends in chase view with road:b. Short player-only history on detailed pavement.

7 • weather:a now chooses the grounded rear tyre crossing the gravel shoulder from track and heading. Snow wakes remain eligible in bright weather. renderer and weather. Check one-wheel departures and reversed headings. Gravel remains player-only.

8 • night:d moves a 128 m square of static light into four spare texture rows on both material paths, including vehicles. Check buildings, bridges over roads and edges of the window. No height masking. Work lights and garlands still live. stand-shade, night-lights, scene-light and renderer.

9 • water:b uses current relative to shallow-water wave speed for whitewater and observed depth for bed visibility even away from shore. world, look/water. Compare rapids with deep channels and inspect low-quality aliasing.

10 • prepare:b schedules one disabled layout per quiet interval for land-wires, bridge and barrier in both material families and the lower roadwork kit. Retains the alternate kit across tier changes. idle-materials, road-scenes, renderer. Compare first Auto drop, extra kit memory and WebGPU pipeline stalls. Compilation cannot guarantee target-specific readiness.

11 • studio:a links the elevation profile, destination pin and accessible altitude readout. Adds photo values and reset, larger controls and focus treatment. ui/interface, photo-options and style. Compare keyboard, touch and pad at 320 px.
