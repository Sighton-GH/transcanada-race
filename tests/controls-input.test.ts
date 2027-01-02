// @vitest-environment happy-dom
// DOM/controller unit tests for keyboard driving (G08.01, G08.08, G07.05). Not browser hardware evidence.
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {InputController} from '../src/app/input';
import {keyboardRampSeconds,keyboardShape,stickResponse} from '../src/app/keyboard-steering';
import {DriveDirection,REVERSE_ENGAGE_HOLD_S} from '../src/app/drive-direction';
import {DEFAULT_BINDINGS,defaultSettings,keyLabel,loadKeyboardLayout,validateSettings} from '../src/app/settings';
import type {Settings} from '../src/app/settings';

const DT=1/120;
const controllers:InputController[]=[];
function create(settings:Settings=defaultSettings()){
 const action=vi.fn(),lostFocus=vi.fn(),input=new InputController(settings,action,lostFocus);
 input.setEnabled(true);controllers.push(input);
 return {input,settings,action,lostFocus};
}
function key(type:'keydown'|'keyup',code:string,init:KeyboardEventInit={},target:EventTarget=window){
 const event=new KeyboardEvent(type,{code,bubbles:true,cancelable:true,...init});
 target.dispatchEvent(event);
 return event;
}
const tap=(code:string)=>{key('keydown',code);key('keyup',code);};
beforeEach(()=>{Object.defineProperty(navigator,'getGamepads',{configurable:true,writable:true,value:()=>[]});});
afterEach(()=>{for(const c of controllers.splice(0))c.dispose();document.body.innerHTML='';vi.restoreAllMocks();});

