/**
 * Faces of the temporary signs and message boards, drawn on one texture of 16 cells. BC practice in outline: black on
 * orange diamonds for temporary conditions, black on white for the limit. Drawn here; no artwork is copied.
 */
import type { SignFace } from '../world/road-scene-layout';
import { FACE_SIZE } from './scene-models';

type Ctx = CanvasRenderingContext2D;
export const FACE_NAMES = [...Object.keys(FACE_SIZE) as SignFace[], 'board:LANE|CLOSED|AHEAD', 'board:SINGLE|LANE|TRAFFIC'] as const;
export const FACE_COLUMNS = 4, FACE_ROWS = 4;
/** Texture coordinates of a face, v up. */
export function faceRect(name: string): { u0: number; v0: number; u1: number; v1: number } {
  const i = Math.max(0, (FACE_NAMES as readonly string[]).indexOf(name)), c = i % FACE_COLUMNS, r = Math.floor(i / FACE_COLUMNS), e = 1 / 256;
  return { u0: (c + e) / FACE_COLUMNS, u1: (c + 1 - e) / FACE_COLUMNS, v0: 1 - (r + 1 - e) / FACE_ROWS, v1: 1 - (r + e) / FACE_ROWS };
}
const ORANGE = '#f5700a', BLACK = '#0c0c0c', WHITE = '#f3f4f1', FONT = '"Highway Gothic","Arial Narrow",Arial,sans-serif';

/** Draws every face; `px` is the size of a cell. */
export function drawFaces(c: Ctx, px: number): void {
  c.clearRect(0, 0, px * FACE_COLUMNS, px * FACE_ROWS);
  FACE_NAMES.forEach((name, i) => {
    c.save(); c.translate((i % FACE_COLUMNS) * px, Math.floor(i / FACE_COLUMNS) * px); c.beginPath(); c.rect(0, 0, px, px); c.clip(); c.scale(px / 100, px / 100);
    if (name.startsWith('board:')) board(c, name.slice(6).split('|')); else face(c, name as SignFace);
    c.restore();
  });
}
function plate(c: Ctx, fill: string, r: number, line: number, inset: number): void {
  rounded(c, 0, 0, 100, 100, r); c.fillStyle = fill; c.fill(); rounded(c, inset, inset, 100 - 2 * inset, 100 - 2 * inset, Math.max(1, r - inset * .5)); c.strokeStyle = BLACK; c.lineWidth = line; c.stroke();
}
function rounded(c: Ctx, x: number, y: number, w: number, h: number, r: number): void { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function words(c: Ctx, lines: readonly string[], size: number, y: number, step: number, width = 92, x = 50): void {
  c.fillStyle = BLACK; c.textAlign = 'center'; c.textBaseline = 'middle';
  lines.forEach((line, i) => { let s = size; c.font = `bold ${s}px ${FONT}`; const w = c.measureText(line).width; if (w > width) { s *= width / w; c.font = `bold ${s}px ${FONT}`; } c.fillText(line, x, y + i * step); });
}
function path(c: Ctx, points: readonly (readonly [number, number])[], close = true): void { c.beginPath(); points.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); if (close) c.closePath(); }

