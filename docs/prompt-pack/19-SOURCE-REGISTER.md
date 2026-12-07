# Starting research and licensing register

Checked 7 December 2026. These are starting points, not downloaded/validated game assets. Recheck terms, version and allowed redistribution at acquisition; maintain a per-file provenance ledger. Avoid paid services and do not assume an open download grants every commercial use.

| Source | Intended use / caution |
|---|---|
| https://tc.canada.ca/en/corporate-services/policies/trans-canada-highway-backgrounder | Geographic route context: multiple Trans-Canada branches, not all Highway 1 |
| https://open.canada.ca/data/en/dataset/3d282116-e556-400c-9306-ca1a3cada77f | National Road Network; verify current data currency, metadata and license, road topology |
| https://open.canada.ca/data/en/dataset/18752265-bda3-498c-a4ba-9dfe68cb98da | CanElevation MRDEM nationwide 30 m terrain/surface; consult resource access guidance and derivative/attribution terms |
| https://open.canada.ca/data/en/dataset/957782bf-847c-4644-a757-e383c0057995 | CanElevation HRDEM higher resolution where available; verify coverage and terms |
| https://www.confederationbridge.com/about-us/ | Bridge published length 12.9 km; reference fact, not permission to copy assets |
| https://www.openstreetmap.org/copyright | Optional ODbL data; attribution and derivative database obligations; no public tile bulk downloads |
| https://developers.google.com/maps/faq | Google Maps restrictions on extraction, storage and derived content; do not use restricted imagery/geometry for generation |
| https://developers.cloudflare.com/pages/platform/limits/ | Current free Pages limits; recheck before deploy |
| https://developers.cloudflare.com/workers/platform/limits/ | Current Workers limits, static asset caps |
| https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/ | Static requests free/unlimited; dynamic script invocations separate |
| https://developers.cloudflare.com/r2/pricing/ | Optional R2 has metered storage/operations and possible charges; disabled by default |
| https://www.babylonjs.com/specifications/ | Engine feature support, actual browser capability must be verified |
| https://doc.babylonjs.com/setup/support/webGPU | WebGPU/WebGL coexist, initialize appropriate renderer |

For cars: collect manufacturer spec sheets, verified instrumented tests and record reports per trim; confirm production/road legality separately. Record test direction, limiter, tyres/configuration and claim type. No unverified contemporary speed record or top-speed number is canonical in this pack. Record actual mesh, texture, audio licenses and trademark/design permissions separately. For all code, track dependencies and licenses. Keep `source_id`, URL, acquisition timestamp, version, checksum, license, attribution, allowed redistribution, modifications and output files in a machine-readable register. Do not publish restricted inputs or credentials.
