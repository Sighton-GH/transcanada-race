#!/usr/bin/env python3
"""Acquire official open-data archives with bounded concurrency and atomic cache writes."""
import argparse,concurrent.futures,hashlib,json,pathlib,urllib.request,zipfile
PROVINCES=['bc','ab','sk','mb','on','qc','nb','pe']
def main():
 p=argparse.ArgumentParser();p.add_argument('--cache',type=pathlib.Path,default=pathlib.Path('/tmp'));a=p.parse_args();a.cache.mkdir(parents=True,exist_ok=True)
 def acquire(province):
  url=f'https://geo.statcan.gc.ca/nrn_rrn/{province}/nrn_rrn_{province}_GPKG.zip';archive=a.cache/f'nrn-{province}.zip';temp=archive.with_suffix('.download')
  if not archive.exists() or not zipfile.is_zipfile(archive):
   with urllib.request.urlopen(url,timeout=60) as response,temp.open('wb') as target:
    while block:=response.read(1024*1024):target.write(block)
   with zipfile.ZipFile(temp) as check:
    if check.testzip() is not None:raise ValueError(f'Corrupt archive: {province}')
   temp.replace(archive)
  with zipfile.ZipFile(archive) as source:
   name=next(n for n in source.namelist() if n.endswith('_en.gpkg'))
   if '..' in pathlib.PurePosixPath(name).parts or pathlib.PurePosixPath(name).is_absolute():raise ValueError('Unsafe archive path')
   destination=a.cache/f'nrn-{province}';expected=destination/name
   if not expected.exists():source.extract(name,destination)
  result={'province':province,'url':url,'bytes':archive.stat().st_size,'sha256':hashlib.sha256(archive.read_bytes()).hexdigest(),'path':str(expected)}
  print(json.dumps(result),flush=True);return result
 with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:list(pool.map(acquire,PROVINCES))
if __name__=='__main__':main()
