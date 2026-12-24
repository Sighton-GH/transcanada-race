/** Length of a step in plan. Math.hypot does the same but makes garbage on every call, hundreds of megabytes over a tile beside an interchange. */
export const flatM = (dx: number, dz: number): number => Math.sqrt(dx * dx + dz * dz);
