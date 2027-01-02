// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorLines, freezeCause, freezeText, stopReport, StopLog, WORK, type Freeze } from '../src/app/stop-report';
import { GameUI } from '../src/ui/interface';

// G16/G24: a drive that stops by itself says why, as far as anything shows it, and gives the details to copy.
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const freeze = (over: Partial<Freeze> = {}): Freeze => ({ fromMs: 1000, toMs: 4400, source: 'raf-interval', blockedMs: 3400, sleptMs: 0, hidden: false, work: [], longTaskMs: null, shaders: 0, ...over });
const draw = { atMs: 1010, endMs: 4300, what: WORK.draw, shaders: 0 };

describe('what a freeze is put down to', () => {
  it('names the part of the game that was busy, and the shaders it built', () => {
    expect(freezeCause(freeze({ work: [draw] }))).toMatchObject({ known: true, text: 'The game was busy drawing the picture for 3.3 seconds.' });
    expect(freezeCause(freeze({ work: [{ ...draw, shaders: 7 }] })).text).toMatch(/7 new graphics programs \(shaders\).*likely cause/);
    expect(freezeCause(freeze({ work: [{ ...draw, what: WORK.step }] })).text).toBe('The game was busy working out the drive for 3.3 seconds.');
  });
  it('does not blame a short piece of work for a long freeze', () => {
    expect(freezeCause(freeze({ work: [{ ...draw, endMs: 1300, shaders: 3 }] })).known).toBe(false);
  });
  it('does not blame a long task that ended just inside the measured freeze window',()=>{
    const old={atMs:0,endMs:1100,what:WORK.draw,shaders:6};
    // A 5000 ms task overlapping only the last 100 ms of this freeze.
    const longer={atMs:-3900,endMs:1100,what:WORK.draw,shaders:12};
    expect(freezeCause(freeze({work:[old,longer]})).known).toBe(false);
    expect(freezeCause(freeze({work:[longer,draw]})).text).toBe('The game was busy drawing the picture for 3.3 seconds.');
  });
  it('tells a sleeping computer, a resting tab and a picture that did not come from each other', () => {
    expect(freezeCause(freeze({ sleptMs: 60_000 })).text).toMatch(/asleep/);
    expect(freezeCause(freeze({ hidden: true })).text).toMatch(/background/);
    expect(freezeCause(freeze({ blockedMs: 0 }))).toMatchObject({ known: true, graphics: true, text: expect.stringMatching(/kept running.*graphics card, its driver or the browser/) });
    expect(freezeCause(freeze({ longTaskMs: 3300 })).text).toMatch(/One task in the page took 3\.3 seconds.*Which one is not known/);
  });
  it('says so when nothing shows the cause', () => {
    expect(freezeCause(freeze())).toMatchObject({ known: false }); expect(freezeText(freeze())).toMatch(/^The game froze for 3\.4 seconds\. The cause is not known.*nothing is lost.*Continue driving.*copy the details below/);
  });
});

