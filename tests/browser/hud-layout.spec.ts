import { expect, test, type Page } from '@playwright/test';
import { attachStartupOnFailure, ready } from './drive-fixture';

// G24/D19: nothing on the driving screen lies over anything else, at the sizes and text sizes people play at, with
// every message up at once. Read from the page as the browser lays it out.
test.afterEach(async ({ page }, info) => { await attachStartupOnFailure(page, info); });
const PANELS = ['.place-card', '.race-position', '#pursuit-status', '#heat-status', '#slow-status', '#hold-status', '#service-status', '#toast', '#sound-caption', '#story', '.map-card', '.telemetry', '.hud-help',
  '.touch-steer', '.touch-pedals', '.touch-top'];

/** Fills the overlay as a chase with a story, a message, a sound caption and a hot engine does, then lists what overlaps or leaves the screen. */
const crowded = (page: Page, fraction = 0, longPlace = false) => page.evaluate(async ({panels, fraction, longPlace}) => {
  const show = (selector: string, text?: string) => { const el = document.querySelector<HTMLElement>(selector)!; el.hidden = false; if (text) (el.querySelector('p,span:last-child') ?? el).textContent = text; return el; };
  show('#story'); show('#sound-caption', 'Siren to the left'); show('#pursuit-status').textContent = 'WANTED ★★★ · 3 UNITS'; show('#heat-status').textContent = 'ENGINE HOT · 128°C';
  show('#slow-status').textContent = 'SLOWED BY FLAT TYRES AND DAMAGE · FREE REPAIR AT A FUEL STOP'; show('#hold-status').textContent = 'CORNER ASSIST · SLOWING FOR THE BEND';
  show('#toast').textContent = 'Refuelling truck called. Hold a steady speed: it pulls up beside you.';
  if (longPlace) { show('.place-card h2').textContent = 'Mount Revelstoke National Park'; show('#objective-copy').textContent = 'Continue toward the next checkpoint'; show('#story-text').textContent = 'The highway winds through the mountains. Watch for the next junction and keep an eye on the weather.'; show('#energy-label').textContent='CHARGE';show('#nitro-label').textContent='BOOST · GRIP LIMIT';show('#wear-label').textContent='SPRINGS';show('#wear-value').textContent='82%';document.querySelector('#nitro-gauge')!.classList.add('nitro-grip'); }
  await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
  const stacks=[...document.querySelectorAll<HTMLElement>('.hud-top,.hud-left,.hud-right')].filter(el=>['auto','scroll'].includes(getComputedStyle(el).overflowY));
  const overflow=Math.max(0,...stacks.map(el=>el.scrollHeight-el.clientHeight));for(const stack of stacks)stack.scrollTop=(stack.scrollHeight-stack.clientHeight)*fraction;
  const rects = panels.flatMap(selector => {
    const el = document.querySelector<HTMLElement>(selector); if (!el || !el.checkVisibility()) return [];
    const r=el.getBoundingClientRect();let l=r.left,t=r.top,right=r.right,b=r.bottom;
    // Visible bounds only: a panel below a scroll area's visible portion is reachable, not drawn on top of the dials.
    for(let p=el.parentElement;p&&p!==document.body;p=p.parentElement){
      const style=getComputedStyle(p),q=p.getBoundingClientRect();
      if(['auto','scroll','hidden','clip'].includes(style.overflowX)){l=Math.max(l,q.left+p.clientLeft);right=Math.min(right,q.left+p.clientLeft+p.clientWidth);}
      if(['auto','scroll','hidden','clip'].includes(style.overflowY)){t=Math.max(t,q.top+p.clientTop);b=Math.min(b,q.top+p.clientTop+p.clientHeight);}
    }
    return right-l>1&&b-t>1?[{selector,l,t,r:right,b}]:[];
  });
  const problems: string[] = [];
  for (const [i, a] of rects.entries()) {
    if (a.l < -1 || a.t < -1 || a.r > innerWidth + 1 || a.b > innerHeight + 1) problems.push(`${a.selector} leaves the screen (${Math.round(a.l)},${Math.round(a.t)} to ${Math.round(a.r)},${Math.round(a.b)})`);
    for (const b of rects.slice(i + 1)) if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 1) problems.push(`${a.selector} lies over ${b.selector}`);
  }
  const cut = [...document.querySelectorAll<HTMLElement>('.telemetry .resources span:not(i span), .place-card h2, .touch-pedals > div')].filter(el => el.checkVisibility() && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline').map(el => `“${el.textContent}” is cut off`);
  const gaugeIssues:string[]=[];
  const textRect=(element:Element)=>{const range=document.createRange();range.selectNodeContents(element);return range.getBoundingClientRect();};
  for(const label of document.querySelectorAll<HTMLElement>('.resources label')){
    if(!label.checkVisibility())continue;const name=label.querySelector(':scope > span'),value=label.querySelector(':scope > b');
    if(!name||!value)continue;const a=textRect(name),b=value.checkVisibility()?textRect(value):null,p=label.getBoundingClientRect();
    if(b&&Math.min(a.right,b.right)-Math.max(a.left,b.left)>.5&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.5)gaugeIssues.push(`${label.id} gauge text overlaps`);
    if(a.right>p.right+.5||a.left<p.left-.5||(b&&(b.right>p.right+.5||b.left<p.left-.5)))gaugeIssues.push(`${label.id} gauge text leaves its cell`);
  }
  return { shown: rects.map(r => r.selector), problems: [...problems, ...cut,...gaugeIssues],overflow,scrolled:Math.max(0,...stacks.map(el=>el.scrollTop)) };
}, {panels:PANELS,fraction,longPlace});

