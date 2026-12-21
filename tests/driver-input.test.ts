// @vitest-environment happy-dom
// DOM/controller unit integration only; this is not browser/gamepad hardware acceptance evidence.
import {afterEach,describe,expect,it,vi} from 'vitest';
import {InputController} from '../src/app/input';
import {stickResponse} from '../src/app/keyboard-steering';
import {defaultSettings} from '../src/app/settings';

const originalGamepads=Object.getOwnPropertyDescriptor(navigator,'getGamepads');
const controllers:InputController[]=[];
function createController(){
 const settings=defaultSettings(),action=vi.fn(),lostFocus=vi.fn(),input=new InputController(settings,action,lostFocus);
 input.setEnabled(true);controllers.push(input);
 return {input,settings,action,lostFocus};
}
function setGamepads(value:unknown){Object.defineProperty(navigator,'getGamepads',{configurable:true,writable:true,value});}
function restoreGamepads(){
 if(originalGamepads)Object.defineProperty(navigator,'getGamepads',originalGamepads);
 else delete (navigator as unknown as {getGamepads?:unknown}).getGamepads;
}
function key(type:'keydown'|'keyup',code:string,target:EventTarget=window,repeat=false){
 const event=new KeyboardEvent(type,{code,repeat,bubbles:true,cancelable:true});
 target.dispatchEvent(event);
 return event;
}
function pad(axis:number,brake=0,throttle=0,connected=true):Gamepad {
 const buttons=Array.from({length:8},(_,index)=>({pressed:false,touched:false,value:index===6?brake:index===7?throttle:0}));
 return {axes:[axis],buttons,connected,id:'input-fixture',index:0,mapping:'standard',timestamp:0} as unknown as Gamepad;
}
function editableDescendant(){
 const editor=document.createElement('div'),descendant=document.createElement('span');
 editor.setAttribute('contenteditable','true');editor.append(descendant);document.body.append(editor);
 return descendant;
}
afterEach(()=>{
 for(const input of controllers.splice(0))input.dispose();
 restoreGamepads();document.body.innerHTML='';vi.restoreAllMocks();
});
describe('driver input device fallbacks',()=>{
 it('keeps keyboard driving when gamepad access is denied',()=>{
  setGamepads(()=>{throw new DOMException('Gamepad access denied','SecurityError');});
  const h=createController();
  key('keydown','KeyW');key('keydown','KeyD');
  expect(h.input.sample(1)).toMatchObject({throttle:1,steer:1});
  key('keyup','KeyD');
  expect(h.input.sample(1).steer).toBe(0);
  key('keyup','KeyW');
  expect(h.input.sample(1).throttle).toBe(0);
 });
 it('treats unavailable and disconnected gamepads as keyboard-only',()=>{
  setGamepads(undefined);
  const h=createController();
  key('keydown','KeyW');
  expect(h.input.sample(1)).toMatchObject({throttle:1,steer:0});
  key('keyup','KeyW');
  setGamepads(()=>[pad(1,1,0,false)]);
  key('keydown','KeyW');
  expect(h.input.sample(1)).toMatchObject({throttle:1,brake:0,steer:0});
  key('keyup','KeyW');
 });
 it('sanitizes nonfinite and out-of-range analog axis and trigger values',()=>{
  const h=createController();
  setGamepads(()=>[pad(Number.NaN,Number.POSITIVE_INFINITY,Number.NEGATIVE_INFINITY)]);
  expect(h.input.sample(1)).toEqual({throttle:0,brake:0,steer:0,nitro:false,handbrake:false});
  setGamepads(()=>[pad(2,-1,2)]);
  expect(h.input.sample(1)).toMatchObject({throttle:1,brake:0,steer:1});
  setGamepads(()=>[pad(-2,2,-1)]);
  expect(h.input.sample(1)).toMatchObject({throttle:0,brake:1,steer:-1});
 });
 it('preserves legitimate gamepad deadzone, inversion and trigger values',()=>{
  const h=createController();
  setGamepads(()=>[pad(.5,0,.25)]);
  // After the deadzone the stick goes through the steering response curve (keyboard-steering.ts).
  const sample=h.input.sample(1),expected=stickResponse((.5-h.settings.deadzone)/(1-h.settings.deadzone));
  expect(sample.steer).toBeCloseTo(expected,10);
  expect(sample.throttle).toBe(.25);expect(sample.brake).toBe(0);
  h.settings.invertSteering=true;
  expect(h.input.sample(1).steer).toBeCloseTo(-expected,10);
 });
});
describe('driver input focus and lifecycle',()=>{
 it('clears held driving keys and ignores keydown from contenteditable descendants',()=>{
  setGamepads(()=>[]);
  const h=createController(),descendant=editableDescendant();
  key('keydown','KeyW');
  expect(h.input.sample(1).throttle).toBe(1);
  key('keydown','KeyA',descendant);
  expect(h.input.sample(1)).toMatchObject({throttle:0,steer:0});
  key('keydown','KeyW',descendant);
  expect(h.input.sample(1).throttle).toBe(0);
 });
 it('preserves keyup and blur reset for editable targets',()=>{
  setGamepads(()=>[]);
  const h=createController(),descendant=editableDescendant();
  key('keydown','KeyW');
  key('keyup','KeyW',descendant);
  expect(h.input.sample(1).throttle).toBe(0);
  key('keydown','KeyW');
  expect(h.input.sample(1).throttle).toBe(1);
  window.dispatchEvent(new Event('blur'));
  expect(h.lostFocus).toHaveBeenCalledTimes(1);
  expect(h.input.sample(1).throttle).toBe(0);
 });
 it('dispose removes real event listeners and clears held input',()=>{
  setGamepads(()=>[]);
  const h=createController();
  key('keydown','KeyW');
  expect(h.input.sample(1).throttle).toBe(1);
  h.input.dispose();
  key('keyup','KeyW');key('keydown','KeyW');window.dispatchEvent(new Event('blur'));
  expect(h.input.sample(1)).toEqual({throttle:0,brake:0,steer:0,nitro:false,handbrake:false});
  expect(h.lostFocus).not.toHaveBeenCalled();
 });
});
