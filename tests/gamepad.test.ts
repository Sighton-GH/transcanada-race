// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pickGamepad, triggerValue } from '../src/app/gamepad';
import { InputController } from '../src/app/input';
import { defaultSettings } from '../src/app/settings';
import { GamepadMenu, adjustControl, moveFocus, nextFocus, type FocusBox } from '../src/ui/gamepad-menu';

type Button = { value: number; pressed: boolean };
const button = (value = 0): Button => ({ value, pressed: value > .5 });
const pad = (over: Record<string, unknown> = {}, down: Record<number, number> = {}) => ({
  connected: true, mapping: 'standard', index: 0, id: 'pad', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => button(down[i] ?? 0)), ...over,
}) as unknown as Gamepad;
const connect = (...pads: (Gamepad | null)[]) => vi.stubGlobal('navigator', Object.assign(Object.create(navigator) as Navigator, { getGamepads: () => pads }));
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks(); document.body.innerHTML = ''; });

describe('G08 which device is the controller', () => {
  const hid = pad({ mapping: '', id: 'HID receiver', axes: [-1], buttons: [] });
  it('passes over other devices listed before it', () => {
    const real = pad({ index: 1 });
    expect(pickGamepad([null, hid, real])).toBe(real);
    expect(pickGamepad([hid])).toBe(hid); expect(pickGamepad([null])).toBeNull(); expect(pickGamepad([pad({ connected: false })])).toBeNull();
  });
  it('with two controllers takes the one in use, and stays with it while neither is', () => {
    const first = pad(), second = pad({ index: 1 }), held = pad({ index: 1 }, { 7: 1 });
    expect(pickGamepad([first, held], 0)).toBe(held);
    expect(pickGamepad([first, second], 1)).toBe(second); expect(pickGamepad([first, second])).toBe(first);
  });
  it('drives with it', () => {
    connect(hid, pad({ index: 1 }, { 7: 1 }));
    const input = new InputController(defaultSettings(), () => {}, () => {}); input.setEnabled(true);
    expect(input.sample(1 / 60)).toMatchObject({ throttle: 1, brake: 0, steer: 0 }); input.dispose();
  });
});

describe('G08 worn triggers', () => {
  it('a brake trigger that rests at 8% does not brake, and the rest of its travel is unchanged', () => {
    const read = (value: number) => triggerValue(pad({}, { 6: value }), 6);
    expect(read(.08)).toBe(0); expect(read(0)).toBe(0); expect(read(.25)).toBe(.25); expect(read(1)).toBe(1); expect(read(3)).toBe(1); expect(read(NaN)).toBe(0);
    expect(triggerValue(pad({ buttons: [] }), 6)).toBe(0);
  });
});

