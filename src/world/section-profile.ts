import { openingEase } from './carriageway-opening';
import { HOPE_ROUTE_ID, hopeOppositeExcluded } from './highway-lanes';

export const HOPE_SCORING_CHAINAGE_M = 171274.7337128037;
/** Length over which a two-way road's edges and centre line open into a divided carriageway's. */
export const MEDIAN_OPENING_M = 100;

/** What a section of the race answers about its carriageways, at its own chainage. */
export interface SectionRules {
  readonly id: string;
  readonly length: number;
  readonly undivided: boolean;
  hasOppositeCarriageway(chainage: number): boolean;
  twoWayAt(chainage: number): boolean;
  undividedAt(chainage: number): boolean;
  dividedShare(chainage: number): number;
}
/** The facts those answers come from: read from a loaded package, or from the race index (src/race/race-index.ts). */
export interface CarriagewayFacts {
  readonly id: string;
  readonly length: number;
  /** See RoutePackage. */
  readonly undivided: boolean;
  readonly dividedSpans?: ReadonlyArray<readonly [number, number]>;
  readonly undividedFromM?: number;
  /** Sections beyond Banff (RoutePackage.corridor). */
  readonly corridor?: { readonly dividedTraffic: boolean };
  structureAt(chainage: number): string | undefined;
  /** Beyond Banff: the lengths over which a divided span opens at its start and closes at its end (0 where it runs on into the next package). */
  openingOf(span: readonly [number, number]): readonly [number, number];
}

/** One set of rules for a section, whether its package is in memory or not. */
export class SectionProfile implements SectionRules {
  constructor(private readonly of: CarriagewayFacts) {}
  get id(): string { return this.of.id; }
  get length(): number { return this.of.length; }
  get undivided(): boolean { return this.of.undivided; }
  /**
   * Whether the other direction's carriageway is drawn beside this one (modelled, see
   * docs/DATA-PROVENANCE.md). Highway 1 is divided from Horseshoe Bay to Hope; the NRN
   * package carries one centreline, so the other side is mirrored across the median
   * barrier. Drawn through the Hope route's tunnels (twin bores); not on the Water Avenue run-out past the finish, or where
   * tools/corridor/hope-highway-1.json excludes it. On the undivided Highway 1 legs beyond
   * Hope, only in their dividedSpans (outside tunnels).
   */
  hasOppositeCarriageway(chainage: number): boolean {
    // The one tunnel beyond Banff, under the St. Lawrence at Montreal, is a twin box as well.
    if (this.of.undivided) return !this.undividedAt(chainage) && (this.of.corridor !== undefined || this.of.structureAt(chainage) !== 'tunnel');
    // Divided Highway 1 keeps both directions through its tunnels: the Cassiar Tunnel is a twin
    // box with a bore for each (src/world/highway-structures.ts), and the short NRN 'tunnel'
    // near Langley is a railway bridge over both carriageways.
    return this.of.id === HOPE_ROUTE_ID && chainage <= HOPE_SCORING_CHAINAGE_M && !hopeOppositeExcluded(chainage);
  }
  /**
   * Whether this chainage lies on a two-way (undivided) package, as `undivided` says of a whole
   * package: the Highway 1 legs beyond Hope, their divided spans included. On the sections beyond
   * Banff traffic uses both carriageways of a divided span (corridor.dividedTraffic), so those are
   * not two-way.
   */
  twoWayAt(chainage: number): boolean { return this.of.undivided && !(this.of.corridor?.dividedTraffic && this.dividedSpanAt(chainage)); }
  /** Whether both directions share the one roadway here (RoutePackage.undivided, except its dividedSpans). */
  undividedAt(chainage: number): boolean { return this.of.undivided && !this.dividedSpanAt(chainage); }
  /** The divided span at a chainage. A span that stops within a metre of the package's end includes the end row. */
  private dividedSpanAt(chainage: number): readonly [number, number] | undefined {
    return this.of.dividedSpans?.find(([from, to]) => chainage >= from && (chainage <= to || to > this.of.length - 1));
  }
  /**
   * How far the road has opened from a two-way road (0) into a divided carriageway (1): eased over
   * MEDIAN_OPENING_M inside each end of a divided span, except where the span runs to the end of
   * its package (the next one carries on divided).
   */
  dividedShare(chainage: number): number {
    const { length, undividedFromM } = this.of, eased = (m: number) => { const t = Math.max(0, Math.min(1, m / MEDIAN_OPENING_M)); return t * t * (3 - 2 * t); };
    if (!this.of.undivided) return undividedFromM === undefined ? 1 : eased(undividedFromM - chainage);
    const span = this.dividedSpanAt(chainage);
    if (!span) return 0;
    if (this.of.corridor) {
      const [open, close] = this.of.openingOf(span);
      return Math.min(open ? openingEase(chainage - span[0], open) : 1, close ? openingEase(span[1] - chainage, close) : 1);
    }
    return eased(Math.min(span[0] < 1 ? MEDIAN_OPENING_M : chainage - span[0], span[1] > length - 1 ? MEDIAN_OPENING_M : span[1] - chainage));
  }
}
