// @vitest-environment happy-dom
// On-screen controls, phone defaults and page lifecycle (G08). DOM unit tests, not device evidence.
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {InputController} from '../src/app/input';
import {STEER_TRAVEL_PX,TouchControls,pedalFromPosition,steerFromTravel,type TouchCommand} from '../src/app/touch-controls';
import {DriveWakeLock,isMobileDevice,startsWithTouch,toggleFullscreen} from '../src/app/device';
import {defaultSettings,validateSettings,type Settings} from '../src/app/settings';
import {AUTO_MEDIUM,AdaptiveQuality,MOBILE_AUTO,MOBILE_PIXEL_RATIO,QUALITY,adaptiveFloor,autoProfile,hardwareScaling,verticalFov} from '../src/render/quality';
import {addTouchHelp,addTouchSettings} from '../src/ui/touch-settings';

const cleanup:(()=>void)[]=[];
function create(changes:Partial<Settings>={}){
 document.body.innerHTML='<section id="hud"></section>';
 const settings={...defaultSettings(),...changes},commands:TouchCommand[]=[],lostFocus=vi.fn(),action=vi.fn();
 const touch=new TouchControls(document.querySelector<HTMLElement>('#hud')!,{command:c=>commands.push(c),settings:()=>settings},true);
 const input=new InputController(settings,action,lostFocus);input.touch=touch;input.setEnabled(true);
 cleanup.push(()=>{touch.dispose();input.dispose();});
 const el=(hold:string)=>touch.element.querySelector<HTMLElement>(`[data-hold="${hold}"]`)!;
 const send=(type:string,target:EventTarget,id:number,x=0,y=0)=>target.dispatchEvent(new PointerEvent(type,{pointerId:id,pointerType:'touch',clientX:x,clientY:y,bubbles:true,cancelable:true}));
 const tap=(name:string)=>touch.element.querySelector<HTMLElement>(`[data-touch="${name}"]`)!.click();
 return {touch,input,commands,lostFocus,action,el,send,tap};
}
beforeEach(()=>{Object.defineProperty(navigator,'getGamepads',{configurable:true,writable:true,value:()=>[]});});
afterEach(()=>{for(const done of cleanup.splice(0))done();document.body.innerHTML='';vi.restoreAllMocks();});

