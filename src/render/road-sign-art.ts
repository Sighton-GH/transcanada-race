/**
 * Sign faces drawn for the game on a 2D canvas, in the manner of BC (MUTCDC) highway signs:
 * green guide signs with a white border and white lettering, white regulatory signs, yellow
 * diamond warnings and the green Trans-Canada shield. Shapes, symbols and lettering are this
 * game's own drawings (generic sans-serif lettering, a simplified maple leaf); no imagery or
 * sign artwork is copied. Areas outside a sign's shape are left transparent and cut out.
 */
import type { RouteShield, SignArt } from '../world/road-signs';

export const SIGN_COLOURS = Object.freeze({
  green: '#0b6a43', white: '#f4f6f2', black: '#151515', yellow: '#f2c21b', tchGreen: '#0d7a3e', brown: '#5b3a1e',
});
const FONT = '"Overpass","Roboto Condensed","Arial Narrow",Arial,Helvetica,sans-serif';

type Ctx = CanvasRenderingContext2D;

function roundRect(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r);
  c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r);
  c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath();
}

/** Text that fits `maxWidth`: the font shrinks (to 70 %) and then squeezes horizontally. */
function fitText(c: Ctx, text: string, x: number, y: number, size: number, maxWidth: number, align: CanvasTextAlign = 'center', weight = '600') {
  let px = size;
  c.font = `${weight} ${px}px ${FONT}`;
  let width = c.measureText(text).width;
  while (width > maxWidth && px > size * .7) { px -= 1; c.font = `${weight} ${px}px ${FONT}`; width = c.measureText(text).width; }
  c.textAlign = align; c.textBaseline = 'middle';
  if (width > maxWidth && width > 0) {
    const k = maxWidth / width;
    c.save(); c.translate(x, y); c.scale(k, 1); c.fillText(text, 0, 0); c.restore();
  } else c.fillText(text, x, y);
}

/** Green guide panel with its white border; returns the inner box. */
function guidePanel(c: Ctx, x: number, y: number, w: number, h: number, ppm: number, fill: string = SIGN_COLOURS.green) {
  const r = Math.min(.12 * ppm, h / 6);
  c.fillStyle = fill; roundRect(c, x, y, w, h, r); c.fill();
  const inset = .05 * ppm, line = Math.max(2, .035 * ppm);
  c.strokeStyle = SIGN_COLOURS.white; c.lineWidth = line;
  roundRect(c, x + inset, y + inset, w - 2 * inset, h - 2 * inset, Math.max(1, r - inset)); c.stroke();
  return { x: x + inset * 2, y: y + inset * 2, w: w - inset * 4, h: h - inset * 4 };
}

/** Shield outline used for numbered routes: flat top with notched shoulders and a pointed foot. */
function shieldPath(c: Ctx, cx: number, cy: number, s: number) {
  const w = s * .5, h = s * .56;
  c.beginPath();
  c.moveTo(cx - w, cy - h * .85); c.quadraticCurveTo(cx - w * .5, cy - h * .7, cx, cy - h);
  c.quadraticCurveTo(cx + w * .5, cy - h * .7, cx + w, cy - h * .85);
  c.lineTo(cx + w, cy + h * .1); c.quadraticCurveTo(cx + w * .9, cy + h * .7, cx, cy + h);
  c.quadraticCurveTo(cx - w * .9, cy + h * .7, cx - w, cy + h * .1); c.closePath();
}

/** A simplified eleven-point maple leaf centred at (cx, cy), about `s` tall. */
function mapleLeaf(c: Ctx, cx: number, cy: number, s: number) {
  const pts: Array<[number, number]> = [
    [0, -.5], [.08, -.33], [.2, -.38], [.16, -.12], [.38, -.27], [.33, -.15], [.47, -.11], [.32, .03], [.36, .1], [.12, .07], [.05, .2], [.03, .2], [.03, .45], [-.03, .45], [-.03, .2], [-.05, .2], [-.12, .07], [-.36, .1], [-.32, .03], [-.47, -.11], [-.33, -.15], [-.38, -.27], [-.16, -.12], [-.2, -.38], [-.08, -.33],
  ];
  c.beginPath();
  pts.forEach(([x, y], i) => { const px = cx + x * s, py = cy + y * s; if (i) c.lineTo(px, py); else c.moveTo(px, py); });
  c.closePath();
}

