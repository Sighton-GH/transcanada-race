// @vitest-environment happy-dom
// Race and Freeplay in the menus: New drive, the pause menu and the map to go on from (G12/G24); not evidence of how a browser draws them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCampaign } from '../src/race';
import { GameUI } from '../src/ui/interface';
import { HighwayMap } from '../src/ui/highway-map';
import { Minimap } from '../src/ui/minimap';
import { HIGHWAY_1_MAP } from '../src/ui/generated/highway-1-map';
import { fileFetch } from '../scripts/satellite-map.mjs';
import { adjustControl } from '../src/ui/gamepad-menu';
import { nearestPlace, raceFinish, racePlaces, RACE_SECTIONS } from '../src/race/legs';
import { JUMP_FINISH_ROOM_M } from '../src/race/jump';
import { VEHICLES, createVehicleState } from '../src/vehicles';

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
let ui: GameUI, actions: string[];
const vehicle = () => createVehicleState(VEHICLES[0]!);
beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>'; localStorage.clear(); actions = [];
  ui = new GameUI((action, value) => { actions.push(value === undefined ? action : `${action}:${value}`); });
});
afterEach(() => { ui.dispose(); vi.restoreAllMocks(); });

describe('New drive', () => {
  const button = (id: string, value: string) => $<HTMLButtonElement>(`[data-for="${id}"][data-choose="${value}"]`), value = (id: string) => $<HTMLSelectElement>('#' + id).value, row = (id: string) => $('#' + id).closest<HTMLElement>('.choice')!;
  it('asks for Race or Freeplay first, and only then for what that mode leaves open', () => {
    ui.startOptions(vehicle()); const watch = $('[data-action="begin-autopilot"]');
    expect(all('.start-grid [data-for]')[0]!.dataset.for).toBe('start-mode'); expect(all('[data-for="start-mode"] strong').map(name => name.textContent)).toEqual(['Race', 'Freeplay']);
    // A race: always rivals, always police, and the player drives.
    expect(button('start-mode', 'campaign').getAttribute('aria-pressed')).toBe('true'); expect(row('start-rivals').hidden).toBe(true); expect(watch.hidden).toBe(true); expect(value('start-difficulty')).toBe('balanced');
    expect(button('start-difficulty', 'off').hidden).toBe(true); expect(button('start-difficulty', 'off').disabled).toBe(true); button('start-difficulty', 'relentless').click();
    button('start-mode', 'free-drive').click(); expect(row('start-rivals').hidden).toBe(false); expect(watch.hidden).toBe(false); expect(value('start-difficulty')).toBe('off'); expect(value('start-rivals')).toBe('off');
    expect(button('start-difficulty', 'off').hidden).toBe(false); button('start-difficulty', 'relaxed').click(); button('start-rivals', 'on').click();
    // Each mode remembers its own police.
    button('start-mode', 'campaign').click(); expect(value('start-difficulty')).toBe('relentless'); button('start-mode', 'free-drive').click(); expect(value('start-difficulty')).toBe('relaxed');
  });
  it('comes back from the garage to the same mode and answers', () => {
    ui.startOptions(vehicle()); button('start-mode', 'free-drive').click(); button('start-rivals', 'on').click(); button('start-difficulty', 'relaxed').click();
    ui.garage(vehicle()); ui.closeModal(); expect(actions).toEqual(['new']); ui.startOptions(vehicle());
    expect([value('start-mode'), value('start-rivals'), value('start-difficulty')]).toEqual(['free-drive', 'on', 'relaxed']); expect(row('start-rivals').hidden).toBe(false); expect(button('start-difficulty', 'relaxed').getAttribute('aria-pressed')).toBe('true');
  });
});

