import { expect, test, type Page } from '@playwright/test';
import { attachStartupOnFailure, ready } from './drive-fixture';

// G24/D19: nothing on the driving screen lies over anything else, at the sizes and text sizes people play at, with
// every message up at once. Read from the page as the browser lays it out.
test.afterEach(async ({ page }, info) => { await attachStartupOnFailure(page, info); });
const PANELS = ['.place-card', '.race-position', '#pursuit-status', '#heat-status', '#slow-status', '#hold-status', '#service-status', '#toast', '#sound-caption', '#story', '.map-card', '.telemetry', '.hud-help',
  '.touch-steer', '.touch-pedals', '.touch-top'];

/** Fills the overlay as a chase with a story, a message, a sound caption and a hot engine does, then lists what overlaps or leaves the screen. */
const crowd = (page: Page) => page.evaluate(() => {
  const show = (selector: string, text?: string) => { const el = document.querySelector<HTMLElement>(selector)!; el.hidden = false; if (text) (el.querySelector('p,span:last-child') ?? el).textContent = text; return el; };
  show('#story'); show('#sound-caption', 'Siren to the left'); show('#pursuit-status').textContent = 'WANTED ★★★ · 3 UNITS'; show('#heat-status').textContent = 'ENGINE HOT · 128°C';
  show('#slow-status').textContent = 'SLOWED BY FLAT TYRES AND DAMAGE · FREE REPAIR AT A FUEL STOP'; show('#hold-status').textContent = 'CORNER ASSIST · SLOWING FOR THE BEND';
  show('#toast').textContent = 'Refuelling truck called. Hold a steady speed: it pulls up beside you.';
});

/** Reads the panels as laid out, and lists what overlaps or leaves the screen. */
const measure = (page: Page) => page.evaluate(panels => {
  const rects = panels.flatMap(selector => { const el = document.querySelector<HTMLElement>(selector); if (!el || !el.checkVisibility()) return []; const r = el.getBoundingClientRect(); return r.width && r.height ? [{ selector, l: r.left, t: r.top, r: r.right, b: r.bottom }] : []; });
  const problems: string[] = [];
  for (const [i, a] of rects.entries()) {
    if (a.l < -1 || a.t < -1 || a.r > innerWidth + 1 || a.b > innerHeight + 1) problems.push(`${a.selector} leaves the screen (${Math.round(a.l)},${Math.round(a.t)} to ${Math.round(a.r)},${Math.round(a.b)})`);
    for (const b of rects.slice(i + 1)) if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 1) problems.push(`${a.selector} lies over ${b.selector}`);
  }
  const cut = [...document.querySelectorAll<HTMLElement>('.telemetry .resources span:not(i span), .place-card h2, .touch-pedals > div')].filter(el => el.checkVisibility() && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline').map(el => `“${el.textContent}” is cut off`);
  return { shown: rects.map(r => r.selector), problems: [...problems, ...cut] };
}, PANELS);

// One drive for the touch screen and one for the keyboard, each looked at in every size: starting a drive is what takes the time.
for (const { name, touch, sizes } of [
  { name: 'a phone held upright', touch: true, sizes: [[360, 640, 1], [360, 780, 1.4], [320, 700, 1.4], [844, 390, 1]] },
  { name: 'a window with a keyboard', touch: false, sizes: [[360, 780, 1], [360, 780, 1.4], [500, 900, 1.4], [620, 780, 1.4], [1440, 900, 1]] },
] as const) test.describe(name, () => {
  test.use({ viewport: { width: sizes[0][0], height: sizes[0][1] }, hasTouch: touch, isMobile: touch });
  test(`G24 keeps the driving screen's panels apart on ${name}`, async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium', 'The layout check uses Chromium.');
    await ready(page, 'Minimum');
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-action="new"]')!.click()); await page.evaluate(() => document.querySelector<HTMLElement>('[data-action="begin"]')!.click());
    await expect.poll(() => page.evaluate(() => { const t = window.__tcr.driveTelemetry(); return t.mode === 'driving' && !t.paused; }), { timeout: 60_000 }).toBe(true);
    for (const [width, height, text] of sizes) {
      await page.setViewportSize({ width, height }); await page.evaluate(scale => { document.documentElement.style.setProperty('--text-scale', String(scale)); document.documentElement.classList.toggle('large-text', scale > 1.15); }, text);
      await crowd(page);
      // The column slides while a panel appears, so read it once the top row has stopped moving.
      await page.waitForFunction(() => new Promise<boolean>(resolve => { const el = document.querySelector<HTMLElement>('.hud-top')!; const before = el.getBoundingClientRect().height; setTimeout(() => resolve(Math.abs(el.getBoundingClientRect().height - before) < 0.5), 200); }), null, { timeout: 5_000 });
      const { shown, problems } = await measure(page), size = `${width} by ${height} at ${text * 100}%`;
      // A first drive must never be left without a hint of how to drive or pause, whatever gave way for space.
      if (!touch) {
        const hints = await page.evaluate(() => ['.driving-shortcuts', '#drive-keys', '.control-floor'].filter(selector => document.querySelector<HTMLElement>(selector)?.checkVisibility()));
        expect(hints.length, `no control hint at all at ${width} by ${height} at ${text * 100}%`).toBeGreaterThan(0);
      }
      await info.attach(size, { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
      // At large text the HUD sheds the story, and on a short screen the corner map as well, so that the place, the
      // messages and the instruments stay whole and apart (style.css, the large-text rules).
      const required = ['.place-card', '#toast', '.telemetry', ...(text > 1.15 ? [] : ['#story', '.map-card']), ...(text > 1.15 && height > 600 ? ['.map-card'] : []), ...(text > 1.15 ? [] : ['#sound-caption'])];
      expect.soft(shown, size).toEqual(expect.arrayContaining(required));
      expect.soft(problems, size).toEqual([]);
    }
  });
});