describe('touch driving',()=>{
 it('steers with one finger while another holds the gas',()=>{
  const h=create();
  h.send('pointerdown',h.el('throttle'),1);h.send('pointerdown',h.el('steer'),2,100,50);
  expect(h.input.sample(1)).toMatchObject({throttle:1,steer:0});
  h.send('pointermove',window,2,100+STEER_TRAVEL_PX,50);
  expect(h.input.sample(1)).toMatchObject({throttle:1,brake:0,steer:1});
  h.send('pointermove',window,2,80,50);
  expect(h.input.sample(1).steer).toBeLessThan(0);
  h.send('pointerup',window,1);
  const steering=h.input.sample(1);expect(steering.throttle).toBe(0);expect(steering.steer).toBeLessThan(0);
 });
 it('answers in proportion to the slide and turns back at once from past full travel',()=>{
  expect(steerFromTravel(0)).toBe(0);expect(steerFromTravel(3)).toBe(0);
  expect(steerFromTravel(38)).toBeCloseTo(.5);expect(steerFromTravel(-500)).toBe(-1);expect(steerFromTravel(38,2)).toBe(1);
  const h=create();h.send('pointerdown',h.el('steer'),4,100);h.send('pointermove',window,4,400);
  expect(h.touch.drive.steer).toBe(1);
  h.send('pointermove',window,4,400-STEER_TRAVEL_PX/2);expect(h.touch.drive.steer).toBeLessThan(.5);
 });
 it('lets go on lift, cancel, lost capture and when no finger is left',()=>{
  const h=create();
  for(const end of ['pointerup','pointercancel'] as const){
   h.send('pointerdown',h.el('brake'),7);expect(h.touch.drive.brake).toBe(1);
   h.send(end,window,7);expect(h.touch.drive.brake,end).toBe(0);
  }
  h.send('pointerdown',h.el('handbrake'),8);h.send('lostpointercapture',h.el('handbrake'),8);expect(h.touch.drive.handbrake).toBe(false);
  h.send('pointerdown',h.el('throttle'),9);
  const end=new Event('touchend');Object.defineProperty(end,'touches',{value:[]});window.dispatchEvent(end);
  expect(h.touch.drive.throttle).toBe(0);
 });
 it('gives full gas with nitro, and eases a pedal towards its bottom edge',()=>{
  const h=create();h.send('pointerdown',h.el('nitro'),1);
  expect(h.input.sample(.1)).toMatchObject({nitro:true,throttle:1});
  expect(pedalFromPosition(.2,.3)).toBe(1);expect(pedalFromPosition(1,.3)).toBeCloseTo(.3);expect(pedalFromPosition(5,.55)).toBeCloseTo(.55);
 });
 it('steers with the left and right buttons as keys do',()=>{
  const h=create({touchSteering:'buttons'});expect(h.touch.element.classList.contains('steer-buttons')).toBe(true);
  h.send('pointerdown',h.el('left'),3);expect(h.input.sample(1).steer).toBe(-1);
  h.send('pointerup',window,3);expect(h.input.sample(1).steer).toBe(0);
 });
 it('holds the brake without reversing until a pedal is pressed',()=>{
  const h=create();h.tap('more');h.tap('hold');
  expect(h.input.sample(.1)).toMatchObject({brakeOnly:true,brake:1,throttle:0});
  h.send('pointerdown',h.el('throttle'),1);expect(h.input.sample(.1)).toMatchObject({throttle:1,brake:0});
 });
 it('reaches the other actions and keeps the panel open for the limit buttons',()=>{
  const h=create(),sheet=h.touch.element.querySelector<HTMLElement>('.touch-sheet')!;
  h.tap('pause');h.tap('camera');h.tap('reset');h.tap('more');expect(sheet.hidden).toBe(false);
  h.tap('targetUp');expect(sheet.hidden).toBe(false);h.tap('autopilot');expect(sheet.hidden).toBe(true);
  h.tap('service');h.tap('repair');
  expect(h.commands).toEqual(['pause','camera','reset','targetUp','autopilot','service','repair']);
 });
 it('hides for a key or a gamepad and comes back with a touch',()=>{
  const h=create();h.send('pointerdown',h.el('throttle'),1);
  window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyW'}));
  expect(h.touch.active).toBe(false);expect(document.documentElement.classList.contains('touch')).toBe(false);
  window.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyW'}));expect(h.input.sample(.1).throttle).toBe(0);
  h.send('pointerdown',document.body,2);expect(h.touch.active).toBe(true);
  Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[{connected:true,axes:[0],buttons:Array.from({length:8},()=>({pressed:false,value:0}))}]});
  h.input.sample(.1);expect(h.touch.active).toBe(true);
  Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[{connected:true,axes:[.9],buttons:[]}]});
  h.input.sample(.1);expect(h.touch.active).toBe(false);
 });
 it('drives on through a window blur on a phone, and pauses when the page is hidden',()=>{
  const phone=vi.spyOn(navigator,'userAgent','get').mockReturnValue('Mozilla/5.0 (Linux; Android 16) Mobile');
  const h=create();h.send('pointerdown',h.el('throttle'),1);window.dispatchEvent(new Event('blur'));
  expect(h.lostFocus).not.toHaveBeenCalled();expect(h.input.sample(.1).throttle).toBe(1);
  window.dispatchEvent(new Event('pagehide'));expect(h.lostFocus).toHaveBeenCalledOnce();
  h.touch.show(false);window.dispatchEvent(new Event('blur'));expect(h.lostFocus).toHaveBeenCalledTimes(2);phone.mockRestore();
 });
 it('pauses a laptop with a touch screen when another window is chosen',()=>{
  const h=create();h.send('pointerdown',h.el('throttle'),1);window.dispatchEvent(new Event('blur'));expect(h.lostFocus).toHaveBeenCalledOnce();
 });
});

