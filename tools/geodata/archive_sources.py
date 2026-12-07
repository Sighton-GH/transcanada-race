#!/usr/bin/env python3
"""Deterministically compress offline source snapshots for public version control."""
import gzip,hashlib,json,pathlib,io
ROOT=pathlib.Path(__file__).resolve().parents[2]
folder=ROOT/'assets/geodata';ledger_path=folder/'source-archives.json'
ledger=json.loads(ledger_path.read_text()) if ledger_path.exists() else {'schemaVersion':1,'archives':[]}
entries={e['originalPath']:e for e in ledger['archives']}
source_paths={p for p in folder.glob('*-source.geojson')}
source_paths.update(p.with_suffix('') for p in folder.glob('*-source.geojson.gz'))
candidate=folder/'national-route-candidate.json'
if candidate.exists() or candidate.with_suffix('.json.gz').exists():source_paths.add(candidate)
for p in sorted(source_paths):
 target=p.with_suffix(p.suffix+'.gz')
 raw=p.read_bytes() if p.exists() else gzip.decompress(target.read_bytes())
 buffer=io.BytesIO()
 with gzip.GzipFile(filename='',fileobj=buffer,mode='wb',mtime=0,compresslevel=9) as f:f.write(raw)
 compressed=buffer.getvalue();target.write_bytes(compressed)
 entry={'originalPath':str(p.relative_to(ROOT)),'originalBytes':len(raw),'originalSha256':hashlib.sha256(raw).hexdigest(),'path':str(target.relative_to(ROOT)),'bytes':len(compressed),'sha256':hashlib.sha256(compressed).hexdigest(),'encoding':'gzip','gzipMtime':0}
 entries[entry['originalPath']]=entry
 if p.name=='national-route-candidate.json':
  report_path=folder/'national-reconciliation-report.json'
  report=json.loads(report_path.read_text())
  report.update(candidatePath=entry['path'],candidateEncoding='gzip',candidateCompressedSha256=entry['sha256'],candidateCompressedBytes=entry['bytes'],candidateSha256Meaning='Uncompressed candidate JSON bytes')
  report_path.write_text(json.dumps(report,separators=(',',':'),ensure_ascii=False)+'\n')
 if p.exists():p.unlink()
 print(json.dumps(entry),flush=True)
ledger['archives']=[entries[k] for k in sorted(entries)];ledger_path.write_text(json.dumps(ledger,indent=2)+'\n')
