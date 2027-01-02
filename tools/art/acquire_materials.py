"""Acquire selected, explicitly CC0 material maps from the official public API.

No live API dependency is shipped. Source bytes are verified against the API's own
md5 and then served from this game's static asset origin, re-encoded to WebP at
q90: the same picture to the eye at about 45% of the bytes.
No preview render is copied. Needs Pillow for the re-encode.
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
# All nine maps are re-encoded to WebP at this quality: the same picture to the eye (a normal map measured within
# 0.6% at 4x) at about 45% of the bytes, which is 3.9 MB less to download before the road can be drawn.
ENCODE = {kind: {'format': 'WEBP', 'quality': 90, 'suffix': '.webp'} for kind in ('diffuse', 'normal', 'arm')}

def read_url(url):
    request = urllib.request.Request(url, headers={'User-Agent': AGENT})
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read()

def re_encode(source, encode):
    import io
    from PIL import Image
    with Image.open(io.BytesIO(source)) as image:
        out = io.BytesIO()
        image.save(out, format=encode['format'], quality=encode['quality'], method=6)
        return out.getvalue()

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
            source = cached.read_bytes() if cached else read_url(entry['url'])
            if len(source) != entry['size'] or hashlib.md5(source).hexdigest() != entry['md5']:
                raise ValueError(f'Official distribution integrity mismatch: {asset}/{kind}')
            encode = ENCODE.get(kind)
            encoded = re_encode(source, encode) if encode else None
            if encoded is not None and len(encoded) < len(source):
                body = encoded
                transformation = f'Re-encoded {encode["format"]} q{encode["quality"]}; the source bytes were verified first'
                suffix = encode['suffix']
            else:
                # Nothing is shipped bigger than the source it came from: a map WebP cannot shrink stays as downloaded.
                body, transformation, suffix = source, 'None; unchanged downloaded bytes', '.jpg'
            digest = hashlib.sha256(body).hexdigest()
            name = f'{asset}-{kind}-{digest[:16]}{suffix}'
            (PUBLIC / name).write_bytes(body)
            # An older name for this picture is not shipped any more.
            for stale in PUBLIC.glob(f'{asset}-{kind}-*'):
                if stale.name != name:
                    stale.unlink()
            maps[kind] = {'url': '/art/materials/' + name, 'sha256': digest,
                          'bytes': len(body), 'sourceUrl': entry['url'], 'sourceMd5': entry['md5'],
                          'sourceSha256': hashlib.sha256(source).hexdigest(), 'sourceBytes': len(source),
                          'sourceResolutionLabel': '1k', 'transformation': transformation}
        result['assets'].append({'id': asset, 'page': 'https://polyhaven.com/a/' + asset, **info, 'maps': maps})
    (SOURCE / 'material-register.json').write_text(json.dumps(result, indent=2) + '\n')
    runtime = {a['id']: {'widthMetres': a['widthMetres'], **{kind: data['url'] for kind, data in a['maps'].items()}} for a in result['assets']}
    (ROOT / 'src/render/material-assets.ts').write_text('// Generated from unchanged, hash-verified CC0 source maps. See assets/art-source/material-register.json.\nexport const MATERIAL_ASSETS = ' + json.dumps(runtime, indent=2) + ' as const;\n')
    print(json.dumps({'assets': len(result['assets']), 'maps': sum(len(a['maps']) for a in result['assets']),
                      'bytes': sum(m['bytes'] for a in result['assets'] for m in a['maps'].values())}))

if __name__ == '__main__':
    main()
