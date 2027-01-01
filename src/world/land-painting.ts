/** Paints ground map squares for the graphics card. Runs in its own worker (src/app/land-painter.worker.ts), or on the page where there is none. */
import { RACE_SECTIONS, legWorldFetch } from '../race/legs';
import { LandCells } from './land-cells';
import { stallLimited } from './stall-limited';
import type { LandSeason } from './land-seasons';
import { mapLevels, MAP_PX, paintSquare, SQUARE_M } from './land-map';

export interface SquareRequest { readonly id: number; /** From 1, in road order. */ readonly section: number; readonly size: number; readonly i: number; readonly j: number; readonly px: keyof typeof MAP_PX; readonly season: LandSeason; /** The middle of the highway across the square, x and z in the section's plan. */ readonly highway?: readonly number[] }
/** The two drawn layers of a square, full size first, or null where the map is blank. */
export interface PaintedSquare { readonly id: number; readonly retry?: boolean; readonly levels: { readonly colour: Uint8Array[]; readonly detail: Uint8Array[] } | null }

export class SquarePainter {
  private readonly cells = new Map<number, LandCells>();
  constructor(private readonly fetcher: typeof fetch = (input, init) => fetch(input, init)) {}
  async paint({ id, section, size, i, j, px, season, highway }: SquareRequest): Promise<PaintedSquare> {
    let cells = this.cells.get(section);
    if (!cells) { const { leg } = RACE_SECTIONS[section - 1]!; this.cells.set(section, cells = new LandCells(leg.routeId, stallLimited(legWorldFetch(leg, this.fetcher)))); }
    const side = SQUARE_M * size, { cells: open, complete } = await cells.aroundWithStatus(i * side - 32, j * side - 32, (i + 1) * side + 32, (j + 1) * side + 32);
    // A failed indexed cell is not blank land. Never cache a partial paint.
    if (!complete) return { id, levels: null, retry: true };
    if (!open.length) return { id, levels: null };
    const square = paintSquare(open, size, i, j, MAP_PX[px], season, highway);
    return { id, levels: { colour: mapLevels(square.colour, square.colourPx), detail: mapLevels(square.detail, square.detailPx) } };
  }
}
