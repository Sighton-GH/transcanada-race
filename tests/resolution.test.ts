import { afterEach, describe, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import type { PostProcess } from '@babylonjs/core/PostProcesses/postProcess';
import { defaultSettings, validateSettings, type QualityName, type Settings } from '../src/app/settings';
import { PostEffects } from '../src/render/post';
import { AdaptiveQuality, MAX_PIXEL_RATIO, MOBILE_PIXEL_RATIO, QUALITY } from '../src/render/quality';
import { GameRenderer } from '../src/render/renderer';
import { resolutionChoices, resolutionScale, screenPixels } from '../src/render/resolution';

const named = (...args: Parameters<typeof resolutionChoices>) => resolutionChoices(...args).map(({ size, native }) => `${size.width}x${size.height}${native ? '*' : ''}`);

describe('G15/G16 the resolutions a screen offers', () => {
  it('has 1080p on a 2K screen, in the screen\'s own shape', () => {
    expect(named({ width: 2560, height: 1440 })).toEqual(['2560x1440*', '1920x1080', '1600x900', '1280x720', '960x540']);
    expect(named({ width: 3840, height: 2160 })).toEqual(['3840x2160*', '3200x1800', '2560x1440', '1920x1080', '1600x900', '1280x720']);
    expect(named({ width: 1920, height: 1080 })).toEqual(['1920x1080*', '1600x900', '1280x720', '960x540']);
    expect(named({ width: 3440, height: 1440 }).slice(0, 3)).toEqual(['3440x1440*', '2580x1080', '2150x900']);
    expect(named({ width: 1366, height: 768 })).toEqual(['1366x768*', '1281x720', '960x540']);
  });
  it('counts along the shorter side of a phone held upright, and offers it no more than it can fill', () => {
    expect(named({ width: 1170, height: 2532 }, 0, true)).toEqual(['1080x2337', '900x1948', '720x1558', '540x1169']);
  });
  it('keeps a size that was set on another screen', () => {
    expect(named({ width: 1920, height: 1080 }, 1440)[0]).toBe('2560x1440');
    expect(named({ width: 2560, height: 1440 }, 1000)).toContain('1778x1000');
  });
  it('offers nothing where the page says nothing of its screen', () => { expect(resolutionChoices({ width: 0, height: 0 })).toEqual([]); });
});

describe('G15/G16 the screen\'s own pixels', () => {
  const at = (screenWidth: number, screenHeight: number, devicePixelRatio: number, outerWidth = 0, innerWidth = 0) => { const { width, height } = screenPixels({ screenWidth, screenHeight, devicePixelRatio, outerWidth, innerWidth }); return [width, height]; };
  it('counts them through the scaling of the system, whose screens read a pixel more or less', () => {
    expect(at(2560, 1440, 1)).toEqual([2560, 1440]); expect(at(2048, 1152, 1.25)).toEqual([2560, 1440]);
    expect(at(1707, 960, 1.5)).toEqual([2560, 1440]); expect(at(1093, 614, 1.25)).toEqual([1366, 768]); expect(at(1470, 956, 2)).toEqual([2940, 1912]);
  });
  it('is not misled by the browser\'s zoom', () => {
    // Chromium: the screen and the outside of the window stay, the inside counts more or fewer pixels.
    for (const zoom of [.5, .75, .8, .9, 1.1, 1.25, 1.5, 2]) {
      expect(at(2560, 1440, zoom, 2560, Math.round(2560 / zoom)), `${zoom}`).toEqual([2560, 1440]);
      expect(at(2048, 1152, 1.25 * zoom, 2064, Math.round(2048 / zoom)), `${zoom} at 125%`).toEqual([2560, 1440]);
    }
    // Firefox: all of them follow it.
    expect(at(1707, 960, 1.5, 1707, 1707)).toEqual([2560, 1440]);
  });
  it('takes a side panel for what it is', () => { expect(at(2560, 1440, 1, 2560, 2048)).toEqual([2560, 1440]); expect(at(2560, 1440, 1, 2560, 1707)).toEqual([2560, 1440]); });
});

const engines: NullEngine[] = [], quiet = { addEventListener: () => {}, removeEventListener: () => {} };
afterEach(() => { for (const engine of engines.splice(0)) engine.dispose(); vi.unstubAllGlobals(); });
/** What the renderer sizes the picture by, private parts included. */
interface Sizing { settings: Settings; lastScale: number; readonly drawnSize: { width: number; height: number }; chosenScale(): number | null; applyScale(scale: number): void; fitCanvas(): void; checkDisplay():void }
/** The parts of the renderer that size the picture, on a canvas and a screen of a given size. */
function drawing(quality: QualityName, { canvas = [2560, 1440], screen = [2560, 1440], ratio = 1, zoom = 1, mobile = false } = {}) {
  const engine = new NullEngine(); engines.push(engine); const page = { clientWidth: canvas[0]!, clientHeight: canvas[1]! }; let level = 1;
  Object.defineProperty(engine, 'version', { get: () => 2 }); Object.assign(engine.getCaps(), { textureHalfFloatRender: true, textureHalfFloatLinearFiltering: true });
  // As Babylon sizes a real canvas (AbstractEngine.resize and setSize).
  const size = { w: 0, h: 0 }, resize = () => { size.w = Math.floor(page.clientWidth / level); size.h = Math.floor(page.clientHeight / level); };
  Object.assign(engine, { getRenderWidth: () => size.w, getRenderHeight: () => size.h, setHardwareScalingLevel: (value: number) => { level = value; resize(); }, resize });
  vi.stubGlobal('screen', { width: screen[0], height: screen[1] }); vi.stubGlobal('devicePixelRatio', ratio * zoom);
  vi.stubGlobal('window', { ...quiet, devicePixelRatio: ratio * zoom, outerWidth: screen[0], innerWidth: Math.round(screen[0]! / zoom) });
  const scene = new Scene(engine), camera = new FreeCamera('driving', Vector3.Zero(), scene), post = new PostEffects(scene, () => [camera], true), sky = { setScale: vi.fn() };
  const renderer = Object.create(GameRenderer.prototype) as Sizing, profile = quality === 'Custom' || quality === 'Auto' ? QUALITY.Medium : QUALITY[quality];
  Object.assign(renderer, { engine, post, atmosphere: sky, canvas: page, maxPixelRatio: mobile ? MOBILE_PIXEL_RATIO : MAX_PIXEL_RATIO, settings: { ...defaultSettings(), quality }, adaptive: new AdaptiveQuality(), lastScale: 1 });
  post.setLevel(profile.post, profile.samples, 0);
  /** As setQuality does it. */
  const choose = (resolutionLines: number) => { renderer.settings = { ...renderer.settings, resolutionLines } as Settings; const scale = renderer.chosenScale() ?? profile.scale; renderer.lastScale = scale; renderer.applyScale(scale); return drawn(); };
  const drawn = () => { const { width, height } = renderer.drawnSize; return `${width}x${height}`; };
  const passes = () => (camera._postProcesses.filter(Boolean) as PostProcess[]).map(pass => (pass as unknown as { _options: number })._options);
  return { renderer, choose, drawn, passes, page, size, sky, post };
}

describe('G15/G16 a resolution set by hand', () => {
  it('draws 1080p on a 2K screen at every quality level, Extreme included, and fills the canvas from it', () => {
    for (const quality of ['Low', 'Medium', 'High', 'Ultra', 'Extreme', 'Auto', 'Custom'] as const) {
      const d = drawing(quality); expect(d.choose(1080), quality).toBe('1920x1080'); expect([d.size.w, d.size.h], quality).toEqual([2560, 1440]);
      expect(d.post.upscaling, quality).toBe(true); expect(Math.max(...d.passes().slice(0, -1)), quality).toBeCloseTo(.75, 5); expect(d.passes().at(-1)).toBe(1);
      expect(d.sky.setScale).toHaveBeenLastCalledWith(expect.closeTo(.75, 5));
    }
    // Minimum has no smoothed picture to upscale: the browser enlarges it.
    const d = drawing('Minimum'); expect(d.choose(1080)).toBe('1920x1080'); expect(d.post.upscaling).toBe(false); expect([d.size.w, d.size.h]).toEqual([1920, 1080]);
  });
  it('leaves the picture as it was on Automatic', () => {
    const was = { Minimum: '1792x1008', Low: '2176x1224', Medium: '2560x1440', High: '2560x1440', Ultra: '2560x1440', Extreme: '3200x1800' } as const;
    for (const quality of Object.keys(was) as (keyof typeof was)[]) { const d = drawing(quality); expect(d.choose(0), quality).toBe(was[quality]); d.choose(1080); expect(d.choose(0), quality).toBe(was[quality]); }
  });
  it('draws every offered size to the pixel, one for one at the screen\'s own', () => {
    for (const screen of [[2560, 1440], [1920, 1080], [3840, 2160], [3440, 1440], [1366, 768]]) for (const { lines, size, native } of resolutionChoices({ width: screen[0]!, height: screen[1]! })) {
      const d = drawing('High', { canvas: screen, screen }); d.choose(lines); const { width, height } = d.renderer.drawnSize;
      expect(height, `${lines}`).toBe(size.height); expect(Math.abs(width - size.width), `${lines}`).toBeLessThanOrEqual(1); expect(d.post.upscaling).toBe(!native);
    }
  });
  it('means the same picture with the system\'s scaling, the browser\'s zoom, or a window smaller than the screen', () => {
    expect(drawing('Extreme', { canvas: [2048, 1152], screen: [2048, 1152], ratio: 1.25 }).choose(1080)).toBe('1920x1080');
    expect(drawing('Extreme', { canvas: [2048, 1152], zoom: 1.25 }).choose(1080)).toBe('1920x1080');
    expect(drawing('High', { canvas: [2560, 1300] }).choose(1080)).toBe('1920x975');
    // More device pixels to a CSS pixel than the game draws by itself: the chosen size still holds.
    expect(drawing('High', { canvas: [844, 390], screen: [844, 390], ratio: 3, mobile: true }).choose(1080)).toBe('2337x1080');
  });
  it('follows the window as it changes, and leaves a resolution that was not set alone', () => {
    const d = drawing('High', { canvas: [2560, 1300] }); d.choose(1080); Object.assign(d.page, { clientHeight: 1440 }); d.renderer.fitCanvas(); expect(d.drawn()).toBe('1920x1080');
    vi.stubGlobal('devicePixelRatio', 1.25); vi.stubGlobal('window', { ...quiet, devicePixelRatio: 1.25, outerWidth: 2560, innerWidth: 2048 }); Object.assign(d.page, { clientWidth: 2048, clientHeight: 1152 }); d.renderer.fitCanvas(); expect(d.drawn()).toBe('1920x1080');
    const free = drawing('Extreme'); free.choose(0); const scale = vi.spyOn(free.renderer, 'applyScale'); free.renderer.fitCanvas(); expect(scale).not.toHaveBeenCalled(); expect(free.drawn()).toBe('3200x1800');
  });
  it('updates an automatic picture on a different device ratio without rebuilding on a stable screen',()=>{
    const d=drawing('Extreme');expect(d.choose(0)).toBe('3200x1800');
    const apply=vi.spyOn(d.renderer,'applyScale');
    vi.stubGlobal('devicePixelRatio',2);vi.stubGlobal('window',{...quiet,devicePixelRatio:2,outerWidth:2560,innerWidth:2560});
    // The window has the same CSS size, but twice as many physical pixels.
    d.renderer.fitCanvas();expect(d.drawn()).toBe('6400x3600');expect(apply).toHaveBeenCalledOnce();
    d.renderer.fitCanvas();expect(apply).toHaveBeenCalledOnce();
    vi.stubGlobal('devicePixelRatio',1);vi.stubGlobal('window',{...quiet,devicePixelRatio:1,outerWidth:2560,innerWidth:2560});
    d.renderer.checkDisplay();expect(d.drawn()).toBe('3200x1800');expect(apply).toHaveBeenCalledTimes(2);
    d.renderer.checkDisplay();expect(apply).toHaveBeenCalledTimes(2);
  });
  it('rounds up what a share of the screen comes a hair short of', () => {
    for (const [height, lines] of [[1080, 900], [1440, 900], [2160, 720], [1440, 1080]] as const) { const scale = resolutionScale({ width: height * 16 / 9, height, ratio: 1 }, lines, 2); expect(Math.floor(height * scale)).toBe(lines); expect(scale - lines / height).toBeLessThan(2e-6); }
  });
});

describe('G15/G16 the resolution in the settings', () => {
  it('is automatic for older settings and nonsense, and within bounds by hand', () => {
    const { resolutionLines: _, ...older } = defaultSettings(); expect(validateSettings(older).resolutionLines).toBe(0);
    for (const bad of [NaN, Infinity, -5, '1080', null]) expect(validateSettings({ ...older, resolutionLines: bad }).resolutionLines).toBe(0);
    expect(validateSettings({ ...older, resolutionLines: 1080 }).resolutionLines).toBe(1080); expect(validateSettings({ ...older, resolutionLines: 1 }).resolutionLines).toBe(360); expect(validateSettings({ ...older, resolutionLines: 1e6 }).resolutionLines).toBe(4320);
  });
});

describe('G16 Auto beside a resolution set by hand', () => {
  /** A computer that takes `mediumMs` for Medium at full size, on a 60 Hz screen. */
  const drive = (q: AdaptiveQuality, mediumMs: number, seconds: number, t = 0) => {
    const heavier = [3.9, 2.7, 1.7, 1, .8, .55, .33]; let lowest = 1;
    for (const end = t + seconds; t < end;) { const work = mediumMs * heavier[q.tier]! * q.scale ** 2, frame = Math.max(1000 / 60, work); t += frame / 1000; q.sample(frame, t, 60, work); lowest = Math.min(lowest, q.scale); }
    return { t, lowest };
  };
  it('gives up features and never the resolution, even on the last step', () => {
    const free = new AdaptiveQuality(); expect(drive(free, 60, 240).lowest).toBeLessThan(.8);
    const held = new AdaptiveQuality(); held.resolutionChosen(true); expect(drive(held, 60, 240).lowest).toBe(1); expect(held.tier).toBe(6);
  });
  it('gives back a resolution Auto had lowered, also one it remembers', () => {
    const q = new AdaptiveQuality(); drive(q, 40, 20); expect(q.scale).toBeLessThan(1); q.resolutionChosen(true); expect(q.scale).toBe(1);
    const again = new AdaptiveQuality(); again.resolutionChosen(true); again.resume({ tier: 4, scale: .67, tooHeavy: 2 }); expect(again.scale).toBe(1); expect(again.tier).toBe(4);
  });
  it('tries richer features again at a smaller size, which were too heavy at the larger one', () => {
    const q = new AdaptiveQuality(); q.resume({ tier: 2, scale: 1, tooHeavy: 1 }); let { t } = drive(q, 6, 60); expect(q.tier).toBe(2);
    q.resolutionChosen(true); ({ t } = drive(q, 6 * .36, 60, t)); expect(q.tier).toBeLessThan(2);
    q.resolutionChosen(false); drive(q, 60, 60, t); expect(q.scale).toBeLessThan(1);
  });
});