function face(c: Ctx, name: SignFace): void {
  if (name.startsWith('max-')) { // Two parts: the limit, and the orange tab that says why.
    plate(c, WHITE, 7, 2, 3); c.fillStyle = ORANGE; c.fillRect(4.2, 80, 91.6, 15.6); words(c, ['WORK ZONE'], 11, 88.4, 0, 84); words(c, ['MAXIMUM'], 17, 17, 0, 84); words(c, [name.slice(4)], 56, 52, 0, 84); return;
  }
  if (name === 'stop-here') { plate(c, WHITE, 7, 2, 3); words(c, ['STOP', 'HERE ON'], 22, 19, 21, 84); words(c, ['RED'], 24, 62, 0, 84); c.lineWidth = 6; c.strokeStyle = BLACK; c.beginPath(); c.moveTo(70, 78); c.lineTo(36, 88); c.stroke(); path(c, [[24, 91.5], [39, 81], [41.5, 93]]); c.fillStyle = BLACK; c.fill(); return; }
  if (name === 'end-works') { plate(c, ORANGE, 6, 1.8, 3); c.save(); c.translate(50, 50); c.scale(.62, 1); words(c, ['END', 'CONSTRUCTION'], 30, -20, 38, 138, 0); c.restore(); return; }
  // Diamonds: the plate is turned an eighth of a turn, so the drawing turns back.
  plate(c, ORANGE, 7, 2, 3); c.translate(50, 50); c.rotate(Math.PI / 4); c.fillStyle = BLACK; c.strokeStyle = BLACK;
  // From here x is right and y is down on the standing sign, 0 in the middle; the corners are 70 away.
  c.lineCap = 'butt'; c.lineJoin = 'round';
  if (name === 'works-ahead') { // Someone with a shovel at a heap.
    c.beginPath(); c.arc(-6, -37, 7, 0, 7); c.fill(); c.lineWidth = 11; c.lineCap = 'round'; c.beginPath(); c.moveTo(-9, -24); c.lineTo(-17, 2); c.stroke(); c.lineWidth = 8.5; c.beginPath(); c.moveTo(-17, 2); c.lineTo(-7, 17); c.lineTo(-11, 36); c.moveTo(-18, 3); c.lineTo(-25, 20); c.lineTo(-33, 36); c.stroke(); c.lineWidth = 5.5; c.beginPath(); c.moveTo(-9, -22); c.lineTo(6, -10); c.lineTo(12, 2); c.moveTo(-12, -18); c.lineTo(-3, -1); c.stroke(); c.lineWidth = 3.2; c.beginPath(); c.moveTo(-8, -6); c.lineTo(25, 21); c.stroke(); path(c, [[20, 20], [27, 14], [35, 26], [28, 29]]); c.fill(); c.beginPath(); c.moveTo(4, 40); c.quadraticCurveTo(14, 21, 24, 27); c.quadraticCurveTo(38, 25, 46, 40); c.closePath(); c.fill(); return;
  }
  if (name === 'signals-ahead') { rounded(c, -13, -38, 26, 72, 6); c.fill(); for (const [y, col] of [[-24, '#d3171b'], [-2, '#f2b705'], [20, '#1f9d55']] as const) { c.fillStyle = col; c.beginPath(); c.arc(0, y, 8.6, 0, 7); c.fill(); } return; }
  if (name === 'lane-ends-left' || name === 'lane-ends-right') { const m = name === 'lane-ends-left' ? -1 : 1; c.lineWidth = 5; c.beginPath(); c.moveTo(-m * 21, 38); c.lineTo(-m * 21, -38); c.moveTo(m * 25, 38); c.lineTo(m * 25, 14); c.lineTo(m * 4, -10); c.lineTo(m * 4, -38); c.stroke(); c.setLineDash([9, 7]); c.lineWidth = 3.5; c.beginPath(); c.moveTo(m * 2, 38); c.lineTo(m * 2, 4); c.stroke(); c.setLineDash([]); return; }
  const text: Partial<Record<SignFace, readonly string[]>> = { 'crash-ahead': ['ACCIDENT', 'AHEAD'], 'left-lane-closed': ['LEFT', 'LANE', 'CLOSED'], 'right-lane-closed': ['RIGHT', 'LANE', 'CLOSED'], 'single-lane': ['SINGLE', 'LANE', 'TRAFFIC'], 'be-prepared-to-stop': ['PREPARE', 'TO', 'STOP'] };
  const lines = text[name] ?? [name]; words(c, lines, lines.length > 2 ? 23 : 24, -(lines.length - 1) * 11.5 + 1, 23, 86, 0);
}
/** Amber letters made of lamps on a black board: 5 x 7 dots each. */
const DOTS: Record<string, readonly number[]> = { A: [14, 17, 17, 31, 17, 17, 17], C: [14, 17, 16, 16, 16, 17, 14], D: [30, 17, 17, 17, 17, 17, 30], E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16], G: [14, 17, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17], I: [14, 4, 4, 4, 4, 4, 14], L: [16, 16, 16, 16, 16, 16, 31], N: [17, 25, 21, 19, 17, 17, 17], O: [14, 17, 17, 17, 17, 17, 14], R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4] };
function board(c: Ctx, lines: readonly string[]): void {
  c.fillStyle = '#0a0a0a'; c.fillRect(0, 0, 100, 100); const dot = 1.86, aspect = 2.2 / 1.35; // The cell is square, the board is not: dots are drawn narrower.
  const dx = dot * 1.0, dy = dot * aspect * 1.0;
  lines.forEach((line, row) => { const width = line.length * 6 - 1, x0 = 50 - width * dx / 2, y0 = 6.5 + row * 31.5; [...line].forEach((letter, k) => DOTS[letter]?.forEach((bits, y) => { for (let x = 0; x < 5; x++) if (bits >> (4 - x) & 1) { c.fillStyle = '#ffa31a'; c.beginPath(); c.ellipse(x0 + (k * 6 + x + .5) * dx, y0 + (y + .5) * dy, dx * .44, dy * .42, 0, 0, 7); c.fill(); } })); });
}
