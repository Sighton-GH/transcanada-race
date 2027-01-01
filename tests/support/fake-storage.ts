/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-this-alias -- a small fake of the browser's storage */
/** Small IndexedDB with the parts BrowserSaveStore uses, incl. rollback, serial read-write transactions and a connection the browser can close. */
export class FakeIDB {
  data = new Map<string, any>(); opens = 0; connections: any[] = []; private tail: Promise<unknown> = Promise.resolve(); quota = false;
  open() { this.opens++; const req: any = {}; const self = this;
    const db: any = { closed: false, objectStoreNames: { contains: () => true }, createObjectStore() {}, close() { db.closed = true; }, onversionchange: null, onclose: null,
      addEventListener(t: string, f: any) { if (t === 'close') db.onclose = f; },
      transaction(_s: string, mode: string) { if (db.closed) throw new DOMException('The database connection is closing.', 'InvalidStateError');
        const tx: any = { error: null, ops: [] as any[], aborted: false, abort() { tx.aborted = true; } };
        tx.objectStore = () => ({ get: (k: string) => { const r: any = {}; tx.ops.push(() => { r.result = work.get(k); r.onsuccess?.(); }); return r; }, put: (v: any, k: string) => tx.ops.push(() => work.set(k, v)), delete: (k: string) => tx.ops.push(() => work.delete(k)) });
        let work = new Map(); const run = async () => { await null; work = new Map(self.data); while (tx.ops.length && !tx.aborted) { tx.ops.shift()(); await null; } if (mode === 'readwrite' && self.quota && !tx.aborted) { tx.aborted = true; tx.error = new DOMException('full', 'QuotaExceededError'); }
          if (tx.aborted) tx.onabort?.(); else { if (mode === 'readwrite') self.data = work; tx.oncomplete?.(); } };
        self.tail = self.tail.then(run); return tx; } };
    this.connections.push(db); queueMicrotask(() => { req.result = db; req.onsuccess?.(); }); return req; }
  /** What Chrome and Safari do on a backing-store error, cleared site data or a lost storage process. */
  browserClosesConnections() { for (const db of this.connections) { db.closed = true; db.onclose?.(); } }
}
