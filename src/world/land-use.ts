/** What each point beside the road is used for, asked by whatever is placed on the land: trees, crops, farm things, animals. */
import type { LandCells } from './land-cells';
import { LAND } from './land-classes';
import { CLASS_PX, SQUARE_M, useOfSquare, type Field, type LandUseSquare, type OpenCell } from './land-map';
import type { Region } from './land-classes';

const KEPT = 40;
/** Squares by section, shared by the tiles that meet in them. */
export class LandUseMap {
  private readonly squares = new Map<string, LandUseSquare | null>();
  constructor(private readonly cells: LandCells) {}
  /** Reads what lies in a rectangle of the section's plan, for questions that are then answered at once. */
  async read(x0: number, z0: number, x1: number, z1: number): Promise<LandUse> {
    const own = new Map<string, LandUseSquare>();
    for (let i = Math.floor(x0 / SQUARE_M); i <= Math.floor(x1 / SQUARE_M); i++) for (let j = Math.floor(z0 / SQUARE_M); j <= Math.floor(z1 / SQUARE_M); j++) {
      const key = `${i},${j}`; let square = this.squares.get(key), complete = true;
      if (square === undefined) {
        const result = await this.cells.aroundWithStatus(i * SQUARE_M - 32, j * SQUARE_M - 32, (i + 1) * SQUARE_M + 32, (j + 1) * SQUARE_M + 32);
        square = result.cells.length ? useOfSquare(result.cells, i, j) : null;
        complete = result.complete;
      }
      // Show what is available now, but retry an incomplete classification on the next read.
      if (complete) { this.squares.delete(key); this.squares.set(key, square); }
      if (square) own.set(key, square);
    }
    for (const old of this.squares.keys()) { if (this.squares.size <= KEPT) break; this.squares.delete(old); }
    return new LandUse(own, await this.cells.around(x0, z0, x1, z1));
  }
}
export class LandUse {
  constructor(private readonly squares: ReadonlyMap<string, LandUseSquare>, /** The land cells that reach into it. */ readonly cells: readonly OpenCell[] = []) {}
  private i = NaN; private j = NaN; private last: LandUseSquare | undefined;
  /** Questions come in rows, nearly always in the square of the one before. */
  private square(x: number, z: number): LandUseSquare | undefined {
    const i = Math.floor(x / SQUARE_M), j = Math.floor(z / SQUARE_M); if (i === this.i && j === this.j) return this.last;
    this.i = i; this.j = j; return this.last = this.squares.get(`${i},${j}`);
  }
  /** The land class at a point of the section's plan (LAND.none where nothing is mapped). */
  at(x: number, z: number): number {
    const square = this.square(x, z); if (!square) return LAND.none;
    const step = SQUARE_M / CLASS_PX, q = Math.floor((x - Math.floor(x / SQUARE_M) * SQUARE_M) / step), r = Math.floor((z - Math.floor(z / SQUARE_M) * SQUARE_M) / step);
    return square.classes[r * CLASS_PX + q]!;
  }
  /** Water at the point itself or within `radiusM` of it. */
  waterWithin(x: number, z: number, radiusM: number): boolean {
    if (this.at(x, z) === LAND.water) return true;
    for (let r = radiusM; r > 1; r -= 6) for (let k = 0, n = r > 8 ? 16 : 8; k < n; k++) { const a = k * 2 * Math.PI / n; if (this.at(x + Math.cos(a) * r, z + Math.sin(a) * r) === LAND.water) return true; }
    return false;
  }
  disturbance(x:number,z:number){return this.square(x,z)?.disturbance?.(x,z)??0;}
  field(x: number, z: number): Field | null { return this.square(x, z)?.field(x, z) ?? null; }
  region(x: number, z: number): Region | null { return this.square(x, z)?.region ?? null; }
}
