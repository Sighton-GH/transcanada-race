# Restoring the Hope development preview

## Run from GitHub

Use Node.js 24. From a new directory, run

```sh
git clone --depth 1 https://github.com/Sighton-GH/transcanada-race.git
cd transcanada-race
npm ci
npm run preview:hope
```

Open [the Hope preview](http://127.0.0.1:4179/?stream-pilot). In an existing
checkout, start with `npm ci`. Git includes the game, lockfile, tests, licensed
assets and 78 preview tiles. Browser saves and preferences stay in the
browser profile. Keep that profile if you need your progress.

## Check the recovered game

Run `npm run verify` and `npm run preview:hope -- --build-only`.
The [recovery record](../evidence/recovery-20261207/hope-recovery-ae88a34.json)
gives the exact commit and build hash for the 11 December check. Use a
full clone and check out that commit to reproduce the historical build.
On Node 24.22.3 with a populated npm cache, an offline install in a clean
checkout reproduced all 280 files (55,184,206 bytes) and passed verification.
See [browser checks](ACTIVE-WORK.md) and [open issues](KNOWN-ISSUES.md).

## Offline map development

The preview runs without raw survey files. For geography work, see
[provenance](DATA-PROVENANCE.md) and the [tool guide](../tools/geodata/README.md).
Recreate the local Python environment with

```sh
python3.12 -m venv artifacts/temp/recovery/geo-env
artifacts/temp/recovery/geo-env/bin/python -m pip install -r tools/geodata/requirements.txt
```

Historical paths under `artifacts/temp` refer to local working files.
The recovery record lists selected data URLs and SHA-256 digests. Providers
may revise downloads. Check versions and digests before reusing results.
The bridge measurements supplement [the earlier investigation](../evidence/recovery-20261207/hope-preview-9856240.json).
The deck still lacks an independent baseline.

Where the original local archives are available, restore only the files
needed. For a Canadian road database, run the following from the project root,
changing the province and edition as needed.

```sh
unzip -jn artifacts/temp/recovery/nrn-bc-14-source.zip '*_en.gpkg' -d artifacts/temp/recovery
```

Use `zstd -d FILE.zst` for individual compressed survey arrays and indexes.
List older generated outputs with
`tar --zstd -tf artifacts/temp/archived-builds-20261211.tar.zst`.
Extract a listed path with `tar --zstd -xkf artifacts/temp/archived-builds-20261211.tar.zst PATH`
from the project root. In archived working directories, each row in
`GIT-DUPLICATES.tsv` gives the commit and path for `git show COMMIT:PATH`
in a full clone. Local archives and browser profiles are outside GitHub.
