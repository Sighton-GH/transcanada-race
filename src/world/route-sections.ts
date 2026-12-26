/**
 * The race road from Horseshoe Bay is one route made of sections (src/world/race-world.ts):
 * each section is one Highway 1 world package (src/race/legs.ts) with its own route id,
 * corridor data and chainage from zero. Lookups that are keyed by a route id (medians,
 * roadside, fuel stations, scenery) use this registry to find the section, and the section's
 * own chainage, behind a chainage of the joined route. A route that is not joined is its own
 * only section, so every lookup keeps working unchanged for a single package.
 */
export interface RouteSectionRef {
  /** Route id of the section's own world package. */
  routeId: string;
  /** Where the section starts and ends on the joined route (joined chainage). */
  startM: number;
  endM: number;
  /** Joined chainage of the section's own chainage zero. */
  offsetM: number;
}

const JOINED = new Map<string, readonly RouteSectionRef[]>();

/** Registers a joined route's sections, in road order. */
export function registerJoinedRoute(routeId: string, sections: readonly RouteSectionRef[]): void {
  if (!sections.length) throw new Error('A joined route needs at least one section');
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i]!;
    if (!s.routeId || !(s.endM > s.startM) || !Number.isFinite(s.offsetM) || (i > 0 && Math.abs(sections[i - 1]!.endM - s.startM) > 1e-6)) throw new Error('Joined route sections must be contiguous and in road order');
  }
  JOINED.set(routeId, Object.freeze(sections.map(s => Object.freeze({ ...s }))));
}

/** The sections of a joined route; undefined for a plain route. */
export function joinedSections(routeId: string): readonly RouteSectionRef[] | undefined { return JOINED.get(routeId); }

/** The section holding a joined chainage (the end of a section belongs to the next one). */
export function sectionRefAt(routeId: string, chainage: number): RouteSectionRef | undefined {
  const sections = JOINED.get(routeId);
  if (!sections) return undefined;
  for (let i = sections.length - 1; i >= 0; i--) if (chainage >= sections[i]!.startM) return sections[i];
  return sections[0];
}

/** The route id and that route's own chainage behind a chainage of `routeId`. */
export function sectionChainage(routeId: string, chainage: number): { routeId: string; chainage: number } {
  const section = sectionRefAt(routeId, chainage);
  return section ? { routeId: section.routeId, chainage: chainage - section.offsetM } : { routeId, chainage };
}

/** Every route id behind `routeId`: its sections' ids, or itself. */
export function sectionRouteIds(routeId: string): readonly string[] {
  return JOINED.get(routeId)?.map(section => section.routeId) ?? [routeId];
}

/**
 * Over this length after a join, a section's road, ground, trees and line are bent onto the end
 * of the section before it. Packages built one after another meet within a few metres, not
 * exactly: the Kamloops to Salmon Arm package starts 8.2 m to the right of the end of the Cache
 * Creek to Kamloops one (both move their line to the eastbound carriageway there, by different
 * amounts), the others 1 to 4 m apart. A sidestep that size at a join would throw a car off the
 * road. 240 m is the taper the builder uses for its own carriageway moves.
 */
export const JOIN_BLEND_M = 240;
/** Share of the join offset still applied at `localM` metres into a section: 1 at its start, 0 from JOIN_BLEND_M on (smoothstep). */
export function joinBlendWeight(localM: number, blendM = JOIN_BLEND_M): number {
  const t = Math.min(1, Math.max(0, localM / blendM));
  return 1 - t * t * (3 - 2 * t);
}

/** The turn onto the last bearing of the section before is taken out again over this length. */
export const JOIN_TURN_M = 120;
/** Ground further than this beside the road moves as if it were this far out. */
const JOIN_TURN_REACH_M = 60;
/** How the start of a section is bent onto the end of the section before it (its own frame):
 * moved by `delta`, turned by `turnRad` about its start so the two bearings agree, and pitched
 * by `grade` so the two grades agree. Two packages meet at up to 14 degrees otherwise. */
export interface JoinBend { delta: { x: number; y: number; z: number }; start: { x: number; z: number }; turnRad: number; grade: number }
/** Move of a point of the section: `at` in the section's frame, `localM` its distance into the
 * section, `lateral` and `heading` those of its projection on the route. The one function the
 * route line and every tile surface are bent by. */
export function joinOffset(bend: JoinBend, at: { x: number; z: number }, localM: number, lateral = 0, heading = 0): { x: number; y: number; z: number } {
  const w = joinBlendWeight(localM), t = joinBlendWeight(localM, JOIN_TURN_M);
  const far = lateral - Math.max(-JOIN_TURN_REACH_M, Math.min(JOIN_TURN_REACH_M, lateral));
  const x = at.x - bend.start.x - Math.cos(heading) * far, z = at.z - bend.start.z + Math.sin(heading) * far;
  // Headings turn clockwise from +z (north) to +x (east).
  const c = Math.cos(bend.turnRad) - 1, s = Math.sin(bend.turnRad);
  return { x: bend.delta.x * w + (c * x + s * z) * t, y: bend.delta.y * w + bend.grade * Math.max(0, localM) * t, z: bend.delta.z * w + (c * z - s * x) * t };
}

/** Bench, Len's and Tupper covers in the Rogers Pass inventory. The NRN
 * tunnel stations give the exact ends within this five-shed corridor. */
export function rogersShedCorridor(id: string, s: number): boolean {
  const at = sectionChainage(id, s);
  return at.routeId === 'hwy1-revelstoke-golden-dev-v1' && at.chainage >= 70000 && at.chainage < 74000;
}