describe('phones and tablets',()=>{
 const iPhone={userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',maxTouchPoints:5,coarsePointer:true};
 const iPad={userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15',maxTouchPoints:5,coarsePointer:true};
 const mac={...iPad,maxTouchPoints:0,coarsePointer:false},laptop={userAgent:'Mozilla/5.0 (Windows NT 10.0)',maxTouchPoints:10,coarsePointer:false};
 it('tells a phone or iPad from a computer',()=>{
  expect([iPhone,iPad,mac,laptop].map(s=>isMobileDevice(s))).toEqual([true,true,false,false]);
  expect([iPhone,iPad,mac,laptop].map(s=>startsWithTouch(s))).toEqual([true,true,false,false]);
 });
 it('starts Auto lighter and caps pixels on a phone, leaving a computer as it was',()=>{
  const phone=new AdaptiveQuality();phone.startAt(MOBILE_AUTO);expect(autoProfile(phone.tier).trees).toBe(QUALITY.Low.trees);
  let t=0;for(let i=0;i<60000;i++){t+=.008;phone.sample(8,t);}
  expect(phone.tier).toBe(MOBILE_AUTO.bestTier);expect(autoProfile(phone.tier).trees).toBe(QUALITY.Medium.trees);expect(autoProfile(phone.tier).post).toBe(0);
  const desktop=new AdaptiveQuality();expect(desktop.tier).toBe(AUTO_MEDIUM);
  expect(hardwareScaling(3,1,MOBILE_PIXEL_RATIO)).toBeCloseTo(1/1.5);expect(hardwareScaling(3,1)).toBe(.5);
  expect(adaptiveFloor(3,MOBILE_PIXEL_RATIO)).toBeCloseTo(.67);
 });
 it('opens the view on an upright screen only',()=>{
  const deg=(r:number)=>r*180/Math.PI,wide=(v:number,a:number)=>deg(2*Math.atan(Math.tan(v/2)*a));
  expect(deg(verticalFov(65,16/9))).toBeCloseTo(65);expect(wide(verticalFov(65,390/844),390/844)).toBeCloseTo(46);
  expect(deg(verticalFov(65,.2))).toBeCloseTo(100);
 });
 it('keeps older settings valid and refuses broken touch settings',()=>{
  const old=validateSettings({version:1,quality:'High',fov:80});expect(old).toMatchObject({quality:'High',fov:80,touchSteering:'pad',touchSensitivity:1});
  expect(validateSettings({version:1,touchSteering:'wheel',touchSensitivity:9})).toMatchObject({touchSteering:'pad',touchSensitivity:2});
 });
 it('reports a missing or refused full screen instead of failing',async()=>{
  const root:{requestFullscreen?:unknown}={},doc={documentElement:root} as unknown as Document;
  expect(await toggleFullscreen(doc)).toBe('unavailable');
  root.requestFullscreen=async()=>{throw new TypeError('denied');};expect(await toggleFullscreen(doc)).toBe('unavailable');
  root.requestFullscreen=async()=>undefined;expect(await toggleFullscreen(doc)).toBe('entered');
 });
 it('does not report leaving prefixed fullscreen unless an actual exit API is available',async()=>{
  const root={},doc={documentElement:root,webkitFullscreenElement:root,webkitExitFullscreen:undefined as (()=>Promise<void>)|undefined};
  expect(await toggleFullscreen(doc as unknown as Document)).toBe('unavailable');
  const exit=vi.fn(async()=>undefined);doc.webkitExitFullscreen=exit;
  expect(await toggleFullscreen(doc as unknown as Document)).toBe('left');expect(exit).toHaveBeenCalledOnce();
 });
 it('gives the wake lock back when the drive pauses before it was granted',async()=>{
  let grant:(v:unknown)=>void=()=>undefined;const release=vi.fn(async()=>undefined);
  Object.defineProperty(navigator,'wakeLock',{configurable:true,value:{request:()=>new Promise(r=>{grant=r;})}});
  const lock=new DriveWakeLock(),asked=lock.set(true);await lock.set(false);grant({release});await asked;expect(release).toHaveBeenCalledOnce();
  Reflect.deleteProperty(navigator,'wakeLock');await lock.set(true);
 });
 it('reacquires the wake lock if driving resumes while a late granted lock is being returned',async()=>{
  let grant:(handle:unknown)=>void=()=>undefined,finishRelease:()=>void=()=>undefined;
  const release=vi.fn(()=>new Promise<void>(resolve=>{finishRelease=resolve;})),newRelease=vi.fn(async()=>undefined);
  const request=vi.fn().mockImplementationOnce(()=>new Promise(resolve=>{grant=resolve;})).mockResolvedValueOnce({release:newRelease});
  const before=Object.getOwnPropertyDescriptor(navigator,'wakeLock');Object.defineProperty(navigator,'wakeLock',{configurable:true,value:{request}});
  const lock=new DriveWakeLock();
  try{
   const asking=lock.set(true);await lock.set(false);grant({release});
   await Promise.resolve();expect(release).toHaveBeenCalledOnce();
   await lock.set(true);expect(request).toHaveBeenCalledOnce();
   finishRelease();await asking;await Promise.resolve();
   expect(request).toHaveBeenCalledTimes(2);
   await lock.set(false);expect(newRelease).toHaveBeenCalledOnce();
  }finally{finishRelease();await lock.set(false);if(before)Object.defineProperty(navigator,'wakeLock',before);else Reflect.deleteProperty(navigator,'wakeLock');}
 });
 it('does not request another wake lock while a previously held lease is still being released',async()=>{
  let finishRelease:()=>void=()=>undefined;const release=vi.fn(()=>new Promise<void>(resolve=>{finishRelease=resolve;})),newRelease=vi.fn(async()=>undefined);
  const request=vi.fn().mockResolvedValueOnce({release}).mockResolvedValueOnce({release:newRelease});
  const before=Object.getOwnPropertyDescriptor(navigator,'wakeLock');Object.defineProperty(navigator,'wakeLock',{configurable:true,value:{request}});
  const lock=new DriveWakeLock();
  try{
   await lock.set(true);const pausing=lock.set(false);expect(release).toHaveBeenCalledOnce();
   await lock.set(true);expect(request).toHaveBeenCalledOnce();
   finishRelease();await pausing;await Promise.resolve();expect(request).toHaveBeenCalledTimes(2);
   await lock.set(false);expect(newRelease).toHaveBeenCalledOnce();
  }finally{finishRelease();await lock.set(false);if(before)Object.defineProperty(navigator,'wakeLock',before);else Reflect.deleteProperty(navigator,'wakeLock');}
 });
 it('does not automatically retry a denied wake lock or duplicate a lease whose release failed',async()=>{
  const release=vi.fn().mockRejectedValueOnce(new Error('release refused')).mockResolvedValueOnce(undefined),request=vi.fn().mockRejectedValueOnce(new Error('permission denied')).mockResolvedValueOnce({release});
  const before=Object.getOwnPropertyDescriptor(navigator,'wakeLock');Object.defineProperty(navigator,'wakeLock',{configurable:true,value:{request}});
  const lock=new DriveWakeLock();
  try{
   await lock.set(true);await Promise.resolve();expect(request).toHaveBeenCalledOnce();
   await lock.set(true);expect(request).toHaveBeenCalledTimes(2);await lock.set(false);expect(release).toHaveBeenCalledOnce();
   await lock.set(true);expect(request).toHaveBeenCalledTimes(2);
   await lock.set(false);expect(release).toHaveBeenCalledTimes(2);
  }finally{await lock.set(false);if(before)Object.defineProperty(navigator,'wakeLock',before);else Reflect.deleteProperty(navigator,'wakeLock');}
 });
 it('adds touch settings and help to the dialogs once',()=>{
  document.documentElement.classList.add('touch');
  document.body.innerHTML='<div class="settings-grid"><section></section></div><div class="bindings-grid"></div>';
  for(let i=0;i<2;i++){addTouchSettings(defaultSettings());addTouchHelp();}
  expect(document.querySelectorAll('.touch-settings')).toHaveLength(1);expect(document.querySelectorAll('.touch-help')).toHaveLength(1);
  expect(document.querySelector<HTMLSelectElement>('[data-setting="touchSteering"]')!.value).toBe('pad');
  document.documentElement.classList.remove('touch');
 });
});