describe('keyboard driving keys',()=>{
 it('drives with WASD and with the arrow keys',()=>{
  const h=create();
  for(const [throttle,brake,left,right] of [['KeyW','KeyS','KeyA','KeyD'],['ArrowUp','ArrowDown','ArrowLeft','ArrowRight']] as const){
   key('keydown',throttle);expect(h.input.sample(1)).toMatchObject({throttle:1,brake:0});key('keyup',throttle);
   key('keydown',brake);expect(h.input.sample(1)).toMatchObject({throttle:0,brake:1});key('keyup',brake);
   key('keydown',left);expect(h.input.sample(1).steer).toBe(-1);key('keyup',left);
   expect(h.input.sample(1).steer).toBe(0);
   key('keydown',right);expect(h.input.sample(1).steer).toBe(1);key('keyup',right);
   expect(h.input.sample(1)).toEqual({throttle:0,brake:0,steer:0,nitro:false,handbrake:false});
  }
 });
 it('prevents the page from scrolling or clicking on bound keys, including Space',()=>{
  create();
  for(const code of ['KeyW','ArrowDown','Space','ShiftLeft','ShiftRight'])expect(key('keydown',code).defaultPrevented,code).toBe(true);
  expect(key('keydown','KeyK').defaultPrevented).toBe(false);
 });
 it('fires nitro from either Shift key and stops on release',()=>{
  const h=create();
  for(const shift of ['ShiftLeft','ShiftRight']){
   key('keydown',shift,{shiftKey:true});
   expect(h.input.sample(DT).nitro,shift).toBe(true);
   key('keyup',shift);
   expect(h.input.sample(DT).nitro,shift).toBe(false);
  }
  expect(h.action).not.toHaveBeenCalled();
 });
 it('keeps the throttle when W is pressed with Shift held, and when Shift is released first',()=>{
  const h=create();
  key('keydown','ShiftLeft',{shiftKey:true});key('keydown','KeyW',{shiftKey:true,key:'W'});
  expect(h.input.sample(DT)).toMatchObject({throttle:1,nitro:true});
  key('keydown','ShiftLeft',{shiftKey:true,repeat:true});key('keydown','KeyW',{shiftKey:true,repeat:true,key:'W'});
  expect(h.input.sample(DT)).toMatchObject({throttle:1,nitro:true});
  key('keyup','ShiftLeft');
  expect(h.input.sample(DT)).toMatchObject({throttle:1,nitro:false});
  key('keyup','KeyW',{key:'w'});
  expect(h.input.sample(DT).throttle).toBe(0);
  key('keydown','KeyD',{shiftKey:true,key:'D'});key('keydown','ShiftRight',{shiftKey:true});
  expect(h.input.sample(1)).toMatchObject({steer:1,nitro:true});
 });
 it('leaves the right Shift alone when the player binds it to another action',()=>{
  const settings=defaultSettings();settings.bindings.handbrake='ShiftRight';
  const h=create(settings);
  key('keydown','ShiftRight',{shiftKey:true});
  expect(h.input.sample(DT)).toMatchObject({nitro:false,handbrake:true});
  key('keydown','ShiftLeft',{shiftKey:true});
  expect(h.input.sample(DT)).toMatchObject({nitro:true,handbrake:true});
 });
 it('moves nitro with a remap, so the old key no longer boosts',()=>{
  const settings=defaultSettings();settings.bindings.nitro='KeyN';
  const h=create(settings);
  key('keydown','ShiftLeft',{shiftKey:true});expect(h.input.sample(DT).nitro).toBe(false);
  key('keydown','KeyN');expect(h.input.sample(DT).nitro).toBe(true);
 });
 it('leaves Space to activate a focused HUD button rather than applying the handbrake',()=>{
  document.body.innerHTML='<button data-action="pause">Pause</button>';
  const h=create(),button=document.querySelector<HTMLButtonElement>('button')!;button.focus();
  expect(key('keydown','Space',{key:' '},button).defaultPrevented).toBe(false);
  expect(h.input.sample(DT).handbrake).toBe(false);expect(h.action).not.toHaveBeenCalled();
  key('keyup','Space',{key:' '},button);button.blur();
  expect(key('keydown','Space',{key:' '}).defaultPrevented).toBe(true);
  expect(h.input.sample(DT).handbrake).toBe(true);
 });
 it('leaves focused native activation keys alone even when remapped to a menu shortcut',()=>{
  document.body.innerHTML='<button data-action="camera">Camera</button>';
  const settings=defaultSettings();settings.bindings.pause='Space';settings.bindings.handbrake='KeyH';
  const h=create(settings),button=document.querySelector<HTMLButtonElement>('button')!;button.focus();h.input.setEnabled(false);
  expect(key('keydown','Space',{key:' '},button).defaultPrevented).toBe(false);expect(h.action).not.toHaveBeenCalled();
  key('keyup','Space',{key:' '},button);button.blur();tap('Space');expect(h.action).toHaveBeenCalledWith('pause');
  settings.bindings.pause='Enter';h.input.updateSettings(settings);h.action.mockClear();button.focus();
  expect(key('keydown','Enter',{key:'Enter'},button).defaultPrevented).toBe(false);expect(h.action).not.toHaveBeenCalled();
  key('keyup','Enter',{key:'Enter'},button);button.blur();tap('Enter');expect(h.action).toHaveBeenCalledWith('pause');
 });
 it('clears an activation key already held when focus moves to a HUD action',()=>{
  document.body.innerHTML='<button data-action="camera">Camera</button>';
  const h=create(),button=document.querySelector<HTMLButtonElement>('button')!;
  key('keydown','Space',{key:' '});expect(h.input.sample(DT).handbrake).toBe(true);
  button.focus();expect(h.input.sample(DT).handbrake).toBe(false);
  key('keyup','Space',{key:' '},button);button.blur();expect(h.input.sample(DT).handbrake).toBe(false);
 });
 it('holds brake-only from Space or Enter when the Brake button is focused, and releases on keyup or focus loss',()=>{
  document.body.innerHTML='<button id="hold-brake" type="button">Brake</button>';
  const h=create(),button=document.querySelector<HTMLButtonElement>('button')!;button.focus();
  expect(key('keydown','Space',{key:' '},button).defaultPrevented).toBe(true);
  expect(h.input.sample(DT)).toMatchObject({throttle:0,brake:1,brakeOnly:true,handbrake:false,nitro:false});
  key('keydown','Enter',{key:'Enter'},button);key('keyup','Space',{key:' '},button);
  expect(h.input.sample(DT)).toMatchObject({brake:1,brakeOnly:true});
  key('keyup','Enter',{key:'Enter'},button);expect(h.input.sample(DT).brake).toBe(0);
  key('keydown','Space',{key:' '},button);button.blur();expect(h.input.sample(DT)).toMatchObject({brake:0,handbrake:false});
  key('keyup','Space',{key:' '});key('keydown','Space',{key:' '});expect(h.input.sample(DT).handbrake).toBe(true);
 });
 it('does not turn a repeated road key into a new brake hold when focus changes',()=>{
  document.body.innerHTML='<button id="hold-brake" type="button">Brake</button>';
  const h=create(),button=document.querySelector<HTMLButtonElement>('button')!;
  key('keydown','Space',{key:' '});expect(h.input.sample(DT).handbrake).toBe(true);
  button.focus();key('keydown','Space',{key:' ',repeat:true},button);
  expect(h.input.sample(DT)).toMatchObject({brake:0,handbrake:false});
  key('keyup','Space',{key:' '},button);key('keydown','Space',{key:' '},button);
  expect(h.input.sample(DT)).toMatchObject({brake:1,brakeOnly:true});
  h.input.setEnabled(false);h.input.setEnabled(true);expect(h.input.sample(DT).brake).toBe(0);
 });
 it('keeps the Brake button held independently by pointer and keyboard, without losing the normal remapped brake key',()=>{
  document.body.innerHTML='<button id="hold-brake" type="button">Brake</button>';
  const settings=defaultSettings();settings.bindings.brakeOnly='KeyJ';
  const h=create(settings),button=document.querySelector<HTMLButtonElement>('button')!;button.focus();
  Object.defineProperty(button,'setPointerCapture',{configurable:true,value:vi.fn()});
  button.dispatchEvent(new PointerEvent('pointerdown',{pointerId:4,button:0,bubbles:true,cancelable:true}));
  key('keydown','Space',{key:' '},button);
  button.dispatchEvent(new PointerEvent('pointerup',{pointerId:4,button:0,bubbles:true}));
  expect(h.input.sample(DT)).toMatchObject({brake:1,brakeOnly:true,handbrake:false});
  key('keyup','Space',{key:' '},button);expect(h.input.sample(DT).brake).toBe(0);
  button.blur();key('keydown','KeyJ');expect(h.input.sample(DT)).toMatchObject({brake:1,brakeOnly:true});
  key('keyup','KeyJ');expect(h.input.sample(DT).brake).toBe(0);
 });
 it('holds the handbrake on Space',()=>{
  const h=create();
  key('keydown','Space');expect(h.input.sample(DT).handbrake).toBe(true);
  key('keyup','Space');expect(h.input.sample(DT).handbrake).toBe(false);
 });
 it('fires one-shot actions once per press, ignoring key repeat',()=>{
  const h=create();
  key('keydown','KeyV');key('keydown','KeyV',{repeat:true});key('keydown','KeyV',{repeat:true});key('keyup','KeyV');
  tap('KeyR');tap('KeyC');tap('KeyL');tap('Equal');tap('Minus');tap('KeyE');tap('KeyQ');tap('KeyT');tap('KeyF');tap('KeyP');tap('Escape');
  expect(h.action.mock.calls.map(c=>c[0])).toEqual(['camera','reset','cruise','limiter','targetUp','targetDown','gearUp','gearDown','performance','service','photo','pause']);
 });
 it('lets pause through while driving input is disabled, but nothing else',()=>{
  const h=create();h.input.setEnabled(false);
  tap('KeyV');key('keydown','KeyW');tap('Escape');
  expect(h.action.mock.calls.map(c=>c[0])).toEqual(['pause']);
  expect(h.input.sample(DT).throttle).toBe(0);
 });
 it('leaves Ctrl, Cmd and Alt shortcuts to the browser',()=>{
  const h=create();
  for(const mod of [{ctrlKey:true},{metaKey:true},{altKey:true}]){
   const event=key('keydown','KeyW',mod);
   expect(event.defaultPrevented).toBe(false);
   expect(h.input.sample(DT).throttle).toBe(0);
  }
  key('keydown','KeyR',{ctrlKey:true});expect(h.action).not.toHaveBeenCalled();
 });
});

