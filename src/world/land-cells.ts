/** Reads the land beside one road section (scripts/surroundings/build-surroundings.mjs) from the section's own folder, checked against its published sum. */
import { readBoundedBytes } from './bounded-bytes';
import { LAND_CELLS } from './generated/land-cells';
import { LAND_CELL_M, OpenCell, type LandCell } from './land-map';
import {withTankHillRails} from './tank-hill-rail-cells';
import { withObservedCover } from './observed-land-cover';

/** Opened cells kept: the nine round the car and those just left. */
const KEPT = 16;
const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');

export class LandCells {
  private readonly open = new Map<string, Promise<OpenCell | null>>();
  constructor(readonly routeId: string, private readonly fetcher: typeof fetch, private readonly signal?: AbortSignal) {}
  /** True where the section has land for some of this rectangle of its plan. */
  has(x0: number, z0: number, x1: number, z1: number): boolean { return this.keys(x0, z0, x1, z1).length > 0; }
  /** The cells that reach into a rectangle of the section's plan. A cell that cannot be read is left out: the plain ground shows there. */
  async around(x0: number, z0: number, x1: number, z1: number): Promise<OpenCell[]> {
    return (await this.aroundWithStatus(x0, z0, x1, z1)).cells;
  }
  /** A blank region is complete; a failed indexed cell isn't. Consumers may cache only complete data. */
  async aroundWithStatus(x0: number, z0: number, x1: number, z1: number): Promise<{ cells: OpenCell[]; complete: boolean }> {
    const results = await Promise.all(this.keys(x0, z0, x1, z1).map(key => this.cell(key)));
    const cells = results.filter((cell): cell is OpenCell => cell !== null);
    return { cells, complete: cells.length === results.length };
  }
  private keys(x0: number, z0: number, x1: number, z1: number): string[] {
    const index = LAND_CELLS[this.routeId], out: string[] = [];
    if (index) for (let i = Math.floor(x0 / LAND_CELL_M); i <= Math.floor(x1 / LAND_CELL_M); i++) for (let j = Math.floor(z0 / LAND_CELL_M); j <= Math.floor(z1 / LAND_CELL_M); j++) if (index[`${i},${j}`]) out.push(`${i},${j}`);
    return out;
  }
  private cell(key: string): Promise<OpenCell | null> {
    const had = this.open.get(key);
    if (had) { this.open.delete(key); this.open.set(key, had); return had; }
    const made = this.read(key).catch((error: unknown) => {
      // Tried again when it is next needed: a dropped connection repairs itself while the car drives on.
      // An older in-flight read may have been evicted and replaced while awaiting the network.
      if (this.open.get(key) === made) this.open.delete(key);
      if (!this.signal?.aborted) console.warn(`The land beside the road could not be read (${key})`, error);
      return null;
    });
    this.open.set(key, made);
    for (const old of this.open.keys()) { if (this.open.size <= KEPT) break; this.open.delete(old); }
    return made;
  }
  private async read(key: string): Promise<OpenCell> {
    const [sha256, bytes] = LAND_CELLS[this.routeId]![key]!, name = key.replaceAll('-', 'm').replace(',', '_');
    const signal = this.signal ?? new AbortController().signal, response = await this.fetcher(`/world/land/cell-${name}-${sha256.slice(0, 12)}.json`, { signal, redirect: 'error', mode: 'same-origin' });
    if (!response.ok || !response.body) { void response.body?.cancel().catch(() => undefined); throw new Error(`Land cell unavailable (${response.status})`); }
    const data = await readBoundedBytes(response.body, bytes, signal);
    if (globalThis.crypto?.subtle && hex(await crypto.subtle.digest('SHA-256', data)) !== sha256) throw new Error('Land cell does not match its published sum');
    const cell = JSON.parse(new TextDecoder().decode(data)) as LandCell;
    if (cell.schema !== 'tcr-land-cell/1') throw new Error('Unknown land cell');
    return new OpenCell(withObservedCover(this.routeId,withTankHillRails(this.routeId,sha256,cell)));
  }
}
