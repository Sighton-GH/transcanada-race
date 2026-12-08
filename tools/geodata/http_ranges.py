"""Bounded, reproducible HTTP range access for public geospatial archives.

The server must actually return the exact range and one stable strong ETag.
Every acquired block is retained with its SHA-256; cached bytes are rechecked.
No credentials, scraping workaround, entire-file fallback or paid service.
"""
from __future__ import annotations

import hashlib
import io
import json
from pathlib import Path
import re
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


class RangeArchive(io.RawIOBase):
    def __init__(self, url: str, cache_root: Path, budget_bytes: int = 256 * 1024**2,
                 maximum_request_bytes: int = 32 * 1024**2, opener=urlopen, sleeper=time.sleep,
                 *, expected_etag: str | None = None, expected_size: int | None = None):
        super().__init__()
        if not url.startswith('https://') or budget_bytes < 8 or maximum_request_bytes < 8:
            raise ValueError('Invalid public archive URL or byte limits')
        self.url = url
        self.opener = opener
        self.sleeper = sleeper
        self.budget_bytes = budget_bytes
        self.maximum_request_bytes = maximum_request_bytes
        self.acquired_bytes = 0
        self.position = 0
        self.requests: list[dict] = []
        self.transient_failures: list[dict] = []
        self.etag: str | None = None
        self.size: int | None = None
        self.last_modified: str | None = None
        initial = self._download(0, 8)
        if (expected_etag is not None and self.etag != expected_etag
                or expected_size is not None and self.size != expected_size):
            raise ValueError('Archive does not match the pinned ETag and size')
        key = hashlib.sha256((url + '\n' + str(self.etag)).encode()).hexdigest()[:24]
        self.cache = Path(cache_root) / key
        self.cache.mkdir(parents=True, exist_ok=True)
        self.blocks: dict[str, dict] = {}
        index = self.cache / 'index.json'
        if index.exists():
            previous = json.loads(index.read_text())
            if previous['url'] != url or previous['etag'] != self.etag or previous['size'] != self.size:
                raise ValueError('Range cache identity mismatch')
            for block in previous['blocks']:
                if (not isinstance(block.get('start'), int) or not isinstance(block.get('length'), int)
                        or block['start'] < 0 or not 0 < block['length'] <= maximum_request_bytes
                        or block['start'] + block['length'] > self.size
                        or block.get('path') != f"{block['start']:012d}-{block['length']:09d}.bin"
                        or not re.fullmatch(r'[0-9a-f]{64}', block.get('sha256', ''))):
                    raise ValueError('Invalid range cache record')
                self.blocks[block['path']] = block
        self._retain(0, initial)

    def _download(self, start: int, length: int) -> bytes:
        if length <= 0 or length > self.maximum_request_bytes or start < 0:
            raise ValueError('Range request exceeds its bounds')
        if self.size is not None and start + length > self.size:
            raise ValueError('Range is beyond the source archive')
        if self.acquired_bytes + length > self.budget_bytes:
            raise ValueError('Acquisition byte budget exceeded')
        headers = {'User-Agent': 'TransCanadaRace-public-geodata/0.1',
                   'Range': f'bytes={start}-{start + length - 1}',
                   'Accept-Encoding': 'identity'}
        if self.etag:
            headers['If-Match'] = self.etag
        for attempt in range(4):
            try:
                response = self.opener(Request(self.url, headers=headers), timeout=45)
                break
            except (HTTPError, URLError, TimeoutError) as error:
                if isinstance(error, HTTPError) and error.code not in (429, 502, 503, 504):
                    raise
                self.transient_failures.append({'start': start, 'length': length, 'attempt': attempt + 1,
                                                'error': type(error).__name__, 'status': getattr(error, 'code', None)})
                if attempt == 3: raise
                retry_after = error.headers.get('Retry-After', '') if isinstance(error, HTTPError) else ''
                delay = min(30, max(2**attempt, int(retry_after))) if retry_after.isdigit() else 2**attempt
                self.sleeper(delay)
        with response:
            match = re.fullmatch(r'bytes (\d+)-(\d+)/(\d+)', response.headers.get('Content-Range', ''))
            if response.status != 206 or not match:
                raise ValueError('Server did not provide an explicit partial response')
            first, last, total = map(int, match.groups())
            if first != start or last != start + length - 1 or total <= last:
                raise ValueError('Server returned a different byte range')
            etag = response.headers.get('ETag')
            if not etag or etag.startswith('W/'):
                raise ValueError('Archive requires a strong version identifier')
            if self.etag is not None and (self.etag != etag or self.size != total):
                raise ValueError('Source archive changed during acquisition')
            if response.headers.get('Content-Encoding', 'identity').lower() != 'identity':
                raise ValueError('Unexpected encoded range response')
            data = response.read(length + 1)
            if len(data) != length:
                raise ValueError('Truncated or oversized archive range')
            self.etag, self.size = etag, total
            self.last_modified = response.headers.get('Last-Modified')
        self.acquired_bytes += length
        self.requests.append({'start': start, 'length': length, 'sha256': hashlib.sha256(data).hexdigest()})
        return data

    def _retain(self, start: int, data: bytes) -> None:
        name = f'{start:012d}-{len(data):09d}.bin'
        digest = hashlib.sha256(data).hexdigest()
        path = self.cache / name
        path.write_bytes(data)
        self.blocks[name] = {'path': name, 'start': start, 'length': len(data), 'sha256': digest}
        (self.cache / 'index.json').write_text(json.dumps({
            'url': self.url, 'etag': self.etag, 'size': self.size,
            'lastModified': self.last_modified,
            'blocks': sorted(self.blocks.values(), key=lambda b: (b['start'], b['length'])),
        }, indent=2) + '\n')

    def acquire(self, start: int, length: int) -> bytes:
        if length == 0:
            return b''
        if start < 0 or length < 0 or start + length > self.size:
            raise ValueError('Invalid archive range')
        for block in self.blocks.values():
            if block['start'] <= start and start + length <= block['start'] + block['length']:
                data = (self.cache / block['path']).read_bytes()
                if len(data) != block['length'] or hashlib.sha256(data).hexdigest() != block['sha256']:
                    raise ValueError('Cached source range failed integrity validation')
                offset = start - block['start']
                return data[offset:offset + length]
        if length > self.maximum_request_bytes:
            raise ValueError('Archive range must be acquired in bounded blocks')
        data = self._download(start, length)
        self._retain(start, data)
        return data

    def readable(self): return True
    def seekable(self): return True
    def writable(self): return False
    def tell(self): return self.position

    def seek(self, offset, whence=io.SEEK_SET):
        if self.closed:
            raise ValueError('Archive is closed')
        if whence not in (io.SEEK_SET, io.SEEK_CUR, io.SEEK_END):
            raise ValueError('Invalid seek mode')
        position = offset + (self.position if whence == io.SEEK_CUR else self.size if whence == io.SEEK_END else 0)
        if position < 0 or position > self.size:
            raise ValueError('Seek is outside the source archive')
        self.position = position
        return position

    def read(self, size=-1):
        if self.closed:
            raise ValueError('Archive is closed')
        if size is None or size < 0:
            size = self.size - self.position
        length = min(size, self.size - self.position)
        data = self.acquire(self.position, length)
        self.position += length
        return data

    def readinto(self, buffer):
        data = self.read(len(buffer))
        buffer[:len(data)] = data
        return len(data)