describe('no stuck or lost keys',()=>{
 const holdAll=()=>{for(const code of ['KeyW','KeyA','ShiftLeft','Space'])key('keydown',code,{shiftKey:code==='ShiftLeft'});};
 const cleared={throttle:0,brake:0,steer:0,nitro:false,handbrake:false};
 it('clears every held key on window blur and pauses',()=>{
  const h=create();holdAll();expect(h.input.sample(DT)).toMatchObject({throttle:1,nitro:true,handbrake:true});
  window.dispatchEvent(new Event('blur'));
  expect(h.input.sample(DT)).toEqual(cleared);expect(h.lostFocus).toHaveBeenCalledTimes(1);
 });
 it('clears held keys when the tab is hidden',()=>{
  const h=create();holdAll();
  const hidden=Object.getOwnPropertyDescriptor(Document.prototype,'hidden')??Object.getOwnPropertyDescriptor(document,'hidden');
  Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});
  document.dispatchEvent(new Event('visibilitychange'));
  if(hidden)Object.defineProperty(document,'hidden',hidden);else delete (document as unknown as {hidden?:boolean}).hidden;
  expect(h.input.sample(DT)).toEqual(cleared);expect(h.lostFocus).toHaveBeenCalledTimes(1);
 });
 it('clears held keys when a context menu opens or the page is hidden',()=>{
  const h=create();holdAll();window.dispatchEvent(new Event('contextmenu'));expect(h.input.sample(DT)).toEqual(cleared);
  expect(h.lostFocus).not.toHaveBeenCalled();
   holdAll();window.dispatchEvent(new Event('pagehide'));expect(h.input.sample(DT)).toEqual(cleared);
  // A page being put away pauses the drive too (phones do not always send visibilitychange first).
   expect(h.lostFocus).toHaveBeenCalledOnce();
 });
 it('clears held keys when focus moves into a form control, and ignores typing there',()=>{
  const h=create(),field=document.createElement('input');document.body.append(field);
  holdAll();field.focus();field.dispatchEvent(new FocusEvent('focusin',{bubbles:true}));
  expect(h.input.sample(DT)).toEqual(cleared);
  key('keydown','KeyW',{},field);expect(h.input.sample(DT).throttle).toBe(0);
 });
 it('clears held keys when the controller is disabled or settings change',()=>{
  const h=create();holdAll();h.input.setEnabled(false);h.input.setEnabled(true);expect(h.input.sample(DT)).toEqual(cleared);
  holdAll();h.input.updateSettings(defaultSettings());expect(h.input.sample(DT)).toEqual(cleared);
 });
 it('clears held keys when Command is released, since macOS drops their keyup',()=>{
  const h=create();holdAll();key('keyup','MetaLeft',{key:'Meta'});
  expect(h.input.sample(DT)).toEqual(cleared);
 });
});

