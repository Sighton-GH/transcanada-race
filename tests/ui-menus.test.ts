// @vitest-environment happy-dom
// Structure and behaviour of the menus and the driving overlay (G12/G24); not evidence of how a browser draws them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameUI, sliderText } from '../src/ui/interface';
import { choiceField, choose, syncChoices } from '../src/ui/choices';
import { routeStrip } from '../src/ui/route-strip';
import { addTouchSettings } from '../src/ui/touch-settings';
import { PAGE } from '../src/ui/page';
import { defaultSettings, type Settings } from '../src/app/settings';
import { createCampaign } from '../src/race/campaign';
import { RACE_SECTIONS } from '../src/race/legs';
import { CAR_OUTLINES } from '../src/ui/car-outlines';
import { VEHICLES, createVehicleState } from '../src/vehicles';
import { createRivals } from '../src/ai/rivals';
import { NPC_VEHICLES } from '../src/vehicles/npc-definitions';
import type { WorldManifest } from '../src/world/route';

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
let ui: GameUI, actions: string[];
const vehicle = () => createVehicleState(VEHICLES[0]!);
const campaign = () => createCampaign({ carId: VEHICLES[0]!.id, vehicleIds: VEHICLES.map(v => v.id), seed: 44 });
beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>'; localStorage.clear(); actions = [];
  ui = new GameUI((action, value) => { actions.push(value === undefined ? action : `${action}:${value}`); });
});
afterEach(() => { ui.dispose(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('finding things', () => {
  it('writes the Credits in Canadian English, with licence as the noun and License only in a licence name', () => {
    ui.credits({ schemaVersion: 1, id: 'fixture', title: 'Fixture', fullRouteComplete: false, totalLength: 1, coverage: 'Unit fixture', route: { id: 'fixture', url: '/world/fixture.json', sha256: 'fixturehash', bytes: 0, startChainage: 0, endChainage: 1 }, attribution: ['Unit fixture attribution'], knownLimitations: ['Unit fixture limitation'] } as WorldManifest);
    const text = $('.dialog-credits')!.textContent!;
    expect(text).toContain('dependency and licence records');
    expect(text).not.toContain('license records');
    // A licence's own name keeps its spelling.
    expect(text).toContain('Open Database License (ODbL)');
  });
  it('spells the wheel part as tyre in the cast and the traffic notes, as it does everywhere the player reads it', () => {
    const written = [...createRivals([VEHICLES[0]!.id]).map(rival => rival.bio),
      ...NPC_VEHICLES.flatMap(vehicle => [vehicle.description, vehicle.notes])].join(' ');
    expect(written).toMatch(/\btyres?\b/);
    expect(written).not.toMatch(/\btires?\b|\bbehavior\b/);
  });
  it('keeps every setting, each in one section with a plain name', () => {
    const settings = defaultSettings(); ui.settings(settings); addTouchSettings(settings);
    const shown = all('[data-setting]').map(field => field.dataset.setting!);
    const expected = Object.keys(settings).filter(key => !['version', 'bindings'].includes(key));
    expect([...shown].sort()).toEqual(expected.sort());
    for (const field of all('[data-setting]')) {
      expect(field.closest('[data-panel]')).not.toBeNull();
      expect(field.closest('label')!.querySelector('span')!.textContent!.length).toBeGreaterThan(3);
    }
  });
  it('says what a saved diagnostics file holds before a player shares it', () => {
    ui.settings(defaultSettings());
    const note = $('#diagnostics-note').textContent!;
    expect(note).toContain('records your browser');
    expect(note).toContain('every setting in this menu');
    expect(note).toContain('any pictures you marked');
    expect(note).toContain('It stays on this device until you share it');
    expect(note).toContain('before you post it anywhere');
  });
  it('shows one section at a time, comes back to the last one, and never lists more than ten things in it', () => {
    const open = () => all('[data-panel]').filter(panel => !panel.hidden).map(panel => panel.dataset.panel);
    ui.settings(defaultSettings()); addTouchSettings(defaultSettings()); expect(open()).toEqual(['graphics']);
    for (const tab of ['sound', 'driving', 'comfort']) {
      $(`[data-tab="${tab}"]`).click(); expect(open()).toEqual([tab]);
      expect(all('.tabs [aria-current]').map(button => button.dataset.tab)).toEqual([tab]);
    }
    $('[data-tab="pad"]').click(); expect(open()).toEqual(['pad', 'pad']); // The controller's and the touch screen's.
    for (const tab of ['graphics', 'sound', 'driving', 'comfort', 'pad']) expect(all(`[data-panel="${tab}"] [data-setting]`).length).toBeLessThanOrEqual(10);
    ui.settings(defaultSettings()); addTouchSettings(defaultSettings()); expect(open()).toEqual(['pad', 'pad']);
  });
  it('offers the render distance beside the quality once the drawing code has it, and says what Automatic picked', () => {
    vi.useFakeTimers(); let picked = 3500; ui.viewDistanceM = () => picked;
    const settings = { ...defaultSettings(), renderDistanceM: 0 }; ui.settings(settings);
    const field = $<HTMLSelectElement>('[data-panel="graphics"] [data-setting="renderDistanceM"]'); expect(field.querySelector('[selected]')!.textContent).toBe('Automatic');
    expect($('#view-distance-now').textContent).toContain('3.5 km');
    picked = 5000; $('[data-setting="quality"]').dispatchEvent(new Event('change', { bubbles: true })); vi.runAllTimers(); expect($('#view-distance-now').textContent).toContain('5 km');
    field.value = '8000'; field.dispatchEvent(new Event('change', { bubbles: true })); vi.runAllTimers(); expect($('#view-distance-now').textContent).not.toContain('Automatic');
    // A distance set elsewhere still shows as it is.
    ui.settings({ ...settings, renderDistanceM: 4200 } as Settings); expect($('[data-setting="renderDistanceM"] [selected]').textContent).toBe('4.2 km'); // The mark in the page; happy-dom reads a later one wrongly as the select's value.
  });
  it('offers 1080p on a 2K screen under the quality, says the size drawn now, and takes the render scale away while a size is set', () => {
    vi.useFakeTimers(); vi.stubGlobal('screen', { width: 2560, height: 1440 }); let now = { width: 3200, height: 1800 }; ui.drawnSize = () => now;
    const settings = { ...defaultSettings(), quality: 'Custom' as const }; ui.settings(settings); const field = $<HTMLSelectElement>('[data-panel="graphics"] [data-setting="resolutionLines"]');
    expect([...field.options].map(o => [o.value, o.textContent])).toEqual([['0', 'Automatic'], ['1440', '2560 × 1440 (your screen)'], ['1080', '1920 × 1080 (1080p)'], ['900', '1600 × 900 (900p)'], ['720', '1280 × 720 (720p)'], ['540', '960 × 540 (540p)']]);
    expect(field.querySelector('[selected]')!.textContent).toBe('Automatic'); expect($('#resolution-now').textContent).toBe('Set by the graphics quality: 3200 × 1800 now'); expect($<HTMLInputElement>('[data-setting="renderScale"]').disabled).toBe(false);
    now = { width: 1920, height: 1080 }; field.value = '1080'; field.dispatchEvent(new Event('change', { bubbles: true })); vi.runAllTimers(); expect($('#resolution-now').textContent).toBe('Drawn at 1920 × 1080, menus stay sharp');
    ui.settings({ ...settings, resolutionLines: 1080 }); expect($('[data-setting="resolutionLines"] [selected]').textContent).toBe('1920 × 1080 (1080p)'); expect($<HTMLInputElement>('[data-setting="renderScale"]').disabled).toBe(true);
    ui.settings({ ...settings, quality: 'Auto', resolutionLines: 1080 }); expect($('#resolution-now').textContent).toContain('Auto changes only the detail');
  });
  it('puts the keyboard behind the same tabs', () => {
    ui.settings(defaultSettings()); $('[data-tab="keys"]').click(); expect(actions).toEqual(['controls']);
    ui.controls(defaultSettings()); expect($('.tabs [aria-current]').dataset.tab).toBe('keys');
    $('[data-tab="sound"]').click(); expect(actions).toEqual(['controls', 'settings']);
    ui.settings(defaultSettings()); expect($('.tabs [aria-current]').dataset.tab).toBe('sound');
  });
  it('gives the pause menu every way on, by name', () => {
    ui.pause();
    for (const action of ['resume', 'resume-autopilot', 'save', 'restart', 'station-service', 'photo', 'replay', 'settings', 'controls', 'fullscreen', 'home', 'export']) expect(all(`#overlay [data-action="${action}"]`), action).toHaveLength(1);
    expect($('#import-save')).not.toBeNull(); expect($('#import-replay')).not.toBeNull(); expect($('#pause-speed')).not.toBeNull();
  });
  it('keeps deleting saved drives with the saved drive, not in the graphics settings', () => {
    ui.settings(defaultSettings());
    expect(all('.dialog [data-action="delete-saves"]')).toHaveLength(0);
    ui.saves();
    const deletes = all('.dialog [data-action="delete-saves"]');
    expect(deletes).toHaveLength(1);
    expect(deletes[0]!.textContent).toBe('Delete');
    expect(deletes[0]!.querySelector('.icon')).not.toBeNull();
    // The dialog says what goes and what stays, beside the button that does it.
    expect($('.dialog').textContent).toContain('Deletes every saved drive in this browser, and nothing else. Your settings and recorded diagnostics stay. There is no undo.');
    expect($('.dialog h3')!.textContent).toBe('Delete saved drives');
  });
  it('reaches the saved drive from the main menu, where nothing can be exported before there is one', () => {
    $('[data-action="saves"]').click(); expect(actions).toEqual([]); expect(ui.modal).toBe('saves');
    expect($<HTMLButtonElement>('#overlay [data-action="export"]').disabled).toBe(true); expect($('#import-save')).not.toBeNull();
    ui.setContinue(true); ui.saves(); expect($<HTMLButtonElement>('#overlay [data-action="export"]').disabled).toBe(false);
  });
  it('puts Continue first once there is a drive, and says where it stands', () => {
    ui.setRace({ sections: RACE_SECTIONS }); const names = () => all('.menu-actions button').map(button => button.dataset.action);
    expect(names()).toEqual(['new', 'continue']); expect($('.menu-actions .primary').dataset.action).toBe('new');
    const saved = campaign(); saved.progressM = 172_000; ui.savedGame = () => ({ campaign: saved, vehicle: vehicle() }); ui.setContinue(true);
    expect(names()).toEqual(['continue', 'new']); expect($('.menu-actions .primary').dataset.action).toBe('continue');
    expect($('#continue-detail').textContent).toBe(`Hope · km 172 · ${VEHICLES[0]!.name}`); expect($('.strip-car')).not.toBeNull();
    ui.setContinue(false); expect(names()).toEqual(['new', 'continue']); expect($('.strip-car')).toBeNull();
  });
});

describe('New drive', () => {
  it('shows every answer as a button that sets the field behind it', () => {
    ui.startOptions(vehicle());
    const change = vi.fn(); document.addEventListener('change', change);
    $('[data-for="start-weather"][data-choose="fog"]').click();
    expect($<HTMLSelectElement>('#start-weather').value).toBe('fog'); expect(change).toHaveBeenCalledOnce();
    expect(all('[data-for="start-weather"][aria-pressed="true"]').map(button => button.dataset.choose)).toEqual(['fog']);
    document.removeEventListener('change', change);
  });
  it('holds what Christmas decides, on the buttons too', () => {
    ui.startOptions(vehicle()); const button = (id: string, value: string) => $<HTMLButtonElement>(`[data-for="${id}"][data-choose="${value}"]`);
    button('start-scenery', 'christmas').click();
    expect(button('start-season', 'winter').getAttribute('aria-pressed')).toBe('true'); expect(button('start-season', 'summer').disabled).toBe(true); expect(button('start-weather', 'rain').disabled).toBe(true);
    button('start-scenery', 'season').click(); expect(button('start-season', 'summer').disabled).toBe(false); expect(button('start-season', 'summer').getAttribute('aria-pressed')).toBe('true');
  });
  it('keeps the answers while the player changes the car, and comes back to them', () => {
    ui.startOptions(vehicle()); $('[data-for="start-weather"][data-choose="snow"]').click(); $('[data-for="start-scenery"][data-choose="christmas"]').click(); $<HTMLInputElement>('#start-speed').value = '180';
    ui.garage(vehicle()); ui.garage(vehicle()); ui.closeModal(); expect(actions).toEqual(['new']);
    ui.startOptions(vehicle());
    expect($<HTMLSelectElement>('#start-scenery').value).toBe('christmas'); expect($<HTMLSelectElement>('#start-weather').value).toBe('snow'); expect($<HTMLSelectElement>('#start-season').value).toBe('winter'); expect($<HTMLInputElement>('#start-speed').value).toBe('180');
    // The season chosen before Christmas is still remembered, and a later New drive starts afresh.
    $('[data-for="start-scenery"][data-choose="season"]').click(); expect($<HTMLSelectElement>('#start-season').value).toBe('summer');
    ui.closeModal(); ui.startOptions(vehicle()); expect($<HTMLSelectElement>('#start-weather').value).toBe('clear');
    // The garage opened from the menu goes back to the menu.
    ui.closeModal(); ui.garage(vehicle()); ui.closeModal(); expect(actions).toEqual(['new']);
  });
  it('leaves the hidden fields out of the way of keys, controllers and screen readers', () => {
    document.body.innerHTML = choiceField('x', 'X', [['a', 'A'], ['b', 'B']], 'b'); const select = $<HTMLSelectElement>('#x');
    expect(select.value).toBe('b'); expect(select.tabIndex).toBe(-1); expect(select.getAttribute('aria-hidden')).toBe('true');
    select.disabled = true; syncChoices(document); choose(document, $('[data-choose="a"]')); expect(select.value).toBe('b');
  });
});

describe('driving overlay', () => {
  const drive = () => { const v = vehicle(), c = campaign(); ui.setRace({ sections: RACE_SECTIONS }); ui.setMode('driving'); return { v, c, draw: (now: number) => ui.hudUpdate(v, c, false, now) }; };
  it('gives sounds a line of their own, so a siren never takes a message away', () => {
    vi.useFakeTimers(); drive();
    ui.toast('Refuelling truck called.'); ui.toast('[Sound] Fictional siren nearby');
    expect($('#toast').textContent).toBe('Refuelling truck called.'); expect($('#sound-caption-text').textContent).toBe('Siren nearby'); expect($('#sound-caption').hidden).toBe(false);
    // Place, distance and clock share one panel, so they can be read over snow; messages come under it.
    for (const part of ['.region', '#objective-copy', '#hud-clock', '#hud-weather']) expect($('.place-card').contains($(part))).toBe(true);
    expect($('.place-card').contains($('#toast'))).toBe(false);
    expect($('.hud-left').contains($('#toast'))).toBe(true); expect($('.hud-left').contains($('#sound-caption'))).toBe(true);
    vi.advanceTimersByTime(4100); expect($('#sound-caption').hidden).toBe(true); expect($('#toast').hidden).toBe(false);
  });
  it('reads messages that arrive together one after another, instead of letting the last wipe the rest', () => {
    vi.useFakeTimers(); drive();
    ui.toast('Fuel stop ahead.'); ui.toast('A support truck is on its way.'); ui.toast('Brakes hot. Ease off.');
    // The first message keeps the screen for its minimum time; the others wait rather than replace it on arrival.
    expect($('#toast').textContent).toBe('Fuel stop ahead.'); expect($('#toast').hidden).toBe(false);
    vi.advanceTimersByTime(1400); expect($('#toast').textContent).toBe('A support truck is on its way.');
    vi.advanceTimersByTime(1400); expect($('#toast').textContent).toBe('Brakes hot. Ease off.');
    // The last one is up for the full time, then the line goes away.
    vi.advanceTimersByTime(5400); expect($('#toast').hidden).toBe(false);
    vi.advanceTimersByTime(200); expect($('#toast').hidden).toBe(true);
  });
  it('never queues the same message twice, and holds no more than three waiting', () => {
    vi.useFakeTimers(); drive();
    ui.toast('First.'); ui.toast('Second.'); ui.toast('Second.'); ui.toast('Third.'); ui.toast('Fourth.'); ui.toast('Fifth.');
    const seen: string[] = [];
    for (let i = 0; i < 8; i++) { seen.push($('#toast').textContent!); vi.advanceTimersByTime(1400); }
    expect(seen.slice(0, 4)).toEqual(['First.', 'Second.', 'Third.', 'Fourth.']);
    expect(seen).not.toContain('Fifth.');
  });
  it('takes the message out of the overlay with the drive, so it can still be read', () => {
    drive(); ui.setMode('paused'); expect($('#toast').parentElement!.id).toBe('app');
    ui.toast('[Sound] Impact ahead'); expect($('#toast').textContent).toBe('[Sound] Impact ahead');
  });
  it('steps the keys back when the drive is under way and the mouse rests, and brings them up when it moves', () => {
    const { c, draw } = drive(); let now = 100_000; vi.spyOn(performance, 'now').mockImplementation(() => now); const hud = $('#hud');
    ui.setMode('driving'); c.elapsedS = 5; draw(now); expect(hud.classList.contains('settled')).toBe(false); expect(hud.classList.contains('awake')).toBe(true);
    now += 10_000; c.elapsedS = 40; draw(now); expect(hud.classList.contains('settled')).toBe(true); expect(hud.classList.contains('awake')).toBe(false);
    $('#app').dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' })); expect(hud.classList.contains('awake')).toBe(true);
    now += 3000; draw(now); expect(hud.classList.contains('awake')).toBe(true); now += 2000; draw(now); expect(hud.classList.contains('awake')).toBe(false);
  });
  it('says the next stop in words, hides the support line when it has no news, and leaves the speed to the dash in the seat view', () => {
    const { c, draw } = drive(); c.progressM = 98_070; c.validatedProgressM = 98_070; c.nextCheckpointM = 100_000; draw(1e5);
    expect($('#hud-checkpoint').textContent).toBe('Checkpoint in 1.9 km'); expect($('#hud-distance').textContent).toBe('98.1 km'); expect($('#objective-copy').textContent).toMatch(/^73\.\d km to Hope$/);
    expect($('#service-status').hidden).toBe(true); ui.stationHint = 'FUEL 18 KM · EXIT 116'; draw(2e5); expect($('#service-status').hidden).toBe(false);
    ui.cameraMode = () => 'cockpit'; draw(3e5); expect($('#hud').classList.contains('seat')).toBe(true); ui.cameraMode = () => 'chase'; draw(4e5); expect($('#hud').classList.contains('seat')).toBe(false);
  });
  it('writes nothing to the page while nothing on it changes', async () => {
    const { draw } = drive(); draw(1e5); draw(2e5); const seen: MutationRecord[] = [], watch = new MutationObserver(list => { seen.push(...list); });
    watch.observe($('#app'), { subtree: true, childList: true, attributes: true, characterData: true });
    for (let i = 0; i < 20; i++) draw(3e5 + i * 100); await new Promise(resolve => setTimeout(resolve, 0)); watch.disconnect();
    expect(seen).toEqual([]);
  });
});

it('draws the route with its towns in place', () => {
  document.body.innerHTML = routeStrip([{ name: 'A & B', atM: 0 }, { name: 'C', atM: 250 }, { name: 'D', atM: 1000 }], 1000, 400);
  expect(all('.strip-stop').map(stop => stop.style.left)).toEqual(['0.00%', '25.00%', '100.00%']); expect($('.strip-car').style.left).toBe('40.00%'); expect($('.strip-stop b').textContent).toBe('A & B');
});
it('shows a slider value the same way before and after it moves', () => { const s: Settings = defaultSettings(); expect(sliderText('master', s.master)).toBe('65%'); expect(sliderText('fov', 65)).toBe('65°'); });
it('asks for the time of day in New drive, and begins with day and night until something else is chosen', () => {
  document.body.innerHTML = '<div id="app"></div>'; ui = new GameUI(() => undefined); ui.startOptions(); expect(all('[data-for="start-time"]').map(b => b.textContent)).toEqual(['Day and night', 'Always day', 'Always night']);
  const time = $('#start-time') as HTMLSelectElement; expect(time.value).toBe('cycle'); $('[data-for="start-time"][data-choose="night"]').click(); expect(time.value).toBe('night'); expect($('[data-for="start-time"][aria-pressed="true"]').textContent).toBe('Always night');
});

describe('before the road is ready', () => {
  it('says where the race goes while it loads', () => {
    expect($('.menu-copy').textContent).toMatch(/Horseshoe Bay\s*to Banff/);
    expect($('#menu').textContent).not.toMatch(/Hope|under construction/);
    expect($('#coverage-label').textContent).toBe('Loading the route');
  });
  it('tells a browser without 3D graphics from a failed download', () => {
    for (const message of ['WebGL 2 is unavailable. Update your browser, or turn on hardware acceleration in its settings.', 'WebGL not supported']) {
      ui.error(message);
      expect($('#dialog-title').textContent).toBe('This browser can’t show 3D graphics.');
      expect($('.dialog-body').textContent).toContain('hardware acceleration'); expect($('.dialog-body').textContent).not.toContain('connection');
      expect($('.error-detail').textContent).toContain(message);
    }
    ui.error('National package unavailable (404): tile-2');
    expect($('#dialog-title').textContent).toBe('The road is temporarily unavailable.');
    expect($('.dialog-body').textContent).toContain('Check your connection'); expect($('[data-action="retry"]')).not.toBeNull();
  });
});

describe('cars in the garage', () => {
  it('shows each car in its own shape, all to one scale and inside the frame', () => {
    expect(new Set(VEHICLES.map(v => CAR_OUTLINES[v.id]?.body)).size).toBe(VEHICLES.length);
    for (const { id, wheelbaseM } of VEHICLES) {
      const { body, wheels } = CAR_OUTLINES[id]!, numbers = body.match(/-?[\d.]+/g)!.map(Number);
      expect(Math.min(...numbers), id).toBeGreaterThanOrEqual(0); expect(Math.max(...numbers.filter((_, i) => i % 2 === 0)), id).toBeLessThanOrEqual(150); expect(Math.max(...numbers.filter((_, i) => i % 2)), id).toBeLessThanOrEqual(50);
      expect(wheels).toHaveLength(2); expect((wheels[1]![0] - wheels[0]![0]) / 28, id).toBeCloseTo(wheelbaseM, 1);
    }
    ui.garage(vehicle()); const drawn = all('.car-card').map(card => card.querySelector('path')!.getAttribute('d'));
    expect(new Set(drawn).size).toBe(VEHICLES.length);
  });
});

describe('the loading card', () => {
  it('offers a way out only where the player may back out, and says it is cancelling', () => {
    const asked: number[] = [];
    ui.loading('Loading the road near Hope…', undefined, () => asked.push(1));
    const cancel = $('#loading-cancel') as HTMLButtonElement;
    expect(cancel.hidden).toBe(false);
    cancel.click();
    expect(asked).toEqual([1]); expect(cancel.hidden).toBe(true); expect($('#loading-text').textContent).toBe('Cancelling…');
    // The button goes with the card, and a load nobody may cancel leaves no button at all.
    ui.loaded(); expect($('#loading').hidden).toBe(true); expect(cancel.hidden).toBe(true);
    ui.loading('Preparing your drive'); expect(cancel.hidden).toBe(true); expect(cancel.onclick).toBeNull();
  });
  it('shows counted progress where the load counts, and the plain bar where it does not', () => {
    ui.loading('Verifying geographic source packages… 3 of 9', 3 / 9);
    const line = $('#loading-line');
    expect(line.classList.contains('measured')).toBe(true); expect(line.getAttribute('aria-valuenow')).toBe('33');
    expect(line.querySelector<HTMLElement>('i')!.style.transform).toContain('0.33');
    ui.loading('Loading the road near Hope…');
    expect(line.classList.contains('measured')).toBe(false); expect(line.hasAttribute('aria-valuenow')).toBe(false);
  });
});

describe('the main menu copy', () => {
  it('says the saved drive row can delete as well as export and import', () => {
    // The row's small print is the only place the menu says what the dialog holds.
    expect(PAGE).toContain('Export, import or delete');
    expect(PAGE).not.toContain('Export or import a file');
  });
});
