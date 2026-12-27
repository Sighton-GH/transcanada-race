/**
 * On-screen driving controls for phones, tablets and touch laptops (G08). They only fill in a
 * TouchDrive that InputController.sample() reads beside the keys and the gamepad, so touch goes
 * through the same steering, direction, assist and physics steps as every other input.
 *
 * Every finger is tracked by its pointer id: one steers while others hold the gas, nitro or
 * handbrake. A finger may slide from one pedal to the next. Lifting, a cancelled touch, a lost
 * capture and "no fingers left on the screen" all let go, so no input can stay held.
 */
import {trials} from '../trials/pack-1'
import type {Action,Settings} from './settings';

/** What the fingers ask for now. `steer` is the pad's analog position (-1..1, before the response curve). */
export interface TouchDrive {steer:number;left:boolean;right:boolean;throttle:number;brake:number;nitro:boolean;handbrake:boolean;hold:boolean;}
export const idleTouch=():TouchDrive=>({steer:0,left:false,right:false,throttle:0,brake:0,nitro:false,handbrake:false,hold:false});

/** Finger travel (CSS px) from the centre of the pad to full steering, at sensitivity 1. */
export const STEER_TRAVEL_PX=72;
/** Travel around the start point that does not steer yet, so resting a thumb keeps the car straight. */
export const STEER_DEADZONE_PX=4;
/** Pad position for a finger `dx` px from its centre. */
export function steerFromTravel(dx:number,sensitivity=1):number {
  if(!Number.isFinite(dx))return 0;
  const range=STEER_TRAVEL_PX/Math.min(2,Math.max(.5,sensitivity||1)),x=Math.max(0,Math.abs(dx)-STEER_DEADZONE_PX)/(range-STEER_DEADZONE_PX);
  return Math.sign(dx)*Math.min(1,x);
}
/** Pedal travel: full over the upper part, easing off as the thumb slides to the bottom edge (`fromTop` 0..1). */
export function pedalFromPosition(fromTop:number,least:number):number {
  if(!Number.isFinite(fromTop))return 1;
  const y=Math.min(1,Math.max(0,fromTop));
  return y<=.6?1:1-(y-.6)/.4*(1-least);
}
/** The brake pedal's lightest press still selects reverse at a stop (drive-direction.ts wants more than half). */
export const LEAST_PEDAL={throttle:.3,brake:.55} as const;

type Hold='stop'|'steer'|'left'|'right'|'throttle'|'brake'|'nitro'|'handbrake';
type Group='stop'|'steer'|'arrows'|'pedals';
interface Finger {hold:Hold;group:Group;centreX:number;value:number;target:HTMLElement;touch:boolean;}
const GROUP:Record<Hold,Group>={stop:'stop',steer:'steer',left:'arrows',right:'arrows',throttle:'pedals',brake:'pedals',nitro:'pedals',handbrake:'pedals'};
export type TouchCommand=Exclude<Action,'throttle'|'brake'|'left'|'right'|'nitro'|'handbrake'|'brakeOnly'>|'station-service'|'fullscreen';
export interface TouchHandlers {mark?():void;command(command:TouchCommand):void;settings():Settings;/** Cruise control is on: + and − set its speed, not the limiter's. */cruising?():boolean;/** The autopilot is driving: they set its speed. */watching?():boolean;}

