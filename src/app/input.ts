import type { Action, Settings } from './settings';
import { isCountersteer, keyboardSteerCommand, keyboardSteerLimit, type SteeringMotion } from './keyboard-steering';
export interface DriveInput {brakeOnly?:boolean;throttle:number;brake:number;steer:number;nitro:boolean;handbrake:boolean;}
const DRIVING_ACTIONS:readonly Action[]=['throttle','brake','left','right','nitro','handbrake','brakeOnly'];
const ARROWS=['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'];
function inputTarget(target:EventTarget|null):boolean {
  return target instanceof Element && target.matches('input,select,textarea');
}
function editableTarget(target:EventTarget|null):boolean {
  if(!(target instanceof Element))return false;
  let element:Element|null=target;
  while(element){
    if(element.hasAttribute('contenteditable')){
      const value=element.getAttribute('contenteditable')?.toLowerCase();
      if(value==='false')return false;
      if(value===''||value==='true'||value==='plaintext-only')return true;
    }
    element=element.parentElement;
  }
  return false;
}
function analogValue(value:unknown,min:number,max:number):number {
  return typeof value==='number'&&Number.isFinite(value)?Math.min(max,Math.max(min,value)):0;
}
/** The other Shift key also drives an action bound to a Shift key, unless the player bound it to something else. */
function shiftTwin(code:string):string {
  return code==='ShiftLeft'?'ShiftRight':code==='ShiftRight'?'ShiftLeft':'';
}
/**
 * Keyboard steering build-up rate (per second, exponential approach to full input).
 * The same 3.2/s as before up to 20 m/s, then gentler at highway speed so a tap
 * changes lanes instead of darting. Longer presses accelerate after the initial correction.
 */
