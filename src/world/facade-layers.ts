/**
 * The layers of the two texture arrays every building is drawn from (src/render/facade-textures.ts)
 * and how geometry refers to them (src/world/building-shapes.ts). Shared by both so a wall can
 * never name a layer that is not painted.
 */

/** Cladding and roofing, repeating; one repeat covers CLAD_REPEAT_M metres both ways. */
export const CLAD = { siding: 0, stucco: 1, brick: 2, metal: 3, concrete: 4, board: 5, shingle: 6, seam: 7, membrane: 8, plain: 9, grime: 10 } as const;
export type Clad = (typeof CLAD)[keyof typeof CLAD];
export const CLAD_REPEAT_M: readonly number[] = [3, 4, 3, 3, 6, 3, 3, 3.2, 6, 4, 8];
export const CLAD_LAYERS = 11;

/**
 * Openings: one layer shows one bay of one storey. A wall names the first layer of a set and how
 * many follow it; the shader picks one per bay, so windows differ along a wall drawn as one quad.
 */
export const OPENING = {
  none: 0,
  /** Houses: blank, slider, paired hung windows, small, picture window. */
  house: 0, houseCount: 5,
  /** Apartments: patio door and window, wide window. */
  apartment: 5, apartmentCount: 2,
  door: 7, garage: 8, garageDouble: 9,
  /** Continuous shop glazing: plain bay, bay with a door. */
  shop: 10, shopCount: 1, shopDoor: 11,
  /** Office strip glazing and full curtain wall. */
  ribbon: 12, curtain: 13,
  dock: 14, manDoor: 15, motel: 16, barnDoor: 17, basement: 18,
  /** Dark-framed punched windows of commercial and civic walls. */
  punched: 19, clerestory: 20, church: 21,
  /** Lit panels under a canopy; fuel pump face; price board. */
  soffitLight: 22, pump: 23, price: 24,
  /** Four signs a layer, stacked. */
  signs: 25, signLayers: 5,
} as const;
export const OPENING_LAYERS = 30;
export const SIGNS_PER_LAYER = 4;
/** Generic trade words only: no brand, no real business. */
export const SIGN_WORDS = ['CAFE', 'GROCERY', 'BAKERY', 'PHARMACY', 'HARDWARE', 'TIRES', 'FURNITURE', 'DENTAL', 'PIZZA', 'AUTO PARTS', 'STORAGE', 'LUMBER', 'MOTEL', 'HOTEL', 'OFFICES', 'FUEL','ELM SCHOOL','CEDAR STOP','VALE INN','PINE MART'] as const;
export type SignWord = (typeof SIGN_WORDS)[number];

/** How an opening's glass behaves after dark. */
export const LIT = { rooms: 0, business: 1, always: 2, never: 3 } as const;