const icon=(path:string)=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICONS={
  camera:icon('<path d="M3 8h4l2-3h6l2 3h4v11H3Z"/><circle cx="12" cy="13" r="3.5"/>'),
  reset:icon('<path d="M4 12a8 8 0 1 0 3-6.2M4 4v5h5"/>'),
  more:icon('<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>'),
  pause:icon('<path d="M8 5v14M16 5v14"/>'),
  left:icon('<path d="M15 4 7 12l8 8"/>'),right:icon('<path d="m9 4 8 8-8 8"/>'),
};
const MORE:readonly [TouchCommand|'hold',string,boolean?][]=[
  ['autopilot','Autopilot'],['service','Support truck'],['repair','Repair'],['station-service','Station fill'],
  ['cruise','Cruise'],['limiter','Speed limiter',true],['targetDown','Limit −10',true],['targetUp','Limit +10',true],
  ['hold','Hold brake'],['performance','Performance'],['photo','Photo'],['fullscreen','Full screen'],
];
const markup=()=>`<div class="touch-sheet" id="touch-more" role="group" aria-label="More driving actions" hidden>${trials.phone==='now'?'':'<div id="touch-wallet"></div><button type="button" data-mark>Mark problem</button>'}${MORE.map(([id,label])=>`<button type="button" data-touch="${id}">${label}</button>`).join('')}</div>
 <div class="touch-top">${trials.phone==='now'?'':'<button type="button" data-hold="stop" aria-label="Brake without reversing">STOP</button>'}<button type="button" data-touch="reset" aria-label="Back on the road">${ICONS.reset}</button><button type="button" data-touch="camera" aria-label="Change camera">${ICONS.camera}</button><button type="button" data-touch="more" aria-label="More actions" aria-expanded="false" aria-controls="touch-more">${ICONS.more}</button><button type="button" data-touch="pause" aria-label="Pause">${ICONS.pause}</button></div>
 <button type="button" class="touch-take-control" data-touch="autopilot">Take control</button>
 <div class="touch-gears"><button type="button" data-touch="gearDown" aria-label="Shift down">−<small>GEAR</small></button><button type="button" data-touch="gearUp" aria-label="Shift up">+<small>GEAR</small></button></div>
 <div class="touch-steer" data-hold="steer" role="group" aria-label="Steering pad: slide left or right"><span class="touch-track">${ICONS.left}<i></i>${ICONS.right}</span><span class="touch-knob"></span></div>
 <div class="touch-arrows"><div data-hold="left" role="button" aria-label="Steer left">${ICONS.left}</div><div data-hold="right" role="button" aria-label="Steer right">${ICONS.right}</div></div>
 <div class="touch-pedals"><div class="touch-handbrake" data-hold="handbrake" role="button" aria-label="Handbrake">HAND<br>BRAKE</div><div class="touch-nitro" data-hold="nitro" role="button" aria-label="Nitro, with full gas">NITRO</div><div class="touch-brake" data-hold="brake" role="button" aria-label="Brake; hold when stopped to reverse">BRAKE<small>hold: reverse</small></div><div class="touch-gas" data-hold="throttle" role="button" aria-label="Accelerate">GAS</div></div>`;