describe('pause menu', () => {
  const can = { canResume: true, canRestore: true, canSave: true }, pressed = () => all('[data-for="pause-season"][aria-pressed="true"]').map(b => b.textContent);
  it('keeps rank out of the HUD and Pause when Freeplay has a full field', () => {
    const car = vehicle();
    for (const mode of ['campaign', 'free-drive'] as const) {
      const drive = createCampaign({ mode, carId: car.definitionId, seed: 4, rivals: true, vehicleIds: VEHICLES.map(v => v.id) });
      expect(drive.rivals).toHaveLength(15);
      ui.hudUpdate(car, drive, false, mode === 'campaign' ? 1000 : 2000);
      expect($('#hud-place').hidden).toBe(mode === 'free-drive');
      expect($('#hud-place-label').textContent).toBe(mode === 'campaign' ? 'POSITION' : 'FREEPLAY');
      ui.pause(undefined, { ...can, race: mode === 'campaign' });
      expect($('.results').textContent?.includes('Position')).toBe(mode === 'campaign');
    }
  });
  it('offers the season with the one that is drawn marked, and holds it at winter while Christmas is on', () => {
    ui.pause(undefined, { ...can, look: { scenery: 'season', season: 'autumn', time: 'cycle' } });
    expect(all('[data-for="pause-season"]').map(b => b.textContent)).toEqual(['Spring', 'Summer', 'Autumn', 'Winter']); expect(pressed()).toEqual(['Autumn']);
    $('[data-for="pause-season"][data-choose="spring"]').click(); expect(pressed()).toEqual(['Spring']);
    $('[data-for="pause-scenery"][data-choose="christmas"]').click(); expect(pressed()).toEqual(['Winter']); expect(all('[data-for="pause-season"]').every(b => (b as HTMLButtonElement).disabled)).toBe(true);
    $('[data-for="pause-scenery"][data-choose="season"]').click(); expect(pressed()).toEqual(['Spring']);
    // Paused again with Christmas on: held from the start, and the season under it comes back.
    ui.pause(undefined, { ...can, look: { scenery: 'christmas', season: 'summer', time: 'cycle' } }); expect(pressed()).toEqual(['Winter']); expect($<HTMLSelectElement>('#pause-season').disabled).toBe(true);
    $('[data-for="pause-scenery"][data-choose="season"]').click(); expect(pressed()).toEqual(['Summer']);
  });
  it('shows a race and a Freeplay what each of them can do', () => {
    const look = { scenery: 'season', season: 'summer', time: 'cycle' } as const, overlay = (selector: string) => document.querySelector('#overlay ' + selector);
    ui.pause(undefined, { ...can, race: true, look }); for (const gone of ['[data-action="map"]', '[data-action="resume-autopilot"]', '#pause-police']) expect(overlay(gone), gone).toBeNull();
    ui.pause(undefined, { ...can, race: false, map: true, police: 'relaxed', look }); for (const there of ['[data-action="map"]', '[data-action="resume-autopilot"]']) expect(overlay(there), there).not.toBeNull(); expect($<HTMLSelectElement>('#pause-police').value).toBe('relaxed');
  });
});

