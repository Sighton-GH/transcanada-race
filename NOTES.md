# Map maker
No runtime tests or drives run. Jobs without entries have not started. Estimates before implementation (all trials, excluding downstream game tools): budget 12k triangles and 1 MB compressed per km, 60 s / 1 GB for 30 km, 240 s / 3 GB for 120 km. Sample rows on demand, cap grid sizes and stream tiles.
1 Partial. map-maker types, geometry, read-map, check-map, made-up, CLI, format guide, package command and map-check tests. Check grid gaps, overlapping polygons and unmarked crossings first. Oriented grids require declared order. Geographic input via importer.