export class TouchControls {
  readonly element:HTMLElement;
  private readonly fingers=new Map<number,Finger>();
  private readonly abort=new AbortController();
  private holdBrake=false;private shown=false;private sensitivity=1;
  private readonly knob:HTMLElement;private readonly sheet:HTMLElement;private readonly moreButton:HTMLElement;
  constructor(private readonly hud:HTMLElement,private readonly handlers:TouchHandlers,startShown=false){
    const el=document.createElement('div');el.className='touch-controls';el.id='touch-controls';el.innerHTML=markup();hud.append(el);
    this.element=el;this.knob=el.querySelector('.touch-knob')!;this.sheet=el.querySelector('.touch-sheet')!;this.moreButton=el.querySelector('[data-touch="more"]')!;
    const opts={signal:this.abort.signal};
    el.addEventListener('pointerdown',e=>this.down(e),opts);
    window.addEventListener('pointermove',e=>this.move(e),opts);
    for(const type of ['pointerup','pointercancel'] as const)window.addEventListener(type,e=>this.lift(e.pointerId),opts);
    el.addEventListener('lostpointercapture',e=>this.lift((e as PointerEvent).pointerId),opts);
    // Some browsers drop a pointerup (a system gesture, an alert). Once no finger is left, nothing is held.
    for(const type of ['touchend','touchcancel'] as const)window.addEventListener(type,e=>{if(e.touches.length===0)this.liftTouches();},{...opts,passive:true});
    // Over the controls the browser must not scroll, zoom, select, open a callout or make up mouse events.
    el.addEventListener('touchstart',e=>{if((e.target as Element).closest('[data-hold]'))e.preventDefault();},{...opts,passive:false});
    hud.addEventListener('contextmenu',e=>{if(this.shown)e.preventDefault();},opts);
    for(const type of ['gesturestart','dblclick'])hud.addEventListener(type,e=>{if(this.shown)e.preventDefault();},{...opts,passive:false});
    el.addEventListener('click',e=>{
      if((e.target as Element).closest('[data-mark]')){this.handlers.mark?.();this.setSheet(false);return}
      const button=(e.target as Element).closest<HTMLElement>('[data-touch]');if(!button)return;
      button.blur();const command=button.dataset.touch as TouchCommand|'hold'|'more';
      if(command==='more'){this.setSheet(this.sheet.hidden);return;}
      if(command==='hold'){this.holdBrake=!this.holdBrake;this.present();this.setSheet(false);return;}
      if(!MORE.some(([id,,stays])=>id===command&&stays))this.setSheet(false);
      this.handlers.command(command);
    },opts);
    // The controls come with the first touch anywhere and go when a key or gamepad drives (deviceUsed).
    window.addEventListener('pointerdown',e=>{
      if(e.pointerType==='touch')this.show(true);
      if(!this.sheet.hidden&&!(e.target instanceof Element&&e.target.closest('.touch-sheet,[data-touch="more"]')))this.setSheet(false);
    },{...opts,capture:true});
    window.addEventListener('orientationchange',()=>this.release(),opts);
    this.configure(handlers.settings());this.show(startShown);
  }
  get active():boolean{return this.shown;}
  /** The fingers' input now; what a drive step reads. */
  get drive():TouchDrive{
    const out=idleTouch();if(!this.shown)return out;
    for(const f of this.fingers.values())switch(f.hold){
      case 'stop':out.hold=true;break;
      case 'steer':out.steer=f.value;break;
      case 'throttle':out.throttle=Math.max(out.throttle,f.value);break;
      case 'brake':out.brake=Math.max(out.brake,f.value);break;
      // Nitro does nothing without the gas, and one thumb cannot hold both.
      case 'nitro':out.nitro=true;out.throttle=1;break;
      default:out[f.hold]=true;
    }
    out.hold=out.hold||this.holdBrake;return out;
  }
  configure(settings:Settings):void{
    this.sensitivity=settings.touchSensitivity;
    this.element.classList.toggle('steer-buttons',settings.touchSteering==='buttons');
    this.element.classList.toggle('manual-gears',!settings.automatic);
    this.release();
  }
  /** Show or hide the controls and the touch layout (`html.touch`). */
  show(on:boolean):void{
    if(on===this.shown)return;this.shown=on;
    document.documentElement.classList.toggle('touch',on);if(!on)this.release();
  }
  /** Let go of everything: the drive paused, the autopilot took over, or the screen turned. */
  release():void{this.fingers.clear();this.holdBrake=false;this.setSheet(false);this.present();}
  dispose():void{this.abort.abort();this.release();this.show(false);this.element.remove();}
  private setSheet(open:boolean):void{
    this.sheet.hidden=!open;this.moreButton.setAttribute('aria-expanded',String(open));
    if(!open)return;
    const what=this.handlers.watching?.()?'Autopilot':this.handlers.cruising?.()?'Cruise':'Limit';
    this.sheet.querySelector('[data-touch="targetDown"]')!.textContent=`${what} −10`;this.sheet.querySelector('[data-touch="targetUp"]')!.textContent=`${what} +10`;
    // The HUD keeps the repair price; the button shows the same words.
    const price=this.hud.querySelector('#repair-text')?.textContent;if(price)this.sheet.querySelector('[data-touch="repair"]')!.textContent=price;
  }
  private down(e:PointerEvent):void{
    const target=(e.target as Element).closest<HTMLElement>('[data-hold]');if(!target||e.pointerType==='mouse'&&e.button!==0)return;
    e.preventDefault();
    const hold=target.dataset.hold as Hold;
    try{target.setPointerCapture?.(e.pointerId);}catch{/* the pointer has already gone; window events still end it */}
    // One finger steers: a second one on the pad takes over from the first.
    if(hold==='steer')for(const [id,f] of this.fingers)if(f.hold==='steer')this.fingers.delete(id);
    this.pedalLetsGo(hold);
    this.fingers.set(e.pointerId,{hold,group:GROUP[hold],centreX:e.clientX,value:this.pressed(hold,target,e.clientY),target,touch:e.pointerType!=='mouse'});
    this.present();
  }
  /** A thumb put on, or slid onto, a driving pedal ends the held brake. */
  private pedalLetsGo(hold:Hold):void{if(hold==='throttle'||hold==='brake'||hold==='nitro')this.holdBrake=false;}
  private pressed(hold:Hold,target:HTMLElement,y:number):number{
    if(hold==='steer')return 0;
    if(hold!=='throttle'&&hold!=='brake')return 1;
    const box=target.getBoundingClientRect();return box.height>0?pedalFromPosition((y-box.top)/box.height,LEAST_PEDAL[hold]):1;
  }
  private move(e:PointerEvent):void{
    const f=this.fingers.get(e.pointerId);if(!f)return;
    if(e.pointerType==='mouse'&&e.buttons===0){this.lift(e.pointerId);return;}
    if(f.hold==='steer'){
      const range=STEER_TRAVEL_PX/this.sensitivity,dx=e.clientX-f.centreX;
      // Past full travel the centre comes along, so turning back answers at once.
      if(Math.abs(dx)>range)f.centreX=e.clientX-Math.sign(dx)*range;
      f.value=steerFromTravel(e.clientX-f.centreX,this.sensitivity);
    }else{
      const next=this.under(f,e.clientX,e.clientY);
      if(next){f.target=next;f.hold=next.dataset.hold as Hold;this.pedalLetsGo(f.hold);}
      f.value=this.pressed(f.hold,f.target,e.clientY);
    }
    this.present();
  }
  /** The neighbouring pedal or arrow a sliding thumb has reached; between two, it keeps the one it had. */
  private under(f:Finger,x:number,y:number):HTMLElement|null{
    const inside=(el:HTMLElement)=>{const b=el.getBoundingClientRect();return x>=b.left&&x<=b.right&&y>=b.top&&y<=b.bottom;};
    if(inside(f.target))return null;
    for(const el of this.element.querySelectorAll<HTMLElement>('[data-hold]'))if(el!==f.target&&GROUP[el.dataset.hold as Hold]===f.group&&inside(el))return el;
    return null;
  }
  private lift(id:number):void{if(this.fingers.delete(id))this.present();}
  private liftTouches():void{let changed=false;for(const [id,f] of this.fingers)if(f.touch){this.fingers.delete(id);changed=true;}if(changed)this.present();}
  private present():void{
    const held=new Set([...this.fingers.values()].map(f=>f.target));
    for(const el of this.element.querySelectorAll<HTMLElement>('[data-hold]'))el.classList.toggle('held',held.has(el));
    const steer=[...this.fingers.values()].find(f=>f.hold==='steer');
    this.knob.style.transform=`translateX(${((steer?.value??0)*STEER_TRAVEL_PX).toFixed(1)}px)`;
    this.element.querySelector('[data-touch="hold"]')!.setAttribute('aria-pressed',String(this.holdBrake));
    this.element.classList.toggle('brake-held',this.holdBrake);
  }
}
