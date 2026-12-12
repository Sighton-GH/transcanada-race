import type { Action, Settings } from './settings';
export interface DriveInput {throttle:number;brake:number;steer:number;nitro:boolean;handbrake:boolean;}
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
export class InputController {
  private keys=new Set<string>(); private steering=0; private enabled=false;
  private readonly abort=new AbortController();
  constructor(private settings:Settings,private readonly action:(action:Action)=>void,private readonly lostFocus:()=>void){
    const opts={signal:this.abort.signal};
    window.addEventListener('keydown',e=>{
      if(editableTarget(e.target)){this.clear();return;}
      if(inputTarget(e.target))return;
      const binding=(Object.entries(this.settings.bindings) as [Action,string][]).find(([,code])=>code===e.code)?.[0];
      if(!this.enabled && binding!=='pause') return;
      if(binding||['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)){e.preventDefault();this.keys.add(e.code);}
      if(binding && !e.repeat && !['throttle','brake','left','right','nitro'].includes(binding)) this.action(binding);
    },opts);
    window.addEventListener('keyup',e=>this.keys.delete(e.code),opts);
    window.addEventListener('blur',()=>{this.clear();this.lostFocus();},opts);
    document.addEventListener('visibilitychange',()=>{if(document.hidden){this.clear();this.lostFocus();}},opts);
  }
  updateSettings(settings:Settings){this.settings=settings;this.clear();}
  setEnabled(value:boolean){this.enabled=value;this.clear();}
  clear(){this.keys.clear();this.steering=0;}
  private connectedGamepad():Gamepad|null {
    try{
      const pads=navigator.getGamepads?.()??[];
      return pads.find(p=>p?.connected)??null;
    }catch{
      return null;
    }
  }
  sample(dt:number):DriveInput {
    if(!this.enabled) return {throttle:0,brake:0,steer:0,nitro:false,handbrake:false};
    const active=(action:Action,alternate='')=>this.keys.has(this.settings.bindings[action])||this.keys.has(alternate);
    let throttle=active('throttle','ArrowUp')?1:0,brake=active('brake','ArrowDown')?1:0;
    let axis=(active('right','ArrowRight')?1:0)-(active('left','ArrowLeft')?1:0);
    let nitro=active('nitro');
    const pad=this.connectedGamepad();
    if(pad){
      const raw=analogValue(pad.axes?.[0],-1,1),dz=this.settings.deadzone;
      const analog=Math.abs(raw)<=dz?0:Math.sign(raw)*(Math.abs(raw)-dz)/(1-dz);
      if(Math.abs(analog)>Math.abs(axis))axis=analog*(this.settings.invertSteering?-1:1);
      throttle=Math.max(throttle,analogValue(pad.buttons?.[7]?.value,0,1));brake=Math.max(brake,analogValue(pad.buttons?.[6]?.value,0,1));nitro ||= !!pad.buttons?.[0]?.pressed;
    }
    // Steering builds up gradually and returns to centre quickly.
    const rate=Math.abs(axis)>Math.abs(this.steering)&&Math.sign(axis)===Math.sign(this.steering||axis)?3.2:9;
    this.steering += (axis-this.steering)*Math.min(1,dt*rate);
    return {throttle,brake,steer:this.steering,nitro,handbrake:false};
  }
  dispose(){this.abort.abort();this.clear();}
}