describe('smooth keyboard steering',()=>{
 it('ramps in steadily over a fifth of a second in town and returns to the centre in a tenth',()=>{
  const h=create();key('keydown','KeyD');
  const trace:number[]=[];for(let n=0;n<40;n++)trace.push(h.input.sample(DT).steer);
  expect(trace[0]!).toBeGreaterThan(0);expect(trace[0]!).toBeLessThan(.06);
  for(let n=1;n<trace.length;n++)expect(trace[n]!).toBeGreaterThanOrEqual(trace[n-1]!);
  // Linear build-up: half way at 0.1 s, full at 0.2 s.
  expect(trace[11]!).toBeCloseTo(.5,1);expect(trace[23]!).toBe(1);
  key('keyup','KeyD');
  let ticks=0;while(h.input.sample(DT).steer>0&&ticks<240)ticks++;
  expect(ticks).toBeGreaterThan(9);expect(ticks).toBeLessThan(14);
  expect(h.input.sample(DT).steer).toBe(0);
 });
 it('builds up more gently at highway speed than in town, and a light press turns gently at speed',()=>{
  expect(keyboardRampSeconds(5)).toBe(.2);expect(keyboardRampSeconds(-5)).toBe(.2);
  expect(keyboardRampSeconds(36)).toBeCloseTo(.5,6);expect(keyboardRampSeconds(200)).toBe(.8);
  expect(keyboardRampSeconds(Number.NaN)).toBe(.2);
  expect(keyboardShape(.5,2)).toBeCloseTo(.5,10);expect(keyboardShape(.5,30)).toBeLessThan(.3);
  expect(keyboardShape(-1,30)).toBe(-1);expect(keyboardShape(1,100)).toBe(1);
  const at=(speed:number)=>{const h=create();h.input.setSpeed(speed);key('keydown','KeyA');let s=0;for(let n=0;n<24;n++)s=h.input.sample(DT).steer;key('keyup','KeyA');h.input.dispose();return s;};
  expect(at(35)).toBeGreaterThan(-1);expect(at(5)).toBe(-1);
 });
 it('goes straight through the centre when switching from one side to the other',()=>{
  const h=create();key('keydown','KeyA');for(let n=0;n<120;n++)h.input.sample(DT);
  key('keyup','KeyA');key('keydown','KeyD');
  expect(h.input.sample(DT).steer).toBeGreaterThan(0);
 });
 it('follows a thumbstick through a light filter and a response curve',()=>{
  let x=0;Object.defineProperty(navigator,'getGamepads',{configurable:true,writable:true,value:()=>[{connected:true,axes:[x],buttons:[]}]});
  const h=create({...defaultSettings(),deadzone:0});
  x=1;let ticks=0;while(h.input.sample(DT).steer<1&&ticks<60)ticks++;
  expect(ticks).toBeLessThanOrEqual(12);
  x=.5;for(let n=0;n<30;n++)h.input.sample(DT);
  expect(h.input.sample(DT).steer).toBeCloseTo(stickResponse(.5),6);
  expect(stickResponse(.5)).toBeLessThan(.4);expect(stickResponse(-1)).toBe(-1);
 });
});

