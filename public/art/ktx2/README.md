Self-hosted Babylon.js 9.38.1 KTX2 worker dependencies from the npm distributions
`babylonjs-ktx2decoder` (UMD) and `@babylonjs/ktx2decoder` (wasm directory).
The two RGBA8 v2 binaries are stored without the _v2 suffix. License texts accompany both distributions.
The offline preparation script emits only UASTC without Zstandard and ETC1S sidecars.

The local encoder worker uses the Basis factory and WASM from @babylonjs/ktx2encoder 9.38.1.
basis_encoder.bin is the unmodified WASM file compressed with gzip. The worker
decompresses it locally. The upstream LICENSE, NOTICE and included licenses are in encoder/.