describe('the map to go on from', () => {
  // The road of the fixture runs due east, a degree for every 100 km or so.
  const finish = raceFinish(RACE_SECTIONS), points = Array.from({ length: 400 }, (_, i) => { const chainage = i / 399 * finish.chainageM; return { lon: -123 + chainage / 100_000, lat: 50, chainage }; });
  const open = (rivals = false) => { ui.setRace({ sections: RACE_SECTIONS }); (ui as unknown as { route: unknown }).route = { points, sample: () => ({ lon: -120 }) }; ui.showMap({ progressM: 98_070, heading: 0 }, rivals); };
  it('starts where the car is, and goes to a town or along the slider without a canvas', () => {
    open(); const go = $<HTMLButtonElement>('#map-go'), slider = $<HTMLInputElement>('#map-place'); expect(go.dataset.value).toBe('98070'); expect(slider.value).toBe('98');
    const kamloops = racePlaces().find(place => place.name === 'Kamloops')!; all('[data-town]').find(b => b.textContent === 'Kamloops')!.click();
    expect(go.dataset.value).toBe(String(Math.round(kamloops.startM))); expect($('#map-choice-place').textContent).toBe('Kamloops'); expect(all('[data-town][aria-pressed="true"]').map(b => b.textContent)).toEqual(['Kamloops']);
    // A controller's stick moves the slider as the arrow keys do (happy-dom steps no range fields itself).
    slider.stepUp = () => { slider.value = String(Number(slider.value) + 1); };
    expect(adjustControl(slider, 1)).toBe(true); expect(go.dataset.value).toBe(String((Math.round(kamloops.startM / 1000) + 1) * 1000)); expect(slider.getAttribute('aria-valuetext')).toContain('Kamloops');
    slider.value = slider.max; slider.dispatchEvent(new Event('input', { bubbles: true })); expect(Number(go.dataset.value)).toBeLessThanOrEqual(finish.chainageM - JUMP_FINISH_ROOM_M); expect($('#map-choice-place').textContent).toBe(`2 km before ${finish.name}`.replace('2 km', `${Math.round((finish.chainageM - Number(go.dataset.value)) / 1000)} km`));
    go.click(); expect(actions).toEqual([`jump:${go.dataset.value}`]);
  });
  it('says that rivals line up there', () => { open(true); expect($('#map-choice-km').textContent).toContain('new start'); open(false); expect($('#map-choice-km').textContent).not.toContain('new start'); });
  it('knows the nearest named place from either side', () => { expect(nearestPlace(0).name).toBe('Horseshoe Bay'); expect(nearestPlace(1e9).name).toBe(finish.name); });

  /** A canvas of 800 by 400 that only remembers its pen. */
  const canvas = () => {
    const element = document.createElement('canvas'), pen = new Proxy({ measureText: (text: string) => ({ width: text.length * 7 }) } as Record<string, unknown>, { get: (own, key) => key in own ? own[key as string] : () => undefined });
    element.getContext = (() => pen) as never; element.getBoundingClientRect = () => ({ left: 0, top: 0, right: 800, bottom: 400, width: 800, height: 400, x: 0, y: 0, toJSON: () => undefined }); return element;
  };
  const path = () => ({ moveTo() {}, lineTo() {}, closePath() {} }) as unknown as Path2D;
  const send = (element: HTMLElement, type: string, x: number, y: number, id = 1, pointerType = 'mouse') => element.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: id, pointerType, button: 0, bubbles: true }));
  const make = () => { const element = canvas(), picked: number[] = [], map = new HighwayMap(element, { points, finishM: finish.chainageM, lastM: finish.chainageM - JUMP_FINISH_ROOM_M, carM: 98_070, carHeading: 0, places: [{ name: 'Hope', atM: 171_000 }], data: null, picked: m => picked.push(m), path }); return { element, picked, map }; };
  it('releases the actual open map, its observer, controls and deferred data on UI disposal', async () => {
    const observed = new Map<Element, { disconnect: ReturnType<typeof vi.fn>; callback: ResizeObserverCallback }>(), pendingFrames: FrameRequestCallback[] = [];
    class Observer {
      constructor(private readonly callback: ResizeObserverCallback) {}
      private readonly disconnecting = vi.fn();
      observe(target: Element) { observed.set(target, { disconnect: this.disconnecting, callback: this.callback }); }
      disconnect() { this.disconnecting(); }
    }
    vi.stubGlobal('ResizeObserver', Observer); vi.stubGlobal('Path2D', class {});
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, right: 800, bottom: 400, width: 800, height: 400, x: 0, y: 0, toJSON: () => undefined });
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(callback => { pendingFrames.push(callback); return pendingFrames.length; });
    const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame');
    let release: () => void = () => undefined; const mapLoad = new Promise<void>(resolve => { release = resolve; });
    const minimap: { mapData: unknown } = { mapData: null }; Reflect.set(ui, 'minimap', minimap); Reflect.set(ui, 'mapLoad', mapLoad);
    try {
      open(); const element = $<HTMLCanvasElement>('#highway-map'), slider = $<HTMLInputElement>('#map-place'), map = Reflect.get(ui, 'highwayMap') as HighwayMap;
      expect(map).toBeInstanceOf(HighwayMap); const observer = observed.get(element)!; expect(observer).toBeDefined();
      const pick = vi.spyOn(map, 'pick'), press = vi.spyOn(map, 'press'), setData = vi.spyOn(map, 'setData').mockImplementation(() => undefined);
      const focus = vi.spyOn(slider, 'focus');
      ui.dispose(); expect(observer.disconnect).toHaveBeenCalledOnce(); expect(cancel).toHaveBeenCalled(); expect(Reflect.get(ui, 'highwayMap')).toBeNull();
      send(element, 'pointerdown', 400, 200); send(element, 'pointerup', 400, 200); slider.dispatchEvent(new Event('input', { bubbles: true }));
      element.width = 321; observer.callback([], {} as ResizeObserver); expect(element.width).toBe(321);
      minimap.mapData = {}; release(); await mapLoad; await Promise.resolve(); for (const frame of pendingFrames) frame(10);
      expect(press).not.toHaveBeenCalled(); expect(pick).not.toHaveBeenCalled(); expect(setData).not.toHaveBeenCalled(); expect(focus).not.toHaveBeenCalled();
    } finally { release(); vi.unstubAllGlobals(); }
  });
  function withVectorMap(){
    vi.stubGlobal('Path2D',class{});vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({} as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype,'getBoundingClientRect').mockReturnValue({left:0,top:0,right:800,bottom:400,width:800,height:400,x:0,y:0,toJSON:()=>undefined});
    vi.spyOn(globalThis,'requestAnimationFrame').mockReturnValue(1);
    const minimap=new Minimap(document.createElement('canvas'));minimap.setRoute(points,finish.chainageM);Reflect.set(ui,'minimap',minimap);
    const load=()=>(Reflect.get(ui,'loadMap') as ()=>void).call(ui),pending=()=>Reflect.get(ui,'mapLoad') as Promise<void>|null;
    return {minimap,load,pending};
  }
  it('retries a failed packaged vector map with backoff and updates only the open map without resetting its zoom',async()=>{
    const {minimap,load,pending}=withVectorMap();vi.useFakeTimers();let requests=0;
    const fetcher=vi.fn(async()=>{requests++;return requests<3?new Response(null,{status:503}):fileFetch(HIGHWAY_1_MAP.url);});vi.stubGlobal('fetch',fetcher);
    try{
      load();await pending();expect(minimap.mapData).toBeNull();expect(fetcher).toHaveBeenCalledOnce();
      open();const old=Reflect.get(ui,'highwayMap') as HighwayMap,oldSet=vi.spyOn(old,'setData');ui.closeModal();open();
      const current=Reflect.get(ui,'highwayMap') as HighwayMap,currentSet=vi.spyOn(current,'setData');current.zoom(4);const radius=current.radiusM,selected=current.placeM;
      const view=Reflect.get(current,'view') as {x:number;y:number},detail=Reflect.get(current,'map') as Minimap,centre=detail.mapGeo(view.x,view.y);
      await vi.advanceTimersByTimeAsync(4999);expect(fetcher).toHaveBeenCalledTimes(1);await vi.advanceTimersByTimeAsync(1);await pending();expect(fetcher).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(9999);expect(fetcher).toHaveBeenCalledTimes(2);await vi.advanceTimersByTimeAsync(1);await pending();expect(fetcher).toHaveBeenCalledTimes(3);
      expect(minimap.mapData!.roadCount).toBe(HIGHWAY_1_MAP.counts.roads);expect(currentSet).toHaveBeenCalledOnce();expect(oldSet).not.toHaveBeenCalled();
      expect(current.radiusM).toBeCloseTo(radius,6);expect(current.placeM).toBe(selected);detail.mapGeo(view.x,view.y).forEach((value,i)=>expect(value).toBeCloseTo(centre[i]!,8));
      await vi.advanceTimersByTimeAsync(120_000);expect(fetcher).toHaveBeenCalledTimes(3);
    }finally{ui.dispose();vi.useRealTimers();vi.unstubAllGlobals();}
  });
  it('cancels a stalled vector map fetch on UI disposal without retrying or installing a late result',async()=>{
    const {minimap,load,pending}=withVectorMap();vi.useFakeTimers();let resolve:(response:Response)=>void=()=>undefined;
    const fetcher=vi.fn((_url:RequestInfo|URL,_init?:RequestInit)=>new Promise<Response>(done=>{resolve=done;}));vi.stubGlobal('fetch',fetcher);
    try{
      load();const request=pending()!;let settled=false;void request.then(()=>{settled=true;});expect(fetcher).toHaveBeenCalledOnce();ui.dispose();
      await vi.advanceTimersByTimeAsync(0);expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);expect(settled).toBe(true);
      resolve(await fileFetch(HIGHWAY_1_MAP.url));await vi.advanceTimersByTimeAsync(120_000);expect(fetcher).toHaveBeenCalledOnce();expect(minimap.mapData).toBeNull();
    }finally{resolve(new Response(null,{status:503}));ui.dispose();vi.useRealTimers();vi.unstubAllGlobals();}
  });
  it('gives up on a silent vector map fetch and retries successfully without a page reload',async()=>{
    const {minimap,load,pending}=withVectorMap();vi.useFakeTimers();let release:(response:Response)=>void=()=>undefined,requests=0;
    const fetcher=vi.fn((_url:RequestInfo|URL,_init?:RequestInit)=>++requests===1?new Promise<Response>(resolve=>{release=resolve;}):fileFetch(HIGHWAY_1_MAP.url));vi.stubGlobal('fetch',fetcher);
    try{
      load();const first=pending()!;await vi.advanceTimersByTimeAsync(20_001);await first;expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);expect(minimap.mapData).toBeNull();
      await vi.advanceTimersByTimeAsync(5000);await pending();expect(requests).toBe(2);expect(minimap.mapData!.roadCount).toBe(HIGHWAY_1_MAP.counts.roads);
      release(await fileFetch(HIGHWAY_1_MAP.url));await vi.advanceTimersByTimeAsync(0);expect(requests).toBe(2);
    }finally{release(new Response(null,{status:503}));ui.dispose();vi.useRealTimers();vi.unstubAllGlobals();}
  });
  it('caps repeated vector retries, then stops them when the UI is disposed',async()=>{
    const {load,pending}=withVectorMap();vi.useFakeTimers();const fetcher=vi.fn(async()=>new Response(null,{status:503}));vi.stubGlobal('fetch',fetcher);
    try{
      load();await pending();let attempts=1;
      for(const delay of [5000,10000,20000,40000,60000,60000]){
        await vi.advanceTimersByTimeAsync(delay-1);expect(fetcher).toHaveBeenCalledTimes(attempts);
        await vi.advanceTimersByTimeAsync(1);await pending();expect(fetcher).toHaveBeenCalledTimes(++attempts);
      }
      ui.dispose();await vi.advanceTimersByTimeAsync(180_000);expect(fetcher).toHaveBeenCalledTimes(attempts);
    }finally{ui.dispose();vi.useRealTimers();vi.unstubAllGlobals();}
  });
  it('draws the picked town above the pin, clear of its 26-unit head', () => {
    const { element, map } = make(), pen = element.getContext('2d')!;
    const text = vi.fn(), translate = vi.fn();
    pen.fillText = text; pen.translate = translate;
    map.pick(171_000); map.draw();
    const town = text.mock.calls.find(([name]) => name === 'HOPE')!;
    expect(town[2]).toBeLessThan(translate.mock.calls.at(-1)![1] - 26 * 1.5);
    map.dispose();
  });
  it('picks the point of the road nearest to a press, however far from the line, and never past the last place', () => {
    const { element, picked, map } = make(); map.draw();
    send(element, 'pointerdown', 400, 330); send(element, 'pointerup', 400, 330); expect(picked).toHaveLength(1); expect(picked[0]! / finish.chainageM).toBeCloseTo(.5, 2);
    send(element, 'pointerdown', 799, 200); send(element, 'pointerup', 799, 200); expect(picked[1]).toBe(finish.chainageM - JUMP_FINISH_ROOM_M); map.dispose();
  });
  it('drags without picking, and picks finer the closer it is', () => {
    const { element, picked, map } = make(), at = () => { send(element, 'pointerdown', 400, 200); send(element, 'pointerup', 400, 200); return picked.at(-1)!; }, middle = at();
    map.zoom(20, 400, 200); expect(at()).toBeCloseTo(middle, -3); const count = picked.length;
    send(element, 'pointerdown', 400, 200); send(element, 'pointermove', 300, 200); send(element, 'pointerup', 300, 200); expect(picked).toHaveLength(count);
    // A hundred pixels to the left at twenty times closer: a small step along the road.
    const moved = at() - middle; expect(moved).toBeGreaterThan(1000); expect(moved).toBeLessThan(12_000);
    map.wholeRoad(); expect(at()).toBeCloseTo(middle, -3); map.dispose();
  });
  it('zooms with two fingers and does not take that for a press', () => {
    const { element, picked, map } = make(), press = (x: number) => { send(element, 'pointerdown', x, 200); send(element, 'pointerup', x, 200); return picked.at(-1)!; }, wide = press(500) - press(300); picked.length = 0;
    send(element, 'pointerdown', 350, 200, 1, 'touch'); send(element, 'pointerdown', 450, 200, 2, 'touch'); send(element, 'pointermove', 200, 200, 1, 'touch'); send(element, 'pointermove', 600, 200, 2, 'touch'); send(element, 'pointerup', 200, 200, 1, 'touch'); send(element, 'pointerup', 600, 200, 2, 'touch');
    expect(picked).toEqual([]); expect(press(500) - press(300)).toBeLessThan(wide / 3); map.dispose();
  });
  it('goes close enough to pick a place to the metre, and the steps add up on the way', () => {
    const { element, picked, map } = make(), frames: FrameRequestCallback[] = [], raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(f => frames.push(f)); let now = performance.now();
    const settle = () => { for (let n = 0; n < 400 && frames.length; n++) { now += 16; frames.shift()!(now); } expect(frames).toHaveLength(0); };
    map.pick(500_000); settle(); const wide = map.radiusM; map.step(1); map.step(1); settle(); expect(map.radiusM / wide).toBeCloseTo(.25, 3); map.step(-1); settle(); expect(map.radiusM / wide).toBeCloseTo(.5, 3);
    map.closeUp(); settle(); expect(map.radiusM).toBeCloseTo(1200, 0); send(element, 'pointerdown', 400, 200); send(element, 'pointerup', 400, 200); expect(Math.abs(picked.at(-1)! - 500_000)).toBeLessThan(5);
    for (let n = 0; n < 12; n++) map.step(1); settle(); expect(map.radiusM).toBeCloseTo(160, 3);
    // A pixel to the side is less than a metre of road.
    const before = picked.at(-1)!; send(element, 'pointerdown', 440, 200); send(element, 'pointerup', 440, 200); expect(picked.at(-1)! - before).toBeGreaterThan(5); expect(picked.at(-1)! - before).toBeLessThan(60);
    element.dispatchEvent(new WheelEvent('wheel', { deltaY: 100_000, clientX: 400, clientY: 200 })); settle(); expect(map.radiusM).toBeLessThan(600); expect(map.radiusM).toBeGreaterThan(200); map.dispose(); raf.mockRestore();
  });
});
