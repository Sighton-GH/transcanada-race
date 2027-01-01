# Phase 4 supplemental exposed-ground observations

Contains modified Copernicus Sentinel data (2026). Source: Sentinel-2 Collection 1 Level 2A through Element 84 Earth Search and the AWS Registry of Open Data. [Legal notice](https://ewds.climate.copernicus.eu/licences/ec-sentinel), [open dataset](https://registry.opendata.aws/sentinel-2-l2a-cogs/). No Google imagery or traced geometry is included.

Two cloud-filtered acquisitions on 2026-08-21 and 2026-08-26, ids and original COG URLs given in `source-items.json` and `crop-manifest.json`. Only 1.2 km by 1.2 km windows were read (10 m red, NIR and true colour; 20 m scene classification), EPSG:32611. Crops and all raw array hashes are pinned. The independent `verify.py` checks those hashes and reconstructs NDVI from the raw reflectance scale/offset and scene-class values for every selected observation.

The observed pixels have valid red/NIR, class 5 (not vegetated) and NDVI in [-0.05, 0.25) on both days. They are selected only in the 440 m sample of highway centred on section chainage 4713.884 m (joined km 811), on the hillward side, with every corner outside the model's west verge by at least 5 m and within 105 m of the east centre. Only observations whose centres were unmapped in the original pinned OSM land inventory were selected. This is a conservative supplemental **bare-ground appearance** estimate, not a claim that all these pixels are exposed bedrock or a surveyed extent of a rock cut. Native ten-metre observations do not replace engineering-grade terrain or pavement surveys. The 2021 Golden HRDEM dataset predates completion in 2024 and is not used to claim present cut geometry. The actual highway route, terrain elevation, collision pavement and original OSM land files are unchanged.

Run from repository root:

```
python3 tools/surroundings/phase4-sentinel/verify.py
node scripts/surroundings/phase4-observed-cover.mjs --check
```

The compiler checks the exact source route package hash, reprojects the accepted pixels into the game's local frame and verifies their clearance, then creates a small, separately attributed fallback land-cover module. Existing OSM areas are painted afterwards; on the actual streamed cell 190 of 193 selected centres become bare ground and existing classes are preserved. The other three are not forced over existing mapped land. See `tests/phase4-observed-cover.test.ts`.