describe('brake-to-reverse selection',()=>{
 it('selects reverse only after holding brake at a standstill, swaps the pedals, and accelerate selects drive',()=>{
  const d=new DriveDirection();
  expect(d.apply({throttle:0,brake:1},12,DT)).toEqual({throttle:0,brake:1,reverse:false});
  let out=d.apply({throttle:0,brake:1},0,DT);
  for(let t=DT;t<REVERSE_ENGAGE_HOLD_S-DT;t+=DT)out=d.apply({throttle:0,brake:1},0,DT);
  expect(out.reverse).toBe(false);
  for(let n=0;n<4;n++)out=d.apply({throttle:0,brake:1},0,DT);
  expect(out).toEqual({throttle:1,brake:0,reverse:true});
  expect(d.apply({throttle:0,brake:0},-3,DT)).toEqual({throttle:0,brake:0,reverse:true});
  expect(d.apply({throttle:1,brake:0},-4,DT)).toEqual({throttle:0,brake:1,reverse:true});
  expect(d.apply({throttle:1,brake:0},-.2,DT)).toEqual({throttle:1,brake:0,reverse:false});
  expect(d.reverse).toBe(false);
 });
 it('never selects reverse while the car rolls backwards or the driver also accelerates',()=>{
  const d=new DriveDirection();
  for(let n=0;n<120;n++){expect(d.apply({throttle:0,brake:1},-2,DT).reverse).toBe(false);expect(d.apply({throttle:1,brake:1},0,DT).reverse).toBe(false);}
  d.apply({throttle:0,brake:1},0,1);expect(d.reverse).toBe(true);d.reset();expect(d.reverse).toBe(false);
 });
});

