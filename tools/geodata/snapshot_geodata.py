#!/usr/bin/env python3
"""Preserve exact source/derived archive identities without rewriting old ledgers."""
import argparse,gzip,hashlib,json,pathlib
from structure_requests import ROOT,encode

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--version',required=True);args=parser.parse_args()
    if not args.version or not all(c.isalnum() or c=='-' for c in args.version):raise ValueError('Invalid source snapshot version')
    entries=[]
    for path in sorted((ROOT/'assets/geodata').glob('*.gz')):
        data=path.read_bytes();content=gzip.decompress(data)
        if data[4:8]!=b'\x00\x00\x00\x00' or len(data)>24*1024*1024:raise ValueError('Oversized or non-deterministic source/derived archive')
        json.loads(content)
        entries.append({'path':str(path.relative_to(ROOT)),'kind':'source-response-or-source-extract' if '-source.' in path.name else 'derived-observations-or-build-input','bytes':len(data),'sha256':hashlib.sha256(data).hexdigest(),'originalBytes':len(content),'originalSha256':hashlib.sha256(content).hexdigest(),'encoding':'gzip','mtime':0})
    result={'schemaVersion':1,'version':args.version,'scope':'Root geographic source and derived archives; versioned tile manifests preserve their own complete immutable tile hashes','archives':entries,'archiveCount':len(entries),'totalArchiveBytes':sum(e['bytes'] for e in entries),'maximumArchiveBytes':max(e['bytes'] for e in entries),'runtimeProductionCertification':False}
    target=ROOT/'assets/geodata'/('source-snapshot-'+args.version+'.json');target.write_bytes(encode(result));print(json.dumps({k:v for k,v in result.items() if k!='archives'},indent=2))

if __name__=='__main__':main()
