import type { Action, Settings } from './settings';
import { isMobileDevice } from './device';
import { connectedGamepad, triggerValue } from './gamepad';
import type { TouchDrive } from './touch-controls';
import { KEYBOARD_RETURN_SECONDS, OVER_LIMIT_AFTER_S, OVER_LIMIT_BLEND_S, STICK_TRAVEL_SECONDS, TURN_YAW_SMOOTHING_S, keyboardRampSeconds, keyboardShape, steeringCommand, stickResponse, type SteeringMotion } from './keyboard-steering';
export interface DriveInput {brakeOnly?:boolean;throttle:number;brake:number;steer:number;nitro:boolean;handbrake:boolean;}
const DRIVING_ACTIONS:readonly Action[]=['throttle','brake','left','right','nitro','handbrake','brakeOnly'];
const ARROWS=['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'];
const BUTTON_ACTIVATION_KEYS=['Space','Enter','NumpadEnter'];
/** A native action button must keep its normal keyboard activation while it owns focus. */
function nativeActionButton(target:EventTarget|null):boolean {
  return target instanceof Element && !!target.closest('button:not([disabled]):not(#hold-brake)');
}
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
const moveTowards=(value:number,target:number,maxStep:number)=>Math.abs(target-value)<=maxStep+1e-9?target:value+Math.sign(target-value)*maxStep;
export class InputController {
  private brakePointer=false;private readonly brakeKeyboard=new Set<string>();
  /** Disabled for a moment by the game itself while driving goes on: keys pressed meanwhile still count afterwards. */
  private heldOver=false;
  private keys=new Set<string>(); private steering=0; private fullHeldS=0; private turnYawRate=0; private enabled=false; private speedMps=0; private motion:SteeringMotion|null=null;
  private readonly abort=new AbortController();
  /** The on-screen controls (touch-controls.ts): read by sample(), and told when a key or gamepad drives instead. */
  touch:{readonly active:boolean;readonly drive:TouchDrive;show(on:boolean):void}|null=null;
  /** Another window has the focus. The focus coming back ends it, as does a key, a finger or a click here. */
  private elsewhere=false;
  /** `lostFocus` says why: 'blur' while the page may still be in view, 'hidden' once it is not. */
  constructor(private settings:Settings,private readonly action:(action:Action)=>void,private readonly lostFocus:(why:'blur'|'hidden')=>void){
    const opts={signal:this.abort.signal};
    window.addEventListener('focus',()=>{this.elsewhere=false;},opts);
    for(const event of ['keydown','pointerdown'])window.addEventListener(event,()=>{this.elsewhere=false;},{...opts,capture:true});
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
      button.addEventListener('blur',()=>this.brakeKeyboard.clear(),opts);
    }
    window.addEventListener('keydown',e=>{
      if(editableTarget(e.target)){this.clear();return;}
      // Escape still leaves the dialog while one of its fields has the focus.
      if(inputTarget(e.target)&&e.code!=='Escape')return;
      if(button&&e.target===button&&BUTTON_ACTIVATION_KEYS.includes(e.code)){
        // This button is a hold control, not a click action. Keep keyboard and pointer holds independent.
        this.keys.delete(e.code);
        if(!this.enabled||e.ctrlKey||e.metaKey||e.altKey)return;
        e.preventDefault();if(!e.repeat||this.brakeKeyboard.has(e.code))this.brakeKeyboard.add(e.code);
        this.touch?.show(false);return;
      }
      if(nativeActionButton(e.target)&&BUTTON_ACTIVATION_KEYS.includes(e.code)){this.keys.delete(e.code);return;}
      // Leave browser and system shortcuts (Ctrl/Cmd/Alt combinations) to the browser.
      // Shift combinations still count, so Shift+W keeps the throttle and nitro both held.
      if(e.ctrlKey||e.metaKey||e.altKey)return;
      const binding=this.bindingFor(e.code);
      if(!this.enabled&&this.heldOver&&((binding&&DRIVING_ACTIONS.includes(binding))||ARROWS.includes(e.code))){e.preventDefault();this.keys.add(e.code);return;}
      if(!this.enabled && binding!=='pause') return;
      if(binding||ARROWS.includes(e.code)){e.preventDefault();this.keys.add(e.code);if(this.enabled)this.touch?.show(false);}
      if(binding && !e.repeat && !DRIVING_ACTIONS.includes(binding)) this.action(binding);
    },opts);
    window.addEventListener('keyup',e=>{
      this.keys.delete(e.code);this.brakeKeyboard.delete(e.code);
      // macOS does not send keyup for keys released while Command is held.
      if(e.code==='MetaLeft'||e.code==='MetaRight'){this.keys.clear();this.brakeKeyboard.clear();}
    },opts);
    // On a phone the window loses focus to a keyboard, a permission sheet or full screen while the game stays
    // in view and the fingers keep driving; only a hidden page pauses there. A laptop with a touch screen has other
    // windows to go to, so there the drive pauses however it was being driven.
    window.addEventListener('blur',()=>{this.clear();this.elsewhere=!(this.touch?.active&&isMobileDevice());if(document.hidden)this.lostFocus('hidden');else if(this.elsewhere)this.lostFocus('blur');},opts);
    window.addEventListener('pagehide',()=>{this.clear();this.lostFocus('hidden');},opts);
    // A context menu or a focused form control swallows the matching keyup.
    window.addEventListener('contextmenu',()=>this.clear(),opts);
    document.addEventListener('focusin',e=>{
      if(e.target!==button)this.brakeKeyboard.clear();
      if(inputTarget(e.target)||editableTarget(e.target))this.clear();
      else if(nativeActionButton(e.target)||e.target===button)for(const code of BUTTON_ACTIVATION_KEYS)this.keys.delete(code);
    },opts);
    document.addEventListener('visibilitychange',()=>{if(document.hidden){this.clear();this.lostFocus('hidden');}},opts);
  }
  private bindingFor(code:string):Action|undefined {
    const entries=Object.entries(this.settings.bindings) as [Action,string][];
    return entries.find(([,bound])=>bound===code)?.[0]??entries.find(([,bound])=>shiftTwin(bound)===code)?.[0];
  }
  /** The player is working in another window, or on another screen. */
  get away():boolean {return this.elsewhere;}
  /** The player answered here by some other way (a controller in a menu). */
  present(){this.elsewhere=false;}
  updateSettings(settings:Settings){this.settings=settings;this.clear();}
  /** `keepHeld`: the driver does not change hands, so the keys that are down stay down (a change of view). */
  setEnabled(value:boolean,keepHeld=false){this.enabled=value;this.heldOver=!value&&keepHeld;this.clear(keepHeld);}
  /** The car's current speed, so keyboard steering builds up a little more gently on the highway. */
  setSpeed(speedMps:number){this.speedMps=Number.isFinite(speedMps)?speedMps:0;}
  /** The car and how it is moving, so the input asks for a share of the front tyres' grip and the wheels follow the car's travel (keyboard-steering.ts). */
  setMotion(motion:SteeringMotion){
    const ok=[motion.speedMps,motion.lateralSpeedMps,motion.yawRate,motion.wheelbaseM,motion.maxSteerRad,motion.tyreGrip].every(Number.isFinite)&&[motion.frontWeightFraction,motion.corneringStiffnessNPerRad,motion.totalLoadN,motion.massKg].every(v=>v===undefined||Number.isFinite(v));
    this.motion=ok?{...motion,steeringHelp:motion.steeringHelp&&this.settings.steeringHelp}:null;
    this.setSpeed(ok?motion.speedMps:0);
  }
  clear(keepHeld=false){if(keepHeld)return;this.brakePointer=false;this.brakeKeyboard.clear();this.keys.clear();this.steering=0;this.fullHeldS=0;this.turnYawRate=0;}
  private padIndex=-1;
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
    const pad=connectedGamepad(this.padIndex);
    if(pad){
      this.padIndex=pad.index??-1;
      const raw=analogValue(pad.axes?.[0],-1,1),dz=this.settings.deadzone;
      const analog=Math.abs(raw)<=dz?0:Math.sign(raw)*(Math.abs(raw)-dz)/(1-dz);
      if(Math.abs(analog)>Math.abs(axis)){axis=stickResponse(analog)*(this.settings.invertSteering?-1:1);analogSteer=true;}
      throttle=Math.max(throttle,triggerValue(pad,7));brake=Math.max(brake,triggerValue(pad,6));nitro ||= !!pad.buttons?.[0]?.pressed;handbrake ||= !!pad.buttons?.[1]?.pressed;
      if(this.touch?.active&&(Math.abs(analog)>.3||pad.buttons?.some(b=>b?.pressed)))this.touch.show(false);
    }
    // Fingers: the steering pad answers as a thumbstick does, the arrow buttons as keys do.
    let hold=false;
    if(this.touch?.active){
      const t=this.touch.drive;hold=t.hold;
      if(axis===0)axis=(t.right?1:0)-(t.left?1:0);
      if(Math.abs(t.steer)>Math.abs(axis)){axis=stickResponse(t.steer);analogSteer=true;}
      throttle=Math.max(throttle,t.throttle);brake=Math.max(brake,t.brake);nitro ||= t.nitro;handbrake ||= t.handbrake;
    }
    // Steering input: a stick follows the thumb through a light filter. A key builds up in a short,
    // steady ramp (a little gentler at speed), returns quickly when let go, and pressing the other
    // key goes straight through the centre.
    const step=Number.isFinite(dt)&&dt>0?dt:0;
    if(analogSteer)this.steering=moveTowards(this.steering,axis,step/STICK_TRAVEL_SECONDS);
    else{
      if(axis!==0&&Math.sign(axis)!==Math.sign(this.steering))this.steering=0;
      this.steering=moveTowards(this.steering,axis,step/(axis===0?KEYBOARD_RETURN_SECONDS:keyboardRampSeconds(this.speedMps)));
    }
    // A key held at full input with the stability assist off goes on past the grip limit to full lock.
    this.fullHeldS=!analogSteer&&Math.abs(this.steering)>=1?this.fullHeldS+step:0;
    const motion=this.motion,helped=motion!==null&&motion.steeringHelp;
    const overLimit=helped&&motion.stability===false?Math.min(1,Math.max(0,(this.fullHeldS-OVER_LIMIT_AFTER_S)/OVER_LIMIT_BLEND_S)):0;
    // The input asks for a share of the front tyres' grip, and the wheels follow the car's travel
    // when it is let go (keyboard-steering.ts). With steering help off it drives the wheels directly.
    if(motion)this.turnYawRate+=(motion.yawRate-this.turnYawRate)*Math.min(1,step/TURN_YAW_SMOOTHING_S);
    const shaped=analogSteer?this.steering:keyboardShape(this.steering,this.speedMps);
    const steer=helped?steeringCommand(shaped,motion,overLimit,this.turnYawRate):this.steering;
    // Focus can disappear without blur when a control is removed from the DOM.
    if(this.brakeKeyboard.size&&document.activeElement?.id!=='hold-brake')this.brakeKeyboard.clear();
    if(this.brakePointer||this.brakeKeyboard.size||hold||this.held('brakeOnly'))return {throttle:0,brake:1,steer,nitro:false,handbrake:false,brakeOnly:true};
    return {throttle,brake,steer,nitro,handbrake};
  }
  dispose(){this.abort.abort();this.clear();}
}
