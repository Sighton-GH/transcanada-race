import type { Action, Settings } from './settings';
export interface DriveInput {throttle:number;brake:number;steer:number;nitro:boolean;handbrake:boolean;}
export class InputController {
  private keys=new Set<string>(); private steering=0; private enabled=false;
  private readonly abort=new AbortController();
  constructor(private settings:Settings,private readonly action:(action:Action)=>void,private readonly lostFocus:()=>void){
    const opts={signal:this.abort.signal};
    window.addEventListener('keydown',e=>{
      const target=e.target as HTMLElement|null;
      if(target?.matches('input,select,textarea,[contenteditable=true]')) return;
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
  sample(dt:number):DriveInput {
    if(!this.enabled) return {throttle:0,brake:0,steer:0,nitro:false,handbrake:false};
    const active=(action:Action,alternate='')=>this.keys.has(this.settings.bindings[action])||this.keys.has(alternate);
    let throttle=active('throttle','ArrowUp')?1:0,brake=active('brake','ArrowDown')?1:0;
    let axis=(active('right','ArrowRight')?1:0)-(active('left','ArrowLeft')?1:0);
    let nitro=active('nitro');
    const pad=navigator.getGamepads?.().find(p=>p?.connected);
    if(pad){
      const raw=pad.axes[0]??0,dz=this.settings.deadzone;
      const analog=Math.abs(raw)<=dz?0:Math.sign(raw)*(Math.abs(raw)-dz)/(1-dz);
      if(Math.abs(analog)>Math.abs(axis))axis=analog*(this.settings.invertSteering?-1:1);
      throttle=Math.max(throttle,pad.buttons[7]?.value??0);brake=Math.max(brake,pad.buttons[6]?.value??0);nitro ||= !!pad.buttons[0]?.pressed;
    }
    this.steering += (axis-this.steering)*Math.min(1,dt*8);
    return {throttle,brake,steer:this.steering,nitro,handbrake:false};
  }
  dispose(){this.abort.abort();this.clear();}
}