function drawShield(c: Ctx, shield: RouteShield, cx: number, cy: number, s: number) {
  if (shield.network === 'tch') {
    shieldPath(c, cx, cy, s); c.fillStyle = SIGN_COLOURS.tchGreen; c.fill(); c.lineWidth = s * .04; c.strokeStyle = SIGN_COLOURS.white; c.stroke();
    c.fillStyle = SIGN_COLOURS.white; mapleLeaf(c, cx, cy - s * .02, s * .82); c.fill();
    c.fillStyle = SIGN_COLOURS.tchGreen; fitText(c, shield.number, cx, cy - s * .02, s * .34, s * .4, 'center', '700');
  } else {
    shieldPath(c, cx, cy, s); c.fillStyle = SIGN_COLOURS.white; c.fill(); c.lineWidth = s * .05; c.strokeStyle = SIGN_COLOURS.black; c.stroke();
    c.fillStyle = SIGN_COLOURS.black; fitText(c, shield.number, cx, cy + s * .04, s * .46, s * .78, 'center', '700');
  }
  if (shield.direction) {
    c.fillStyle = SIGN_COLOURS.white;
    fitText(c, ({ N: 'North', S: 'South', E: 'East', W: 'West' } as const)[shield.direction], cx + s * .58, cy, s * .32, s * 1.6, 'left', '600');
  }
}

/** An arrow pointing up and to the right (the exit direction), drawn in white. */
function exitArrow(c: Ctx, cx: number, cy: number, s: number) {
  c.save(); c.translate(cx, cy); c.rotate(Math.PI / 4); c.fillStyle = SIGN_COLOURS.white;
  c.beginPath();
  c.moveTo(0, -s * .5); c.lineTo(s * .3, -s * .12); c.lineTo(s * .1, -s * .12); c.lineTo(s * .1, s * .5);
  c.lineTo(-s * .1, s * .5); c.lineTo(-s * .1, -s * .12); c.lineTo(-s * .3, -s * .12); c.closePath(); c.fill();
  c.restore();
}

function exitTab(c: Ctx, exit: string, box: { x: number; y: number; w: number; h: number }, ppm: number) {
  const tw = Math.min(box.w * .55, (exit.length * .26 + 1.5) * ppm), th = .5 * ppm, x = box.x + box.w - tw, y = box.y;
  c.strokeStyle = SIGN_COLOURS.white; c.lineWidth = Math.max(2, .03 * ppm); roundRect(c, x, y, tw, th, .06 * ppm); c.stroke();
  c.fillStyle = SIGN_COLOURS.white; fitText(c, `EXIT ${exit}`, x + tw / 2, y + th / 2 + .01 * ppm, .34 * ppm, tw * .9, 'center', '700');
  return th;
}

function deer(c: Ctx, cx: number, cy: number, s: number) {
  c.fillStyle = SIGN_COLOURS.black; c.strokeStyle = SIGN_COLOURS.black; c.lineCap = 'round';
  c.beginPath(); c.ellipse(cx - s * .02, cy, s * .2, s * .09, -.1, 0, Math.PI * 2); c.fill();
  c.lineWidth = s * .045;
  for (const [x0, x1] of [[-.17, -.24], [-.1, -.12], [.07, .12], [.13, .2]] as const) { c.beginPath(); c.moveTo(cx + x0 * s, cy + s * .04); c.lineTo(cx + x1 * s, cy + s * .3); c.stroke(); }
  c.beginPath(); c.moveTo(cx + s * .14, cy - s * .04); c.lineTo(cx + s * .24, cy - s * .2); c.stroke();
  c.beginPath(); c.ellipse(cx + s * .28, cy - s * .22, s * .07, s * .04, -.4, 0, Math.PI * 2); c.fill();
  c.lineWidth = s * .025;
  for (const k of [-1, 1]) { c.beginPath(); c.moveTo(cx + s * .25, cy - s * .25); c.lineTo(cx + s * (.22 + k * .03), cy - s * .38); c.lineTo(cx + s * (.17 + k * .02), cy - s * .42); c.stroke(); }
}

function curveArrow(c: Ctx, cx: number, cy: number, s: number, right: boolean) {
  const k = right ? 1 : -1;
  c.strokeStyle = SIGN_COLOURS.black; c.fillStyle = SIGN_COLOURS.black; c.lineWidth = s * .09; c.lineCap = 'butt';
  c.beginPath(); c.moveTo(cx - k * s * .08, cy + s * .34); c.lineTo(cx - k * s * .08, cy); c.quadraticCurveTo(cx - k * s * .08, cy - s * .2, cx + k * s * .14, cy - s * .2); c.stroke();
  c.beginPath(); c.moveTo(cx + k * s * .3, cy - s * .2); c.lineTo(cx + k * s * .12, cy - s * .36); c.lineTo(cx + k * s * .12, cy - s * .04); c.closePath(); c.fill();
}

/**
 * Draws one face into the box (x, y, w, h) of a canvas; `ppm` is canvas pixels per metre of the
 * real panel. The box has the panel's own aspect.
 */
