/** Cables and wires, which the renderer keeps whole from far off (render/thin-lines.ts): each vertex carries this minus half the thickness in metres as its u, far outside any texture. */
export const THIN_LINE_U = -1000;
export const thinLineU = (thicknessM: number) => THIN_LINE_U - thicknessM / 2;