describe('what is kept for it while driving', () => {
  const clock = () => { let now = 1000, wall = 5_000_000; vi.spyOn(performance, 'now').mockImplementation(() => now); vi.spyOn(Date, 'now').mockImplementation(() => wall); return { get now() { return now; }, pass(ms: number, slept = 0) { now += ms; wall += ms + slept; } }; };
  it('finds the work inside the freeze, and only that', () => {
    const time = clock(); let shaders = 40; const log = new StopLog(() => shaders); log.start(time.now);
    time.pass(16); log.alive(time.now); const early = time.now; time.pass(300); log.did(WORK.step, early, time.now); time.pass(4000); log.alive(time.now);
    const from = time.now; log.alive(from); time.pass(3000); shaders += 5; log.did(WORK.draw, from, time.now); time.pass(5); log.alive(time.now);
    const found = log.freeze(from, time.now, 'raf-interval'); expect(found.work).toEqual([{ atMs: from, endMs: from + 3000, what: WORK.draw, shaders: 5 }]); expect(found.shaders).toBe(5); expect(found.blockedMs).toBe(3005); expect(freezeCause(found).text).toMatch(/5 new graphics programs/);
    expect(log.lines(time.now).join('\n')).toMatch(/drawing the picture 3000 ms with 5 shaders built \(0\.0 s before\)/);
  });
  it('counts only the part of a browser long task that overlaps this freeze',()=>{
    class ReportedTasks {
      static supportedEntryTypes=['longtask'];
      observe(){}
      takeRecords(){return [{startTime:0,duration:1100}] as PerformanceEntry[];}
      disconnect(){}
    }
    vi.stubGlobal('PerformanceObserver',ReportedTasks);
    const log=new StopLog(()=>0);
    const result=log.freeze(1000,4400,'raf-interval');
    expect(result.longTaskMs).toBe(100);
  });
  it('knows a page that went on without a picture from one that slept', () => {
    const time = clock(), log = new StopLog(() => 0); log.start(time.now); const from = time.now; for (let i = 0; i < 130; i++) { time.pass(16); log.alive(time.now); } expect(log.freeze(from, time.now, 'timer-presentation-age')).toMatchObject({ blockedMs: 0, sleptMs: 0 });
    const night = time.now; time.pass(2500, 3_600_000); log.alive(time.now); expect(log.freeze(night, time.now, 'raf-interval')).toMatchObject({ blockedMs: 2500, sleptMs: 3_600_000 });
  });
  it('lists what the player did just before, and keeps no more than a few lines of anything', () => {
    const time = clock(), log = new StopLog(() => 0); log.start(time.now); for (let i = 0; i < 200; i++) { log.note(`step ${i}`); log.did(WORK.hud, time.now - 150, time.now); time.pass(10); }
    const lines = log.lines(time.now); expect(lines[0]).toContain('step 199 (0.0 s before)'); expect(lines[0]).not.toContain('step 190'); expect(lines.join('').length).toBeLessThan(2000);
    time.pass(61_000); expect(log.lines(time.now)[0]).toBe('Just before: nothing in the last minute.');
  });
});

describe('the details', () => {
  it('carry the error with its stack and its cause, and the build', () => {
    const report = stopReport('error', 'It broke.', errorLines(new Error('outer', { cause: new TypeError('Failed to fetch') }))); expect(report.details).toMatch(/Build: stop-report/); expect(report.details).toMatch(/Error: Error: outer\nStack: .*\nCaused by Error: TypeError: Failed to fetch/); expect(errorLines(undefined)).toEqual([]); expect(errorLines('plain')).toEqual(['Error: plain']);
  });
  const open = () => { document.body.innerHTML = '<div id="app"></div>'; localStorage.clear(); return new GameUI(() => undefined); }, copy = () => document.querySelector<HTMLButtonElement>('[data-copy-details]');
  const can = { canResume: true, canRestore: true, canSave: true };
  it('are folded away in the pause menu, copied by a button, and absent from an ordinary pause', async () => {
    const ui = open(), writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    ui.pause(undefined, can); expect(copy()).toBeNull(); ui.pause('The game froze.', { ...can, details: 'km 5 <b>' }); expect(document.querySelector<HTMLDetailsElement>('.stop-details')!.open).toBe(false); expect(document.querySelector('.stop-details pre')!.textContent).toBe('km 5 <b>');
    copy()!.click(); await Promise.resolve(); await Promise.resolve(); expect(writeText).toHaveBeenCalledWith('km 5 <b>'); expect(copy()!.textContent).toBe('Copied'); ui.dispose();
  });
  it('are marked to copy by hand where the browser does not let the page copy', async () => {
    const ui = open(); vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied')); ui.pause('The game froze.', { ...can, details: 'km 5' });
    copy()!.click(); await new Promise(resolve => setTimeout(resolve)); expect(document.querySelector<HTMLDetailsElement>('.stop-details')!.open).toBe(true); expect(copy()!.textContent).toMatch(/Ctrl\+C/); ui.dispose();
  });
  it('name the Command key on a Mac', async () => {
    const ui = open(); Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)', configurable: true }); vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied')); ui.pause('The game froze.', { ...can, details: 'km 5' });
    copy()!.click(); await new Promise(resolve => setTimeout(resolve)); expect(copy()!.textContent).toMatch(/Cmd\+C/); delete (navigator as { userAgent?: string }).userAgent; ui.dispose();
  });
  it('are on the error screen, which blames the connection only for a file that did not come', () => {
    const ui = open(), title = () => document.querySelector('#dialog-title')!.textContent;
    ui.error('x is undefined', 'km 7', false); expect(title()).toBe('The game ran into an error.'); expect(document.querySelector('.stop-details pre')!.textContent).toBe('km 7'); expect(document.querySelector('#overlay')!.textContent).not.toContain('Check your connection');
    ui.error('Failed to fetch', 'km 7', true); expect(title()).toBe('The road is temporarily unavailable.'); ui.dispose();
  });
});
