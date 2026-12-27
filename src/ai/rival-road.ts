/**
 * The road as the rivals read it, once for the whole field (06-RACER-AI, D39): its bends and slopes, and the line a
 * racing driver takes through the bends inside the lanes that run their way. Lines are solved a stretch at a time, where
 * a rival is, and kept for the next one to come by.
 */
import { eastHasExtra } from '../world/lane-survey';
import type { WorldRoute } from '../world/route';
import { twoWayLaneCentres } from '../world/carriageway';
import { RacingLine } from './racing-line';
import { routeCurvatureSampler, type RoadShape } from './rival-pace';

/** Metres kept between the middle of a car and the edge of the lanes, and the centre line of a two-way road. */
const EDGE_M = 1.75, CENTRE_LINE_M = 1.6;
const shapes = new WeakMap<WorldRoute, RoadShape>();

export function rivalRoadShape(route: WorldRoute): RoadShape {
  let shape = shapes.get(route); if (shape) return shape;
  let frame = route.frame, line = make();
  function make() {
    return new RacingLine(route, { spacingM: 12, limits: (s, width) => {
      const low = route.twoWayAt(s) ? twoWayLaneCentres(width, eastHasExtra(route, s)).centreLineM + CENTRE_LINE_M : EDGE_M - width / 2, high = width / 2 - EDGE_M;
      return low < high ? [low, high] : [(low + high) / 2, (low + high) / 2];
    } });
  }
  const solved = () => { if (frame !== route.frame) { frame = route.frame; line = make(); } return line; };
  shape = Object.assign(routeCurvatureSampler(s => route.sample(s), route.length), { lineCurvatureAt: (s: number) => solved().curvatureAt(s), lineOffsetAt: (s: number) => solved().offsetAt(s) });
  shapes.set(route, shape); return shape;
}