describe('G08 menus from a controller', () => {
  const box = (left: number, top: number, width = 100, height = 40): FocusBox => ({ left, top, right: left + width, bottom: top + height });
  it('moves to the nearest control in a direction, level ones first', () => {
    const from = box(0, 0), boxes = [box(0, 60), box(120, 50), box(120, 0), box(0, 200)];
    expect(nextFocus(from, boxes, 'down')).toBe(0); expect(nextFocus(from, boxes, 'right')).toBe(2);
    expect(nextFocus(from, boxes, 'up')).toBe(-1); expect(nextFocus(from, boxes, 'left')).toBe(-1);
    expect(nextFocus(box(0, 60), [from], 'up')).toBe(0);
  });
  it('does not move controller focus to programmatic-only or hidden controls', () => {
    document.body.innerHTML='<div id="menu"><button tabindex="-1">Programmatic only</button><section hidden><button>Hidden</button></section><button id="first">First</button></div>';
    const root=document.querySelector<HTMLElement>('#menu')!,first=root.querySelector<HTMLButtonElement>('#first')!;
    for(const button of root.querySelectorAll('button'))vi.spyOn(button,'getClientRects').mockReturnValue([box(0,0)] as unknown as DOMRectList);
    expect(moveFocus(root,'down')).toBe(true);expect(document.activeElement).toBe(first);
    vi.restoreAllMocks();
  });
  it('presses, goes back and pauses once per press, and does nothing in a menu while driving', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="menu"><button id="go">Go</button></div>';
    const root = document.querySelector<HTMLElement>('#menu')!, go = document.querySelector<HTMLElement>('#go')!, calls: string[] = [];
    go.addEventListener('click', () => calls.push('click')); vi.spyOn(go,'getClientRects').mockReturnValue([box(0,0)] as unknown as DOMRectList);go.focus();
    let open = true;
    const menu = new GamepadMenu({ root: () => open ? root : null, back: () => calls.push('back'), start: () => calls.push('start') });
    connect(pad({}, { 0: 1 })); menu.poll(0); menu.poll(50); expect(calls).toEqual(['click']);
    connect(pad()); menu.poll(100); connect(pad({}, { 1: 1 })); menu.poll(150); menu.poll(200); expect(calls).toEqual(['click', 'back']);
    open = false; connect(pad()); menu.poll(250); connect(pad({}, { 0: 1, 1: 1 })); menu.poll(300); expect(calls).toHaveLength(2);
    connect(pad({}, { 9: 1 })); menu.poll(350); menu.poll(400); expect(calls).toEqual(['click', 'back', 'start']);
    menu.dispose();
  });
  it('polls a controller that was connected before the menu was constructed, then stops when disposed', () => {
    vi.useFakeTimers();
    document.body.innerHTML='<div id="menu"><button>Start</button></div>';
    const root=document.querySelector<HTMLElement>('#menu')!,button=root.querySelector('button')!,pressed=vi.fn();
    button.addEventListener('click',pressed);vi.spyOn(button,'getClientRects').mockReturnValue([box(0,0)] as unknown as DOMRectList);button.focus();
    connect(pad({}, {0:1})); // The browser's connection event has already happened.
    const menu=new GamepadMenu({root:()=>root,back:()=>{},start:()=>{}});
    try {
      vi.advanceTimersByTime(110);
      expect(pressed).toHaveBeenCalledOnce();
      connect(pad());vi.advanceTimersByTime(50);
      menu.dispose();
      connect(pad({}, {0:1}));vi.advanceTimersByTime(100);
      expect(pressed).toHaveBeenCalledOnce();
    } finally {menu.dispose();}
  });
  it('stops empty controller polling when a disconnect event is missed and restarts on reconnection', () => {
    vi.useFakeTimers();document.body.innerHTML='<div id="menu"><button>Go</button></div>';
    const root=document.querySelector<HTMLElement>('#menu')!,go=root.querySelector<HTMLButtonElement>('button')!,pressed=vi.fn();
    go.addEventListener('click',pressed);vi.spyOn(go,'getClientRects').mockReturnValue([box(0,0)] as unknown as DOMRectList);go.focus();
    let pads:(Gamepad|null)[]=[pad()];const getGamepads=vi.fn(()=>pads);
    vi.stubGlobal('navigator',Object.assign(Object.create(navigator) as Navigator,{getGamepads}));
    const menu=new GamepadMenu({root:()=>root,back:()=>{},start:()=>{}});
    try{
      vi.advanceTimersByTime(50);pads=[];vi.advanceTimersByTime(50);
      const checked=getGamepads.mock.calls.length;vi.advanceTimersByTime(500);expect(getGamepads).toHaveBeenCalledTimes(checked);
      pads=[pad({}, {0:1})];window.dispatchEvent(new Event('gamepadconnected'));vi.advanceTimersByTime(100);
      expect(pressed).toHaveBeenCalledOnce();
      pads=[];vi.advanceTimersByTime(50);const stopped=getGamepads.mock.calls.length;vi.advanceTimersByTime(100);expect(getGamepads).toHaveBeenCalledTimes(stopped);
      // A browser that temporarily hides an already connected pad can expose it again on focus without a connection event.
      pads=[pad({}, {0:1})];window.dispatchEvent(new Event('focus'));vi.advanceTimersByTime(100);expect(pressed).toHaveBeenCalledTimes(2);
    }finally{menu.dispose();}
  });
  it('recognizes a new controller press when the active controller changes between polls', () => {
    vi.useFakeTimers();
    document.body.innerHTML='<div id="menu"><button>Go</button></div>';
    const root=document.querySelector<HTMLElement>('#menu')!,go=root.querySelector('button')!,pressed=vi.fn();
    go.addEventListener('click',pressed);vi.spyOn(go,'getClientRects').mockReturnValue([box(0,0)] as unknown as DOMRectList);go.focus();
    connect(pad({index:0,id:'first'},{0:1}),pad({index:1,id:'second'}));
    const menu=new GamepadMenu({root:()=>root,back:()=>{},start:()=>{}});
    try {
      menu.poll(0);expect(pressed).toHaveBeenCalledOnce();
      // The other controller presses A before the next poll has seen the first release.
      connect(pad({index:0,id:'first'}),pad({index:1,id:'second'},{0:1}));
      menu.poll(50);menu.poll(100);expect(pressed).toHaveBeenCalledTimes(2);
    } finally {menu.dispose();}
  });
  it('controller directions cannot change the focused slider behind the active dialog', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="settings"><input type="range" min="0" max="1" step="0.1" value="0.5"></div><div id="dialog"><button>Confirm</button></div>';
    const slider = document.querySelector('input')!, root = document.querySelector<HTMLElement>('#dialog')!, confirm = root.querySelector('button')!;
    vi.spyOn(confirm,'getClientRects').mockReturnValue([box(10,10)] as unknown as DOMRectList);
    const changed=vi.fn();slider.addEventListener('change',changed);slider.focus();
    connect(pad({}, {15:1}));
    const menu = new GamepadMenu({root:()=>root,back:()=>{},start:()=>{}});
    try {
      menu.poll(0);
      expect(slider.value).toBe('0.5');expect(changed).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(confirm);
    } finally {menu.dispose();}
  });
  it('does not activate a focused button left in a hidden panel of the current menu', () => {
    vi.useFakeTimers();document.body.innerHTML='<div id="menu"><section id="old"><button>Old action</button></section><button id="current">Current</button></div>';
    const root=document.querySelector<HTMLElement>('#menu')!,old=root.querySelector<HTMLButtonElement>('#old button')!,current=root.querySelector<HTMLButtonElement>('#current')!,click=vi.fn();
    for(const button of root.querySelectorAll('button'))vi.spyOn(button,'getClientRects').mockReturnValue([box(0,0)] as unknown as DOMRectList);
    old.addEventListener('click',click);old.focus();root.querySelector<HTMLElement>('#old')!.hidden=true;
    expect(document.activeElement).toBe(old);connect(pad({}, {0:1}));
    const menu=new GamepadMenu({root:()=>root,back:()=>{},start:()=>{}});
    try{menu.poll(0);expect(click).not.toHaveBeenCalled();expect(document.activeElement).toBe(current);}
    finally{menu.dispose();vi.restoreAllMocks();}
  });
  it('does not adjust a focused slider left in a hidden tab of the current menu', () => {
    vi.useFakeTimers();document.body.innerHTML='<div id="menu"><section id="old"><input type="range" min="0" max="1" step="0.1" value="0.5"></section><button id="current">Current</button></div>';
    const root=document.querySelector<HTMLElement>('#menu')!,slider=root.querySelector<HTMLInputElement>('input')!,current=root.querySelector<HTMLButtonElement>('#current')!,changed=vi.fn();
    for(const field of root.querySelectorAll<HTMLElement>('button,input'))vi.spyOn(field,'getClientRects').mockReturnValue([box(0,0)] as unknown as DOMRectList);
    slider.addEventListener('change',changed);slider.focus();root.querySelector<HTMLElement>('#old')!.hidden=true;
    expect(document.activeElement).toBe(slider);connect(pad({}, {15:1}));
    const menu=new GamepadMenu({root:()=>root,back:()=>{},start:()=>{}});
    try{menu.poll(0);expect(slider.value).toBe('0.5');expect(changed).not.toHaveBeenCalled();expect(document.activeElement).toBe(current);}
    finally{menu.dispose();vi.restoreAllMocks();}
  });
  it('left and right change a slider or a list and tell the game', () => {
    document.body.innerHTML = '<input type="range" min="0" max="1" step="0.1" value="0.5"><select><option>One</option><option>Two</option></select>';
    const slider = document.querySelector('input')!, list = document.querySelector('select')!, seen: string[] = [];
    for (const element of [slider, list]) element.addEventListener('change', () => seen.push(element.value));
    const stepUp = vi.spyOn(slider, 'stepUp'), stepDown = vi.spyOn(slider, 'stepDown');
    expect(adjustControl(slider, 1)).toBe(true); expect(adjustControl(slider, -1)).toBe(true); expect(stepUp).toHaveBeenCalledOnce(); expect(stepDown).toHaveBeenCalledOnce(); expect(seen).toHaveLength(2);
    expect(adjustControl(list, 1)).toBe(true); expect(list.value).toBe('Two'); expect(adjustControl(list, 1)).toBe(true); expect(list.value).toBe('Two');
    expect(adjustControl(document.body, 1)).toBe(false); expect(seen.at(-1)).toBe('Two');
  });
  it('G17 zooms a map with the shoulder buttons and the triggers, again while one is held', () => {
    vi.useFakeTimers(); document.body.innerHTML = '<div id="menu"><button>Go</button></div>';
    const zooms: number[] = [], menu = new GamepadMenu({ root: () => document.querySelector('#menu'), back() {}, start() {}, zoom: d => zooms.push(d) });
    connect(pad({}, { 5: 1 })); menu.poll(0); menu.poll(50); expect(zooms).toEqual([1]); menu.poll(400); expect(zooms).toEqual([1, 1]);
    connect(pad({}, { 6: 1 })); menu.poll(450); expect(zooms).toEqual([1, 1, -1]); menu.dispose();
  });
});
