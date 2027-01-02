import '@babylonjs/core/Engines/AbstractEngine/abstractEngine.timeQuery';
import '@babylonjs/core/Engines/Extensions/engine.query';
import type {GameRenderer} from '../render/renderer';
import type {CampaignState} from '../race';
import type {Settings} from '../app/settings';
import type {FrameSample} from '../ui/speed-readout';
import {carriagewayLayout} from '../world/carriageway';
import {events} from './events';
import {stride} from './journal';

const key='tcr-record-v1';
/** Of the picture that F8 keeps: large enough to see what is wrong, about 60 KB. */
const MARK_WIDTH=800;
type Timers=GameRenderer['engine'] & {
  enableGPUTimingMeasurements?:boolean;
  gpuTimeInFrameForMainPass?:{counter:{current:number}};
  getInfo?:()=>unknown;
};
export class Recorder {
  active=false;
  lateral=0;
  width=0;
  private layout?:ReturnType<typeof carriagewayLayout>;
  private lastWidth=0;
  private lastPolice='';
  private lastView='';
  private lane(){
    if(!this.width)return 0;
    if(!this.layout||this.lastWidth!==this.width){
      this.lastWidth=this.width;
      this.layout=carriagewayLayout(this.width);
    }
    const l=this.layout;
    if(this.lateral>l.rightEdgeM||this.lateral<l.leftEdgeM)return 0;
    return Math.min(l.lanes,1+Math.floor((l.rightEdgeM-this.lateral)/l.laneWidthM));
  }
  private worker?:Worker;
  private badge?:HTMLElement;
  private rows=new Float64Array(0);
  private used=0;
  private previous=0;
  private pressed=0;
  private mark=false;
  private context='';
  private shaders=0;
  private engine?:Timers;
  private detach?:()=>void;
  private observer?:PerformanceObserver;
  private nextFlush=0;
  private volatile=false;
  private readonly eventSink=(name:string,value?:unknown)=>this.event(name,value);
  constructor(private signal:AbortSignal,private notify:(message:string)=>void){
    let enabled=false;
    try{enabled=localStorage.getItem(key)==='1';}catch{/* Private browsing. */}
    if(enabled||new URLSearchParams(location.search).get('diagnostics')==='log')this.toggle(true);
    document.addEventListener('keydown',e=>{
      if(!this.active||e.repeat)return;
      if(e.code==='F8'){e.preventDefault();this.mark=true;}
      else this.pressed=e.timeStamp;
    },{signal});
    window.addEventListener('error',e=>this.event('error',e.lineno),{signal});
    window.addEventListener('unhandledrejection',()=>this.event('rejection'),{signal});
    window.addEventListener('pagehide',()=>this.flush(),{signal});
    signal.addEventListener('abort',()=>{const worker=this.worker;try{this.stop();}finally{if(worker)this.retire(worker);}},{once:true});
  }
  markProblem(){
    if(this.active)this.mark=true
    else this.notify('Turn on recording in Settings to mark a problem.')
  }
  private retire(worker:Worker){
    if(this.worker!==worker)return;this.worker=undefined;worker.onmessage=worker.onerror=null;
    try{worker.terminate();}catch{/* The browser has already retired it. */}
  }
  /** Optional diagnostics must fail closed, never throw into driving or save actions. */
  private send(message:unknown):boolean{
    const worker=this.worker;if(!worker)return false;
    try{worker.postMessage(message);return true;}
    catch{this.retire(worker);this.stop(false);if(!this.signal.aborted)this.notify('Diagnostics worker unavailable.');return false;}
  }
  private open(){
    if(this.signal.aborted)return;
    if(this.worker)return this.worker;
    try{
      const worker=new Worker(new URL('./journal.worker.ts',import.meta.url),{type:'module',name:'diagnostics'});
      this.volatile=false;
      worker.onmessage=({data})=>{
        if(this.worker!==worker||this.signal.aborted)return;
        if(data==='volatile'){this.volatile=true;this.show();return;}
        const link=document.createElement('a');
        link.download='drive-diagnostics.json';
        link.href=URL.createObjectURL(data);
        link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      };
      worker.onerror=()=>{if(this.worker!==worker||this.signal.aborted)return;this.retire(worker);this.stop(false);this.notify('Diagnostics worker unavailable.');};
      return this.worker=worker;
    }catch{this.notify('Diagnostics worker unavailable.');}
  }
  private show(){
    if(this.badge)this.badge.textContent=this.volatile?'● REC · memory only':'● REC · F8';
  }
  toggle(on:boolean){
    if(this.signal.aborted||on===this.active)return;
    if(on&&!this.open())return;
    try{localStorage.setItem(key,on?'1':'0');}catch{this.notify('Recording choice lasts for this tab only.');}
    if(!on){this.stop();return;}
    this.active=true;
    this.rows=new Float64Array(256*stride);
    this.badge=document.createElement('aside');
    this.badge.style.cssText='position:fixed;right:0;top:0;z-index:9999;background:#240911dd;color:white;padding:1px 8px 2px;font:12px/14px monospace;pointer-events:none';
    this.show();document.body.append(this.badge);
    events.record=this.eventSink;
    this.event('start',{browser:navigator.userAgent,screen:[screen.width,screen.height,devicePixelRatio]});
    if(!this.active)return;
    if(typeof PerformanceObserver!=='undefined'){
      this.observer=new PerformanceObserver(list=>{
        for(const entry of list.getEntries() as PerformanceResourceTiming[]){
          if(entry.transferSize)this.event('transfer',[entry.transferSize,entry.duration,entry.responseStart-entry.startTime]);
        }
      });
      this.observer.observe({type:'resource'});
    }
  }
  private stop(flush=true){
    if(flush)this.flush();else this.used=0;this.active=false;this.badge?.remove();this.badge=undefined;this.observer?.disconnect();this.observer=undefined;
    this.detach?.();this.engine=undefined;this.detach=undefined;
    this.rows=new Float64Array(0);this.previous=this.pressed=0;this.mark=false;this.context='';this.nextFlush=this.shaders=0;
    if(events.record===this.eventSink)delete events.record;
  }
  event(event:string,value?:unknown){
    if(this.active)this.send({at:Date.now(),event,value});
  }
  /** `details`: what Show details in the pause menu says, where the drive stopped by itself. */
  pause(reason:string,details?:string){
    this.event('pause',reason);if(details)this.event('stop',details);this.flush();this.previous=this.pressed=0;this.mark=false;
  }
  private flush(){
    const used=this.used;this.used=0;return !used||this.send({rows:this.rows,used});
  }
  save(){if(this.flush()&&this.open())this.send('save');}
  private attach(r:GameRenderer){
    this.detach?.();
    const engine:Timers=this.engine=r.engine;
    const shader=engine.onBeforeShaderCompilationObservable.add(()=>this.shaders++);
    const timer=!!engine.getCaps().timerQuery;
    if(timer){
      if(r.api==='WebGPU')engine.enableGPUTimingMeasurements=true;
      else engine.captureGPUFrameTime(true);
    }
    this.detach=()=>{
      engine.onBeforeShaderCompilationObservable.remove(shader);
      if(timer&&!engine.isDisposed){
        if(r.api==='WebGPU')engine.enableGPUTimingMeasurements=false;
        else engine.captureGPUFrameTime(false);
      }
    };
    this.event('renderer',{api:r.api,adapter:engine.getInfo?.(),timer});
  }
  sample(t:FrameSample,r:GameRenderer,c:CampaignState,speed:number,settings:Settings,hz:number,release:string){
    if(!this.active)return;const begin=performance.now();
    if(this.engine!==r.engine)this.attach(r);
    if(!this.active)return;const e=this.engine!,now=Date.now(),a=this.rows;
    if(this.lastPolice!==c.pursuit.stage||this.lastView!==r.cameraMode){
      this.lastPolice=c.pursuit.stage;this.lastView=r.cameraMode;
      this.nextFlush=0;
    }
    if(now>=this.nextFlush){
      const context=JSON.stringify({release,settings,seed:c.seed,mode:c.mode,car:c.carId,season:c.season,weather:c.weather.kind,time:c.timeOfDay,view:r.cameraMode,police:c.pursuit.stage,size:[e.getRenderWidth(),e.getRenderHeight()]});
      if(context!==this.context){this.context=context;this.event('context',JSON.parse(context));}
      if(!this.active)return;this.nextFlush=now+1000;
      this.flush();if(!this.active)return;
    }
    let i=this.used;
    a[i++]=now;a[i++]=this.previous?t.atMs-this.previous:0;this.previous=t.atMs;
    a[i++]=c.progressM;a[i++]=speed;a[i++]=this.lateral;
    a[i++]=t.clockMs;a[i++]=t.updateMs;a[i++]=t.audioMs;a[i++]=t.drawMs;a[i++]=t.hudMs;
    a[i++]=e.getCaps().timerQuery?(e.getGPUFrameTimeCounter()?.current??0)/1e6:0;
    a[i++]=(e.gpuTimeInFrameForMainPass?.counter.current??0)/1e6;
    a[i++]=e._drawCalls.current;a[i++]=r.scene.getActiveIndices()/3;a[i++]=r.scene.getActiveMeshes().length;
    a[i++]=((performance as Performance & {memory?:{usedJSHeapSize:number}}).memory?.usedJSHeapSize??0)/1e6;
    a[i++]=this.pressed?begin-this.pressed:0;this.pressed=0;
    a[i++]=this.shaders;this.shaders=0;
    a[i++]=c.worldUtcMs/1000;a[i++]=c.traffic.agents.length;a[i++]=c.pursuit.heat;a[i++]=hz;
    a[i++]=performance.now()-begin;a[i++]=this.width;a[i++]=this.lane();
    this.used=i;
    if(this.mark||i===a.length)this.flush();
    if(this.mark){
      this.mark=false;
      const canvas=document.createElement('canvas');canvas.width=MARK_WIDTH;canvas.height=Math.round(MARK_WIDTH*r.canvas.height/Math.max(1,r.canvas.width));
      let image='';
      try{canvas.getContext('2d')?.drawImage(r.canvas,0,0,canvas.width,canvas.height);image=canvas.toDataURL('image/jpeg',.65);}catch{/* Keep the trace even if readback is blocked. */}
      if(this.send({at:now,event:'mark',metres:c.progressM,image}))this.notify('Moment marked.');
    }
  }
}
