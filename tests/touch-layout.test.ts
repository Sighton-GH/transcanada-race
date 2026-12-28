// Where the touch controls land on phones and tablets, worked out from touch.css itself (G12); not evidence of how a browser draws them.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Screen = { name: string; w: number; h: number; top?: number; right?: number; bottom?: number; left?: number };
const css = readFileSync(new URL('../src/ui/touch.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const matches = (query: string, { w, h }: Screen) => query.split(',').some(list => list.split(' and ').every(part => {
  const [, side, name, value] = /\((min|max)-([\w-]+):([\d.]+(?:\/\d+|px))\)/.exec(part)!;
  const have = name === 'width' ? w : name === 'height' ? h : w / h, want = value!.includes('/') ? 1 : parseFloat(value!);
  return side === 'min' ? have >= want : have <= want;
}));
/** The rules that apply on this screen, in order; the page is <html class="touch">. */
function rules(screen: Screen): [string, string][] {
  const out: [string, string][] = [];
  const read = (text: string) => { for (const [, selector, body] of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) out.push([selector!.trim(), body!]); };
  let rest = css;
  while (rest) {
    const at = rest.indexOf('@media'); if (at < 0) { read(rest); break; }
    read(rest.slice(0, at)); const open = rest.indexOf('{', at); let depth = 1, end = open + 1;
    for (; depth; end++) depth += rest[end] === '{' ? 1 : rest[end] === '}' ? -1 : 0;
    if (matches(rest.slice(at + 6, open), screen)) read(rest.slice(open + 1, end - 1));
    rest = rest.slice(end);
  }
  return out;
}
/** Left, right, top and bottom of a control in screen pixels. */
function layout(screen: Screen) {
  const all = rules(screen), vars: Record<string, string> = {};
  const styles = (selectors: string[]) => Object.assign({}, ...all.filter(([selector]) => selectors.includes(selector))
    .map(([, body]) => Object.fromEntries(body.split(';').filter(Boolean).map(line => { const i = line.indexOf(':'); return [line.slice(0, i).trim(), line.slice(i + 1)]; })))) as Record<string, string>;
  Object.assign(vars, styles(['html.touch']));
  const px = (value: string): number => {
    let text = value; while (text.includes('var(')) text = text.replace(/var\((--[\w-]+)\)/g, (_, name: string) => `(${vars[name]!})`);
    text = text.replace(/env\(safe-area-inset-(\w+)\)/g, (_, side: 'top') => String(screen[side] ?? 0)).replace(/([\d.]+)vw/g, (_, n: string) => String(+n * screen.w / 100))
      .replace(/px/g, '').replace(/calc/g, '').replace(/\b(min|max)\(/g, 'Math.$1(');
    if (!/^[\d\s.+\-*/(),Mathminx]*$/.test(text)) throw new Error('Cannot work out ' + value);
    return Number(new Function(`return ${text}`)());
  };
  const box = (selectors: string[], width?: number, height?: number) => {
    const style = styles(selectors), w = width ?? px(style.width!), h = height ?? px(style.height!);
    const left = style.left && style.left !== 'auto' ? px(style.left) : screen.w - px(style.right!) - w, top = style.top && style.top !== 'auto' ? px(style.top) : screen.h - px(style.bottom!) - h;
    return { left, right: left + w, top, bottom: top + h };
  };
  // The instruments stretch from side to side, or end at their greatest width in the middle; they are at most this tall.
  const dials = () => {
    const style = styles(['html.touch .hud .telemetry']), left = px(style.left!), right = screen.w - px(style.right!), most = style['max-width'] === 'none' ? Infinity : px(style['max-width']!);
    const bottom = screen.h - px(style.bottom!), spare = Math.max(0, right - left - most) / 2, tall = screen.w < 700 && screen.h > screen.w ? 86 : screen.w < 760 || screen.h < 600 ? 124 : 176;
    return { left: left + spare, right: right - spare, top: bottom - tall, bottom };
  };
  const pedalW = px('var(--pedal-w)'), pedalH = px('var(--pedal-h)'), auxH = px('var(--aux-h)'), gap = px('var(--gap)');
  const grid = styles(['.touch-pedals']); expect(grid['grid-template-columns']).toBe('repeat(2,var(--pedal-w))');
  const pedals = box(['.touch-pedals'], undefined, auxH + gap + pedalH), topW = px(styles(['.touch-top button']).width!);
  const cell = (column: number, row: number) => ({ left: pedals.left + column * (pedalW + gap), right: pedals.left + column * (pedalW + gap) + pedalW, top: row ? pedals.bottom - pedalH : pedals.top, bottom: row ? pedals.bottom : pedals.top + auxH });
  return { handbrake: cell(0, 0), nitro: cell(1, 0), brake: cell(0, 1), gas: cell(1, 1), steer: box(['.touch-steer']), buttons: box(['.touch-top'], 4 * topW + 3 * 8, topW), map: box(['html.touch .hud .map-card'], undefined, 150), dials: dials() };
}
const SCREENS: Screen[] = [
  { name: 'small phone upright', w: 360, h: 640 }, { name: 'phone upright', w: 390, h: 844 }, { name: 'phone upright with a notch', w: 390, h: 844, top: 59, bottom: 34 },
  { name: 'smallest phone on its side', w: 568, h: 320 }, { name: 'small phone on its side', w: 667, h: 375 }, { name: 'phone on its side', w: 844, h: 390 }, { name: 'phone on its side with a notch', w: 844, h: 390, left: 59, right: 59, bottom: 21 },
  { name: 'tablet', w: 1024, h: 768 }, { name: 'tablet upright', w: 768, h: 1024 },
];
describe('touch controls', () => {
  it.each(SCREENS)('are all on the screen, clear of each other and big enough for a thumb: $name', screen => {
    const at = layout(screen), parts = Object.entries(at);
    for (const [name, box] of parts) {
      expect(box.left, name).toBeGreaterThanOrEqual(screen.left ?? 0); expect(box.right, name).toBeLessThanOrEqual(screen.w - (screen.right ?? 0));
      expect(box.top, name).toBeGreaterThanOrEqual(screen.top ?? 0); expect(box.bottom, name).toBeLessThanOrEqual(screen.h - (screen.bottom ?? 0));
      expect(Math.min(box.right - box.left, box.bottom - box.top), name).toBeGreaterThanOrEqual(44);
    }
    for (const [i, [name, a]] of parts.entries()) for (const [other, b] of parts.slice(i + 1))
      expect(a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom, `${name} over ${other}`).toBe(false);
    // Two gauges beside each other, each with a name and a number such as "SPRINGS 100%".
    expect(at.dials.right - at.dials.left).toBeGreaterThanOrEqual(165);
    expect(at.gas.right).toBeGreaterThan(at.brake.right); expect(at.steer.right).toBeLessThan(at.brake.left);
  });
});

describe('the instruments on a phone', () => {
  it('leave out nothing a computer shows but the car\'s name, which is in the More sheet', () => {
    const hidden = [...css.matchAll(/([^{}]+)\{[^{}]*display:none[^{}]*\}/g)].flatMap(([, selector]) => selector!.split(',')).map(one => one.trim()).filter(one => one.startsWith('html.touch .hud'));
    for (const part of ['.telemetry-head', '.money-gauge', '.resources', '.speed-controls', '#hud-mode', '.watch-speed', '.speed-row']) expect(hidden.filter(one => one.includes(part)), part).toEqual([]);
    expect(hidden).toContain('html.touch .hud .vehicle-name');
  });
});