export function keyboardSteerRate(speedMps:number):number {
  const speed=Number.isFinite(speedMps)?Math.abs(speedMps):0;
  return 3.2/(1+Math.max(0,speed-20)/60);
}
/** Build-up rate (per second) of a key that countersteers a slide: quick, so a slide can be caught. */
export const COUNTERSTEER_RATE=7;
/** Return-to-centre rate (per second) when the steering key is released. */
export const KEYBOARD_CENTRE_RATE=12;
export class InputController {
  private brakePointer=false;
  private keys=new Set<string>(); private steering=0; private countersteerSign=0; private enabled=false; private speedMps=0; private motion:SteeringMotion|null=null;
  private readonly abort=new AbortController();
  constructor(private settings:Settings,private readonly action:(action:Action)=>void,private readonly lostFocus:()=>void){
    const opts={signal:this.abort.signal};
    const button=document.querySelector<HTMLButtonElement>('#hold-brake');
    if(button){
      button.addEventListener('pointerdown',e=>{
        if(!this.enabled||e.button!==0)return;
        e.preventDefault();
        button.setPointerCapture(e.pointerId);
        this.brakePointer=true;
      },opts);
      for(const event of ['pointerup','pointercancel','lostpointercapture'])
        button.addEventListener(event,()=>{this.brakePointer=false;},opts);
    }
    window.addEventListener('keydown',e=>{
      if(editableTarget(e.target)){this.clear();return;}
      if(inputTarget(e.target))return;
      // Leave browser and system shortcuts (Ctrl/Cmd/Alt combinations) to the browser.
      // Shift combinations still count, so Shift+W keeps the throttle and nitro both held.
      if(e.ctrlKey||e.metaKey||e.altKey)return;
      const binding=this.bindingFor(e.code);
      if(!this.enabled && binding!=='pause') return;
      if(binding||ARROWS.includes(e.code)){e.preventDefault();this.keys.add(e.code);}
      if(binding && !e.repeat && !DRIVING_ACTIONS.includes(binding)) this.action(binding);
    },opts);
    window.addEventListener('keyup',e=>{
      this.keys.delete(e.code);
      // macOS does not send keyup for keys released while Command is held.
      if(e.code==='MetaLeft'||e.code==='MetaRight')this.keys.clear();
    },opts);
    window.addEventListener('blur',()=>{this.clear();this.lostFocus();},opts);
    window.addEventListener('pagehide',()=>this.clear(),opts);
    // A context menu or a focused form control swallows the matching keyup.
    window.addEventListener('contextmenu',()=>this.clear(),opts);
    document.addEventListener('focusin',e=>{if(inputTarget(e.target)||editableTarget(e.target))this.clear();},opts);
    document.addEventListener('visibilitychange',()=>{if(document.hidden){this.clear();this.lostFocus();}},opts);
  }
  private bindingFor(code:string):Action|undefined {
    const entries=Object.entries(this.settings.bindings) as [Action,string][];
    return entries.find(([,bound])=>bound===code)?.[0]??entries.find(([,bound])=>shiftTwin(bound)===code)?.[0];
  }
  updateSettings(settings:Settings){this.settings=settings;this.clear();}
  setEnabled(value:boolean){this.enabled=value;this.clear();}
  /** The car's current speed, so keyboard steering builds up more gently on the highway. */
  setSpeed(speedMps:number){this.speedMps=Number.isFinite(speedMps)?speedMps:0;}
  /** The car and how it is moving, so a held key asks for a turn the tyres can carry and countersteer is quick. */
  setMotion(motion:SteeringMotion){
    const ok=[motion.speedMps,motion.lateralSpeedMps,motion.yawRate,motion.wheelbaseM,motion.maxSteerRad,motion.tyreGrip].every(Number.isFinite);
    this.motion=ok?{...motion,steeringHelp:motion.steeringHelp&&this.settings.steeringHelp}:null;
    this.setSpeed(ok?motion.speedMps:0);
  }
  clear(){this.brakePointer=false;this.keys.clear();this.steering=0;this.countersteerSign=0;}
  private connectedGamepad():Gamepad|null {
    try{
      const pads=navigator.getGamepads?.()??[];
      return pads.find(p=>p?.connected)??null;
    }catch{
      return null;
    }
  }
  private held(action:Action,alternate=''):boolean {
    const code=this.settings.bindings[action];
    if(this.keys.has(code)||(alternate!==''&&this.keys.has(alternate)))return true;
    const twin=shiftTwin(code);
    return twin!==''&&this.keys.has(twin)&&!Object.values(this.settings.bindings).includes(twin);
  }
  sample(dt:number):DriveInput {
    if(!this.enabled) return {throttle:0,brake:0,steer:0,nitro:false,handbrake:false};
    let throttle=this.held('throttle','ArrowUp')?1:0,brake=this.held('brake','ArrowDown')?1:0;
    let axis=(this.held('right','ArrowRight')?1:0)-(this.held('left','ArrowLeft')?1:0);
    let nitro=this.held('nitro');
    let handbrake=this.held('handbrake');
    let analogSteer=false;
    const pad=this.connectedGamepad();
    if(pad){
      const raw=analogValue(pad.axes?.[0],-1,1),dz=this.settings.deadzone;
      const analog=Math.abs(raw)<=dz?0:Math.sign(raw)*(Math.abs(raw)-dz)/(1-dz);
      if(Math.abs(analog)>Math.abs(axis)){axis=analog*(this.settings.invertSteering?-1:1);analogSteer=true;}
      throttle=Math.max(throttle,analogValue(pad.buttons?.[7]?.value,0,1));brake=Math.max(brake,analogValue(pad.buttons?.[6]?.value,0,1));nitro ||= !!pad.buttons?.[0]?.pressed;handbrake ||= !!pad.buttons?.[1]?.pressed;
    }
    // Steering builds up gradually and returns to centre quickly; countersteering a slide builds up fast.
    const motion=this.motion,countersteer=!analogSteer&&motion!==null&&isCountersteer(motion,axis);
    const building=Math.abs(axis)>Math.abs(this.steering)&&Math.sign(axis)===Math.sign(this.steering||axis);
    // Keep the first tap precise, then reach the grip-limited turn sooner on sustained bends.
    // At highway speeds the available wheel angle is smaller, so start the faster ramp earlier.
    const highway=Math.min(1,Math.max(0,(Math.abs(this.speedMps)-15)/12));
    const threshold=.32-.17*highway;
    const held=Math.min(1,Math.max(0,(Math.abs(this.steering)-threshold)/.25));
    const boost=motion?.steeringHelp?1+(.85+.25*highway)*held:1;
    // At racing speeds the grip limit already reduces available steering lock.
    const rampSpeed=motion?.steeringHelp?Math.min(40,Math.abs(this.speedMps)):this.speedMps;
    const buildRate=countersteer?COUNTERSTEER_RATE:keyboardSteerRate(rampSpeed)*boost;
    const rate=analogSteer?(building?3.2:9):(building?buildRate:KEYBOARD_CENTRE_RATE);
    this.steering += (axis-this.steering)*Math.min(1,dt*rate);
    if(axis===0&&Math.abs(this.steering)<1e-4)this.steering=0;
    // A tap asks only for a turn the tyres can carry; a held key goes on to the car's full lock,
    // so turning harder than the grip allows can slide the car (see keyboard-steering.ts).
    // Countersteering a slide stops at the angle that catches it. A gamepad stick keeps the grip limit. With steering help off the key drives the wheels directly.
    const helped=motion!==null&&motion.steeringHelp;
    const limit=helped?keyboardSteerLimit(motion,Math.sign(this.steering)):1;
    // A press that has countersteered stays capped at the catching angle until the key is let go.
    if(axis===0||analogSteer||Math.sign(axis)!==this.countersteerSign)this.countersteerSign=countersteer?Math.sign(axis):0;
    const capped=this.countersteerSign!==0;
    const steer=!helped?this.steering:analogSteer?this.steering*limit:keyboardSteerCommand(this.steering,this.speedMps,capped?1:limit,capped?limit:1);
    if(this.brakePointer||this.held('brakeOnly'))return {throttle:0,brake:1,steer,nitro:false,handbrake:false,brakeOnly:true};
    return {throttle,brake,steer,nitro,handbrake};
  }
  dispose(){this.abort.abort();this.clear();}
}