export function drawSignArt(c: Ctx, art: SignArt, x: number, y: number, w: number, h: number, ppm: number): void {
  c.clearRect(x, y, w, h);
  switch (art.kind) {
    case 'exit-advance': case 'exit-direction': {
      const box = guidePanel(c, x, y, w, h, ppm), row = .55 * ppm;
      let cy = box.y + exitTab(c, art.exit, box, ppm) + row * .55;
      if (art.shields?.length) {
        const s = .5 * ppm, total = art.shields.length * s * 2.2;
        art.shields.forEach((shield, i) => drawShield(c, shield, box.x + box.w / 2 - total / 2 + s * (1.1 + 2.2 * i) - s * .5, cy, s));
        cy += row;
      }
      c.fillStyle = SIGN_COLOURS.white;
      const textWidth = art.kind === 'exit-direction' ? box.w * .78 : box.w * .94;
      for (const line of art.lines) { fitText(c, line, box.x + textWidth / 2, cy, .36 * ppm, textWidth); cy += row; }
      if (art.kind === 'exit-advance') fitText(c, art.distance, box.x + box.w / 2, cy, .32 * ppm, box.w * .5, 'center', '600');
      else exitArrow(c, box.x + box.w * .89, box.y + box.h * .62, Math.min(box.w * .2, box.h * .5));
      return;
    }
    case 'exit-gore': {
      const box = guidePanel(c, x, y, w, h, ppm);
      c.fillStyle = SIGN_COLOURS.white;
      fitText(c, 'EXIT', box.x + box.w * .36, box.y + box.h * .32, .34 * ppm, box.w * .66, 'center', '700');
      fitText(c, art.exit, box.x + box.w * .36, box.y + box.h * .74, .34 * ppm, box.w * .66, 'center', '700');
      exitArrow(c, box.x + box.w * .82, box.y + box.h * .5, box.h * .7);
      return;
    }
    case 'next-exits': case 'destinations': {
      const box = guidePanel(c, x, y, w, h, ppm), row = box.h / art.rows.length;
      c.fillStyle = SIGN_COLOURS.white;
      art.rows.forEach(([name, distance], i) => {
        const cy = box.y + row * (i + .5);
        fitText(c, name, box.x + .1 * ppm, cy, .34 * ppm, box.w * .68, 'left');
        fitText(c, art.kind === 'destinations' ? `${distance}` : distance, box.x + box.w - .1 * ppm, cy, .34 * ppm, box.w * .28, 'right');
      });
      return;
    }
    case 'speed': {
      c.fillStyle = SIGN_COLOURS.white; roundRect(c, x, y, w, h, .05 * ppm); c.fill();
      c.strokeStyle = SIGN_COLOURS.black; c.lineWidth = .025 * ppm; roundRect(c, x + .03 * ppm, y + .03 * ppm, w - .06 * ppm, h - .06 * ppm, .04 * ppm); c.stroke();
      c.fillStyle = SIGN_COLOURS.black;
      fitText(c, String(art.kmh), x + w / 2, y + h * .42, .56 * ppm, w * .86, 'center', '700');
      fitText(c, 'km/h', x + w / 2, y + h * .8, .2 * ppm, w * .7, 'center', '600');
      return;
    }
    case 'route-marker': {
      const tab = h * .24;
      c.fillStyle = SIGN_COLOURS.white; roundRect(c, x, y, w, tab, .04 * ppm); c.fill();
      c.fillStyle = SIGN_COLOURS.black; fitText(c, art.direction, x + w / 2, y + tab / 2, .16 * ppm, w * .85, 'center', '700');
      drawShield(c, { network: 'tch', number: '1' }, x + w / 2, y + tab + (h - tab) / 2, Math.min(w, h - tab) * .95);
      return;
    }
    case 'community': {
      const box = guidePanel(c, x, y, w, h, ppm);
      c.fillStyle = SIGN_COLOURS.white;
      if (art.detail) {
        fitText(c, art.detail, box.x + box.w / 2, box.y + box.h * .24, .22 * ppm, box.w * .9, 'center', '600');
        fitText(c, art.name, box.x + box.w / 2, box.y + box.h * .66, .4 * ppm, box.w * .94, 'center', '700');
      } else fitText(c, art.name, box.x + box.w / 2, box.y + box.h / 2, .4 * ppm, box.w * .94, 'center', '700');
      return;
    }
    case 'warning': {
      const cx = x + w / 2, cy = y + h / 2, r = Math.min(w, h) / 2;
      const diamond = (k: number) => { c.beginPath(); c.moveTo(cx, cy - r * k); c.lineTo(cx + r * k, cy); c.lineTo(cx, cy + r * k); c.lineTo(cx - r * k, cy); c.closePath(); };
      c.fillStyle = SIGN_COLOURS.yellow; diamond(.99); c.fill();
      c.strokeStyle = SIGN_COLOURS.black; c.lineWidth = r * .045; diamond(.9); c.stroke();
      if (art.symbol === 'deer') deer(c, cx, cy, r * 1.05); else curveArrow(c, cx, cy, r * 1.1, art.symbol === 'curve-right');
      return;
    }
  }
}
