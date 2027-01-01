/**
 * Lays a road tile's paint on its pavement and makes its render buffers. The page plans the main line's lines from
 * its own mesh rows (render/world.ts); laying them cuts every line at every pavement triangle, which held up a frame
 * for a tenth of a second on a weak computer. So the tile worker lays them (app/tile-workshop-host.ts), or the page
 * does without one, a few lines at a time: `layPaint` stops after each line.
 */
import type { IndexedSurface } from '../world/surface-sampler';
import type { InterchangePaint } from '../world/interchanges';
import { breakEdgeLines, interchangeStrips, type EdgeBreak } from './interchange-markings';
import { MarkingDrape } from './marking-drape';
import { packPartition, partitionSurface, type RenderPartition } from './mesh-geometry';
import { featherStrip, layLine, markingStrips, rumbleStrip, type MarkingLine, type Strip } from './road-markings';

/** What `layPaint` reads of a road tile's surface (SurfaceMesh). */
export interface PaintedPavement extends IndexedSurface {
  overlays?: { paint?: readonly InterchangePaint[]; paintSurface?: IndexedSurface; edgeBreaks?: readonly EdgeBreak[] };
}
export interface PreparedRoadMarkings {
  center: readonly RenderPartition[]; edges: readonly RenderPartition[];
  rumble?: readonly RenderPartition[];
  /** Ramp, gore, lane-drop and crossroad paint. */
  interchange?: { white: readonly RenderPartition[]; yellow: readonly RenderPartition[] };
}

const buffers = (strip: Strip): RenderPartition[] => {
  const wide = featherStrip(strip);
  return partitionSurface(wide.positions, wide.indices, wide.uvs, []).map(packPartition);
};

export function* layPaint(planned: readonly MarkingLine[], road: PaintedPavement): Generator<void, PreparedRoadMarkings> {
  const { overlays } = road, main = overlays?.paintSurface ?? road;
  // The main line's paint lies on its own pavement, below any interchange deck.
  let drape = new MarkingDrape([main]);
  yield;
  const laid: MarkingLine[] = [];
  for (const line of planned) {
    laid.push(...breakEdgeLines(layLine(line, drape), overlays?.edgeBreaks ?? []));
    yield;
  }
  const strips = markingStrips(laid), center = buffers(strips.center);
  yield;
  const edges = buffers(strips.edges), grooves=rumbleStrip(laid);
  const rumble=grooves.indices.length?partitionSurface(grooves.positions,grooves.indices,grooves.uvs,[]).map(packPartition):undefined;
  if (!overlays?.paint?.length) return { center, edges, ...(rumble?{rumble}:{}) };
  yield;
  // Interchange paint lies on the whole tile's pavement at its own level (a ramp under the highway keeps its lines).
  drape = new MarkingDrape([road], 16, 1.2); yield;
  const white: Strip = { positions: [], indices: [], uvs: [] }, yellow: Strip = { positions: [], indices: [], uvs: [] };
  for (const line of overlays.paint) { interchangeStrips([line], drape, { white, yellow }); yield; }
  return { center, edges, ...(rumble?{rumble}:{}), interchange: { white: buffers(white), yellow: buffers(yellow) } };
}

/** All of it at once. */
export function laidPaint(planned: readonly MarkingLine[], road: PaintedPavement): PreparedRoadMarkings {
  const steps = layPaint(planned, road);
  for (;;) { const step = steps.next(); if (step.done) return step.value; }
}
