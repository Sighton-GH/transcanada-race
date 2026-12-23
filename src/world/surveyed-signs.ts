/** Shape of the real sign data under src/world/generated/highway-1-signs.ts (scripts/highway-signs.mjs). */
import type { SignArt } from './road-signs';

/**
 * Where a sign stands, as the inventory has it. Side: R right of its own traffic, L left of a
 * one-way road (its median), M median, B one each side, A across the road. Mount: `ground` on
 * posts, `overhead` on an arm from the roadside, `bridge` on a gantry across the lanes.
 */
export interface SurveyedSign {
  /** Chainage on the section's own route. */
  readonly s: number;
  readonly side: 'R' | 'L' | 'M' | 'B' | 'A';
  readonly mount: 'ground' | 'overhead' | 'bridge';
  /** From left to right for panels side by side; a `plate` hangs under the face before it. */
  readonly faces: readonly SignArt[];
  /** Faces the other direction's traffic. */
  readonly against?: boolean;
  /** Not from a survey: the place and wording follow the usual pattern. */
  readonly modelled?: boolean;
}
export interface SurveyedSigns {
  /** Gores of the eastbound exits: chainage and exit number. */
  readonly exits: readonly (readonly [number, string])[];
  /** Chainages of the avalanche paths that cross the road. */
  readonly avalanchePaths: readonly number[];
  readonly signs: readonly SurveyedSign[];
}
