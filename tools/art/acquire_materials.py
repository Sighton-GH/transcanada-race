"""Acquire selected, explicitly CC0 material maps from the official public API.

No live API dependency is shipped. Source bytes are verified, retained unchanged,
and served from this game's static asset origin. No preview render is copied.
"""
import hashlib
import json
from pathlib import Path
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / 'public/art/materials'
SOURCE = ROOT / 'assets/art-source'
AGENT = 'TransCanadaRace-AssetPreparation/0.1 (+https://github.com/Sighton-GH/transcanada-race)'
ASSETS = {
    'clean_asphalt': {'author': 'Dimitrios Savva', 'widthMetres': 2.1},
    'forrest_ground_01': {'author': 'Rob Tuytel', 'widthMetres': 2.0},
    'gravel_ground_01': {'author': 'Rob Tuytel', 'widthMetres': 3.0},
}

def read_url(url):
    request = urllib.request.Request(url, headers={'User-Agent': AGENT})
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read()

def main():
    PUBLIC.mkdir(parents=True, exist_ok=True)
    SOURCE.mkdir(parents=True, exist_ok=True)
    result = {'schemaVersion': 1, 'acquired': '2026-12-07', 'license': 'CC0-1.0',
              'licenseUrl': 'https://polyhaven.com/license',
              'apiTermsUrl': 'https://github.com/Poly-Haven/Public-API/blob/master/ToS.md',
              'runtimeExternalRequests': False, 'assets': []}
    for asset, info in ASSETS.items():
        source = SOURCE / (asset + '-files.json')
        if not source.exists():
            source.write_bytes(read_url('https://api.polyhaven.com/files/' + asset))
        available = json.loads(source.read_text())
        maps = {}
        for kind, alternatives in [('diffuse', ['diffuse', 'diff']), ('normal', ['nor_gl']), ('arm', ['arm'])]:
            key = next((key for key in available if key.lower() in alternatives), None)
            if key is None:
                raise ValueError(f'Missing actual {kind} map for {asset}')
            entry = available[key]['1k']['jpg']
            if not entry['url'].startswith('https://dl.polyhaven.org/file/ph-assets/Textures/'):
                raise ValueError('Unexpected asset distribution origin')
            cached = next((path for path in PUBLIC.glob(f'{asset}-{kind}-*.jpg')
                           if path.stat().st_size == entry['size'] and hashlib.md5(path.read_bytes()).hexdigest() == entry['md5']), None)
            body = cached.read_bytes() if cached else read_url(entry['url'])
            if len(body) != entry['size'] or hashlib.md5(body).hexdigest() != entry['md5']:
                raise ValueError(f'Official distribution integrity mismatch: {asset}/{kind}')
            digest = hashlib.sha256(body).hexdigest()
            name = f'{asset}-{kind}-{digest[:16]}.jpg'
            (PUBLIC / name).write_bytes(body)
            maps[kind] = {'url': '/art/materials/' + name, 'sha256': digest,
                          'bytes': len(body), 'sourceUrl': entry['url'], 'sourceMd5': entry['md5'],
                          'sourceResolutionLabel': '1k', 'transformation': 'None; unchanged downloaded bytes'}
        result['assets'].append({'id': asset, 'page': 'https://polyhaven.com/a/' + asset, **info, 'maps': maps})
    (SOURCE / 'material-register.json').write_text(json.dumps(result, indent=2) + '\n')
    runtime = {a['id']: {'widthMetres': a['widthMetres'], **{kind: data['url'] for kind, data in a['maps'].items()}} for a in result['assets']}
    (ROOT / 'src/render/material-assets.ts').write_text('// Generated from unchanged, hash-verified CC0 source maps. See assets/art-source/material-register.json.\nexport const MATERIAL_ASSETS = ' + json.dumps(runtime, indent=2) + ' as const;\n')
    print(json.dumps({'assets': len(result['assets']), 'maps': sum(len(a['maps']) for a in result['assets']),
                      'bytes': sum(m['bytes'] for a in result['assets'] for m in a['maps'].values())}))

if __name__ == '__main__':
    main()