// One drive for the touch screen and one for the keyboard, each looked at in every size: starting a drive is what takes the time.
for (const { name, touch, sizes } of [
  { name: 'a phone held upright', touch: true, sizes: [[360, 640, 1], [360, 780, 1.4], [320, 700, 1.4], [844, 390, 1], [844, 390, 1.3], [568, 320, 1.3]] },
  { name: 'a window with a keyboard', touch: false, sizes: [[360, 780, 1], [500, 900, 1.4], [568, 320, 1.3], [844, 390, 1.3], [1440, 900, 1]] },
] as const) test.describe(name, () => {
  test.use({ viewport: { width: sizes[0][0], height: sizes[0][1] }, hasTouch: touch, isMobile: touch });
  test(`G24 keeps the driving screen's panels apart on ${name}`, async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium', 'The layout check uses Chromium.');
    await ready(page, 'Minimum');
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-action="new"]')!.click()); await page.evaluate(() => document.querySelector<HTMLElement>('[data-action="begin"]')!.click());
    await expect.poll(() => page.evaluate(() => { const t = window.__tcr.driveTelemetry(); return t.mode === 'driving' && !t.paused; }), { timeout: 60_000 }).toBe(true);
    for (const [width, height, text] of sizes) {
      await page.setViewportSize({ width, height }); await page.evaluate(scale => document.documentElement.style.setProperty('--text-scale', String(scale)), text);
      const size = `${width} by ${height} at ${text * 100}%`, longPlace=width<=900&&text>=1.3;
      const first=await crowded(page,0,longPlace),shown=new Set(first.shown),problems=[...first.problems];
      await info.attach(size, { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
      if(first.overflow>1){
        for(const fraction of [.5,1]){const later=await crowded(page,fraction,longPlace);later.shown.forEach(p=>shown.add(p));problems.push(...later.problems);if(fraction===1)expect.soft(later.scrolled,size).toBeGreaterThan(0);}
        await crowded(page,0,longPlace);
      }
      expect.soft([...shown], size).toEqual(expect.arrayContaining(['.place-card', '#toast', '#story', '#sound-caption', '.map-card', '.telemetry']));
      expect.soft([...new Set(problems)], size).toEqual([]);
    }
  });
});
