import {look as mapLook} from '../world/styles/active'
/**
 * Sign faces drawn for the game on a 2D canvas, in the manner of BC (MUTCDC) highway signs:
 * green guide signs with a white border and white lettering, white regulatory signs, yellow
 * diamond warnings, blue service and brown park signs, black message boards and the green
 * Trans-Canada shield. Shapes, symbols and lettering are this
 * game's own drawings (generic sans-serif lettering, a simplified maple leaf); no imagery or
 * sign artwork is copied. Areas outside a sign's shape are left transparent and cut out.
 */
import type { PanelArrow, RouteShield, SignArt, WarningSymbol } from '../world/road-signs';

export const SIGN_COLOURS = Object.freeze({
  green: '#0b6a43', white: '#f4f6f2', black: '#151515', yellow: '#f2c21b', tchGreen: '#0d7a3e', brown: '#5b3a1e', blue: '#1b4f93', amber: '#ffb21e', screen: '#0c0d0e',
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

/** Guide panel with its border; returns the inner box. */
function guidePanel(c: Ctx, x: number, y: number, w: number, h: number, ppm: number, fill: string = SIGN_COLOURS.green, border: string = SIGN_COLOURS.white) {
  const r = Math.min(.12 * ppm, h / 6);
  c.fillStyle = fill; roundRect(c, x, y, w, h, r); c.fill();
  const inset = .05 * ppm, line = Math.max(2, .035 * ppm);
  c.strokeStyle = border; c.lineWidth = line;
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

const ARROW_TURN: Record<PanelArrow, number> = { exit: Math.PI / 4, ahead: 0, right: Math.PI / 2, down: Math.PI, left: -Math.PI / 2 };
/** An arrow in the fill of the lettering; the exit's points up and to the right. */
function exitArrow(c: Ctx, cx: number, cy: number, s: number, way: PanelArrow = 'exit', fill: string = SIGN_COLOURS.white) {
  c.save(); c.translate(cx, cy); c.rotate(ARROW_TURN[way]); c.fillStyle = fill;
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

/** Bend, reverse bend or winding road: a stroke up the panel through `points` (in halves of the panel) and a head on its end. */
function roadArrow(c: Ctx, cx: number, cy: number, s: number, points: ReadonlyArray<readonly [number, number]>, mirror: boolean) {
  const k = mirror ? -1 : 1, at = points.map(([x, y]) => [cx + k * x * s, cy - y * s] as const), end = at.at(-1)!, before = at.at(-2)!;
  c.strokeStyle = SIGN_COLOURS.black; c.fillStyle = SIGN_COLOURS.black; c.lineWidth = s * .13; c.lineCap = 'butt'; c.lineJoin = 'round';
  const dx = end[0] - before[0], dy = end[1] - before[1], n = Math.hypot(dx, dy), ux = dx / n, uy = dy / n;
  c.beginPath(); at.forEach(([x, y], i) => { if (!i) c.moveTo(x, y); else if (i < at.length - 1) { const next = at[i + 1]!; c.quadraticCurveTo(x, y, (x + next[0]) / 2, (y + next[1]) / 2); } else c.lineTo(x, y); }); c.stroke();
  const h = s * .3, b = s * .19;
  c.beginPath(); c.moveTo(end[0] + ux * h, end[1] + uy * h); c.lineTo(end[0] - uy * b, end[1] + ux * b); c.lineTo(end[0] + uy * b, end[1] - ux * b); c.closePath(); c.fill();
}

/** The black symbol of a warning diamond, inside a circle of radius `s` about its middle. */
function warningSymbol(c: Ctx, symbol: WarningSymbol, cx: number, cy: number, s: number) {
  const ink = SIGN_COLOURS.black, line = (width: number, points: ReadonlyArray<readonly [number, number]>) => { c.strokeStyle = ink; c.lineWidth = s * width; c.lineCap = 'butt'; c.lineJoin = 'miter'; c.beginPath(); points.forEach(([x, y], i) => { if (i) c.lineTo(cx + x * s, cy - y * s); else c.moveTo(cx + x * s, cy - y * s); }); c.stroke(); };
  const shape = (points: ReadonlyArray<readonly [number, number]>) => { c.fillStyle = ink; c.beginPath(); points.forEach(([x, y], i) => { if (i) c.lineTo(cx + x * s, cy - y * s); else c.moveTo(cx + x * s, cy - y * s); }); c.closePath(); c.fill(); };
  const dot = (x: number, y: number, r: number) => { c.fillStyle = ink; c.beginPath(); c.arc(cx + x * s, cy - y * s, r * s, 0, Math.PI * 2); c.fill(); };
  switch (symbol) {
    case 'curve-left': case 'curve-right': roadArrow(c, cx, cy, s, [[-.12, -.55], [-.12, -.05], [.02, .2], [.2, .38]], symbol === 'curve-left'); return;
    case 'turn-left': case 'turn-right': roadArrow(c, cx, cy, s, [[-.2, -.5], [-.2, .18], [-.2, .18], [.28, .18]], symbol === 'turn-left'); return;
    case 'reverse-left': case 'reverse-right': roadArrow(c, cx, cy, s, [[-.16, -.6], [-.16, -.28], [.2, -.02], [.2, .16], [.02, .42]], symbol === 'reverse-left'); return;
    case 'winding': roadArrow(c, cx, cy, s, [[-.1, -.62], [-.2, -.4], [.2, -.14], [-.2, .14], [.1, .34], [.1, .44]], false); return;
    case 'deer': deer(c, cx, cy, s * 1.15); return;
    case 'elk': {
      deer(c, cx, cy + s * .06, s * 1.25);
      // Wide antlers swept back over the shoulders.
      line(.035, [[.3, .24], [.2, .52], [.02, .62]]); line(.035, [[.24, .42], [.36, .56]]); line(.035, [[.14, .55], [.2, .7]]);
      return;
    }
    case 'rockfall': {
      shape([[-.62, -.32], [-.62, -.02], [-.42, .14], [-.34, .42], [-.12, .5], [-.06, .24], [.02, .02], [.1, -.2], [.3, -.32]]);
      for (const [x, y, r] of [[.14, .34, .1], [.3, .06, .085], [.44, -.2, .11]] as const) dot(x, y, r);
      return;
    }
    case 'merge-left': case 'merge-right': {
      const k = symbol === 'merge-left' ? -1 : 1;
      line(.13, [[0, -.56], [0, .3]]); shape([[-.19, .28], [.19, .28], [0, .6]]);
      line(.11, [[k * .34, -.5], [k * .34, -.28], [0, .06]]);
      return;
    }
    case 'lane-ends-right': {
      line(.05, [[-.36, -.52], [-.36, .52]]); line(.05, [[.36, -.52], [.36, -.2], [.06, .16], [.06, .52]]);
      for (const y of [-.46, -.2]) line(.045, [[0, y], [0, y + .14]]);
      return;
    }
    case 'grade': {
      shape([[-.56, .14], [-.56, -.34], [.56, -.34]]);
      // A truck nose down on the slope.
      c.save(); c.translate(cx, cy); c.rotate(Math.atan2(.48, 1.12)); c.fillStyle = ink;
      c.fillRect(-s * .4, -s * .42, s * .42, s * .26); c.fillRect(s * .05, -s * .34, s * .2, s * .18);
      for (const x of [-.3, -.08, .16]) { c.beginPath(); c.arc(x * s, -s * .12, s * .065, 0, Math.PI * 2); c.fill(); }
      c.restore();
      return;
    }
    case 'slippery': {
      c.fillStyle = ink; roundRect(c, cx - s * .2, cy - s * .46, s * .4, s * .34, s * .08); c.fill(); c.fillStyle = SIGN_COLOURS.yellow; c.fillRect(cx - s * .13, cy - s * .4, s * .26, s * .1);
      for (const x of [-.13, .13]) roadArrowTrail(c, cx + x * s, cy - s * .06, s);
      return;
    }
    case 'trucks-entering': {
      c.fillStyle = ink; c.fillRect(cx - s * .5, cy - s * .26, s * .58, s * .36); roundRect(c, cx + s * .12, cy - s * .14, s * .3, s * .24, s * .04); c.fill();
      for (const x of [-.36, -.16, .3]) dot(x, -.16, .09);
      return;
    }
  }
}
/** One wavy skid mark behind a car. */
function roadArrowTrail(c: Ctx, x: number, y: number, s: number) {
  c.strokeStyle = SIGN_COLOURS.black; c.lineWidth = s * .055; c.lineCap = 'round'; c.beginPath(); c.moveTo(x, y);
  c.bezierCurveTo(x + s * .22, y + s * .16, x - s * .24, y + s * .3, x, y + s * .5); c.stroke();
}
/** The lane diamond of a reserved lane. */
function laneDiamond(c: Ctx, cx: number, cy: number, s: number, ink: string) {
  c.strokeStyle = ink; c.lineWidth = s * .16; c.lineJoin = 'miter'; c.beginPath(); c.moveTo(cx, cy - s * .5); c.lineTo(cx + s * .32, cy); c.lineTo(cx, cy + s * .5); c.lineTo(cx - s * .32, cy); c.closePath(); c.stroke();
}
const PANEL_FILL = { green: SIGN_COLOURS.green, blue: SIGN_COLOURS.blue, brown: SIGN_COLOURS.brown, white: SIGN_COLOURS.white, yellow: SIGN_COLOURS.yellow } as const;

/**
 * Draws one face into the box (x, y, w, h) of a canvas; `ppm` is canvas pixels per metre of the
 * real panel. The box has the panel's own aspect.
 */
export function drawSignArt(c: Ctx, art: SignArt, x: number, y: number, w: number, h: number, ppm: number): void {
  c.clearRect(x, y, w, h);
  switch (art.kind) {
    case 'exit-advance': case 'exit-direction': {
      const strip = art.kind === 'exit-direction' && art.band ? .5 * ppm : 0;
      if (strip) {
        c.fillStyle = SIGN_COLOURS.yellow; roundRect(c, x, y + h - strip, w, strip, .06 * ppm); c.fill();
        c.fillStyle = SIGN_COLOURS.black; fitText(c, (art as { band: string }).band, x + w / 2, y + h - strip * .46, .34 * ppm, w * .9, 'center', '700');
      }
      const box = guidePanel(c, x, y, w, h - strip, ppm), row = .55 * ppm;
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
      if(mapLook?.sheet&&mapLook.sheet.speedShape!=='rectangle'){
        const r=Math.min(w,h)*.44
        c.beginPath(); c.arc(x+w/2,y+h/2,r,0,2*Math.PI)
        c.fillStyle='#fff'; c.fill(); c.lineWidth=.14*r; c.strokeStyle=mapLook.sheet.rim??'#b33629'; c.stroke()
        c.fillStyle='#141819'; fitText(c,String(art.kmh),x+w/2,y+h/2,r,r*1.55,'center','700')
        return
      }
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
    case 'panel': {
      const ink = art.colour === 'white' || art.colour === 'yellow' ? SIGN_COLOURS.black : SIGN_COLOURS.white;
      // The panel's own unit: large and small panels are drawn like the plain one, only scaled.
      const m = ppm * (art.size === 'large' ? 1.3 : art.size === 'small' ? .45 : 1), box = guidePanel(c, x, y, w, h, m, PANEL_FILL[art.colour], ink), row = .55 * m;
      const beside = art.arrow && art.arrow !== 'down' ? .9 * m : 0, left = box.x + (art.arrow === 'left' ? beside : 0), width = box.w - beside, cx = left + width / 2;
      const rows = art.lines.length + (art.shields?.length ? 1 : 0), total = rows * row + (art.tiny?.length ?? 0) * .34 * m + (art.lamp ? .6 * m : 0) + (art.arrow === 'down' ? .6 * m : 0);
      let cy = y + h / 2 - total / 2 + row / 2;
      if (art.shields?.length) {
        const s = .5 * m, all = art.shields.length * s * 2.2;
        art.shields.forEach((shield, i) => drawShield(c, shield, cx - all / 2 + s * (1.1 + 2.2 * i) - s * .5, cy, s));
        cy += row;
      }
      c.fillStyle = ink;
      for (const text of art.lines) { fitText(c, text, cx, cy, .36 * m, width * .94); cy += row; }
      cy -= row / 2;
      for (const text of art.tiny ?? []) { fitText(c, text, cx, cy + .16 * m, .22 * m, width * .94); cy += .34 * m; }
      if (art.lamp) {
        const lw = Math.min(width * .8, 1.9 * m); c.fillStyle = SIGN_COLOURS.screen; roundRect(c, cx - lw / 2, cy + .04 * m, lw, .5 * m, .05 * m); c.fill();
        c.fillStyle = SIGN_COLOURS.amber; fitText(c, art.lamp, cx, cy + .3 * m, .34 * m, lw * .9, 'center', '700'); cy += .6 * m;
      }
      if (art.arrow === 'down') for (const d of [-.24, .24]) exitArrow(c, cx + d * width, cy + .27 * m, .5 * m, 'down', ink);
      else if (art.arrow) exitArrow(c, art.arrow === 'left' ? box.x + beside / 2 : box.x + box.w - beside / 2, y + h / 2, .72 * m, art.arrow, ink);
      return;
    }
    case 'variable-speed': {
      c.fillStyle = SIGN_COLOURS.screen; roundRect(c, x, y, w, h, .08 * ppm); c.fill();
      c.strokeStyle = SIGN_COLOURS.white; c.lineWidth = .03 * ppm; roundRect(c, x + .06 * ppm, y + .06 * ppm, w - .12 * ppm, h - .12 * ppm, .06 * ppm); c.stroke();
      c.fillStyle = SIGN_COLOURS.white; fitText(c, String(art.kmh), x + w / 2, y + h * .46, .8 * ppm, w * .82, 'center', '700'); fitText(c, 'km/h', x + w / 2, y + h * .82, .24 * ppm, w * .7);
      return;
    }
    case 'vms': {
      c.fillStyle = SIGN_COLOURS.screen; roundRect(c, x, y, w, h, .1 * ppm); c.fill();
      c.strokeStyle = SIGN_COLOURS.yellow; c.lineWidth = .06 * ppm; roundRect(c, x + .05 * ppm, y + .05 * ppm, w - .1 * ppm, h - .1 * ppm, .08 * ppm); c.stroke();
      c.fillStyle = SIGN_COLOURS.amber;
      art.lines.forEach((text, i) => fitText(c, text, x + w / 2, y + h * (i + .75) / (art.lines.length + .5), .58 * ppm, w * .9, 'center', '700'));
      return;
    }
    case 'plate': {
      c.fillStyle = SIGN_COLOURS.yellow; roundRect(c, x, y, w, h, .04 * ppm); c.fill();
      c.strokeStyle = SIGN_COLOURS.black; c.lineWidth = .02 * ppm; roundRect(c, x + .025 * ppm, y + .025 * ppm, w - .05 * ppm, h - .05 * ppm, .03 * ppm); c.stroke();
      c.fillStyle = SIGN_COLOURS.black; art.lines.forEach((text, i) => fitText(c, text, x + w / 2, y + h * (i + .52) / art.lines.length, .2 * ppm, w * .86, 'center', '700'));
      return;
    }
    case 'km-post': {
      c.fillStyle = SIGN_COLOURS.green; roundRect(c, x, y, w, h, .03 * ppm); c.fill();
      c.fillStyle = SIGN_COLOURS.white; fitText(c, String(art.km), x + w / 2, y + h * .4, .27 * ppm, w * .84, 'center', '700'); fitText(c, 'km', x + w / 2, y + h * .78, .14 * ppm, w * .7);
      return;
    }
    case 'hov': {
      c.fillStyle = SIGN_COLOURS.white; roundRect(c, x, y, w, h, .05 * ppm); c.fill();
      c.strokeStyle = SIGN_COLOURS.black; c.lineWidth = .025 * ppm; roundRect(c, x + .03 * ppm, y + .03 * ppm, w - .06 * ppm, h - .06 * ppm, .04 * ppm); c.stroke();
      c.fillStyle = SIGN_COLOURS.black; c.fillRect(x + .06 * ppm, y + .06 * ppm, w - .12 * ppm, .62 * ppm); laneDiamond(c, x + w / 2, y + .37 * ppm, .46 * ppm, SIGN_COLOURS.white);
      c.fillStyle = SIGN_COLOURS.black; fitText(c, 'HOV', x + w / 2, y + .79 * ppm, .18 * ppm, w * .8, 'center', '700');
      art.lines.forEach((text, i) => fitText(c, text, x + w / 2, y + (.98 + i * .2) * ppm, .13 * ppm, w * .86, 'center', '700'));
      return;
    }
    case 'hov-exit': {
      const box = guidePanel(c, x, y, w, h, ppm), band = .55 * ppm, row = .5 * ppm;
      c.fillStyle = SIGN_COLOURS.white; roundRect(c, box.x, box.y, box.w, band, .05 * ppm); c.fill();
      laneDiamond(c, box.x + .3 * ppm, box.y + band / 2, .4 * ppm, SIGN_COLOURS.black);
      c.fillStyle = SIGN_COLOURS.black; fitText(c, `HOV EXIT ${art.exit}`, box.x + .55 * ppm + (box.w - .6 * ppm) / 2, box.y + band / 2, .3 * ppm, box.w - .75 * ppm, 'center', '700');
      const side = art.arrow ? .7 * ppm : 0; let cy = box.y + band + row * .58;
      c.fillStyle = SIGN_COLOURS.white;
      for (const text of [...art.lines, ...(art.distance ? [art.distance] : [])]) { fitText(c, text, box.x + side + (box.w - side) / 2, cy, .34 * ppm, (box.w - side) * .92); cy += row; }
      if (art.arrow) { c.save(); c.translate(box.x + side * .55, box.y + band + (box.h - band) / 2); c.rotate(-Math.PI / 4); c.translate(-(box.x + side * .55), -(box.y + band + (box.h - band) / 2)); exitArrow(c, box.x + side * .55, box.y + band + (box.h - band) / 2, .6 * ppm, 'ahead'); c.restore(); }
      return;
    }
    case 'warning': {
      const cx = x + w / 2, cy = y + h / 2, r = Math.min(w, h) / 2;
      const diamond = (k: number) => { c.beginPath(); c.moveTo(cx, cy - r * k); c.lineTo(cx + r * k, cy); c.lineTo(cx, cy + r * k); c.lineTo(cx - r * k, cy); c.closePath(); };
      c.fillStyle = mapLook?.sheet?.warning??SIGN_COLOURS.yellow; diamond(.99); c.fill();
      c.strokeStyle = SIGN_COLOURS.black; c.lineWidth = r * .045; diamond(.9); c.stroke();
      warningSymbol(c, art.symbol, cx, cy, r * .82);
      return;
    }
  }
}