describe('bindings and key labels',()=>{
 it('gives older saves the handbrake key without discarding their custom bindings',()=>{
  const old:Record<string,string>={...DEFAULT_BINDINGS,camera:'KeyB'};delete old.brakeOnly;delete old.handbrake;
  expect(validateSettings({version:1,bindings:old}).bindings).toMatchObject({camera:'KeyB',handbrake:'Space'});
  const spaceTaken:Record<string,string>={...DEFAULT_BINDINGS,cruise:'Space'};delete spaceTaken.handbrake;
  const migrated=validateSettings({version:1,bindings:spaceTaken}).bindings;
  expect(migrated.cruise).toBe('Space');expect(migrated.handbrake).toBe('KeyH');
  expect(new Set(Object.values(migrated)).size).toBe(Object.keys(DEFAULT_BINDINGS).length);
 });
 it('repairs legacy arrow conflicts without losing unrelated remaps, and drives without boosting',()=>{
  const old:Record<string,string>={...DEFAULT_BINDINGS,nitro:'ArrowUp',camera:'KeyJ',left:'ArrowLeft',repair:'ArrowDown'};
  delete old.handbrake;delete old.brakeOnly;delete old.autopilot;
  const settings=validateSettings({version:1,bindings:old});
  expect(settings.bindings).toMatchObject({nitro:'ShiftLeft',camera:'KeyJ',left:'ArrowLeft',repair:'KeyG'});
  expect(new Set(Object.values(settings.bindings)).size).toBe(Object.keys(DEFAULT_BINDINGS).length);
  const h=create(settings);
  key('keydown','ArrowUp');expect(h.input.sample(DT)).toMatchObject({throttle:1,nitro:false});key('keyup','ArrowUp');
  key('keydown','ArrowDown');expect(h.input.sample(DT)).toMatchObject({brake:1,nitro:false});key('keyup','ArrowDown');
  expect(h.action).not.toHaveBeenCalled();
 });
 it('labels keys readably and follows the player keyboard layout where the browser shares it',async()=>{
  expect(['ShiftLeft','ShiftRight','Space','Escape','Equal','Minus','KeyW','Digit3','ArrowUp'].map(keyLabel)).toEqual(['Shift','Right Shift','Space','Esc','+','−','W','3','↑']);
  expect(await loadKeyboardLayout()).toBe(false);
  Object.defineProperty(navigator,'keyboard',{configurable:true,value:{getLayoutMap:async()=>new Map([['KeyW','z'],['KeyA','q']])}});
  try{
   expect(await loadKeyboardLayout()).toBe(true);
   expect([keyLabel('KeyW'),keyLabel('KeyA'),keyLabel('KeyD')]).toEqual(['Z','Q','D']);
  }finally{
   Object.defineProperty(navigator,'keyboard',{configurable:true,value:{getLayoutMap:async()=>new Map()}});await loadKeyboardLayout();
   delete (navigator as unknown as {keyboard?:unknown}).keyboard;
  }
 });
});

it('G08 holds the brake without reverse even with acceleration and nitro held',()=>{
 const {input}=create(),direction=new DriveDirection();
 key('keydown','KeyW');key('keydown','ShiftLeft');key('keydown','KeyB');
 for(let n=0;n<120;n++){
  const sample=input.sample(DT);
  expect(sample.nitro).toBe(false);
  expect(direction.apply(sample,0,DT)).toEqual({throttle:0,brake:1,reverse:false});
 }
 key('keyup','KeyB');
 expect(input.sample(DT).throttle).toBe(1);
});
