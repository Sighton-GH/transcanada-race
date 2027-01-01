import type {AbstractEngine} from '@babylonjs/core/Engines/abstractEngine';
import {Engine} from '@babylonjs/core/Engines/engine';

/** One frame in this many is timed on the graphics card. */
const EVERY=12;
/** A frame not finished after this long is not waited for: the frame rate itself tells that story. */
const LONGEST_MS=120;
/** Bound outstanding WebGPU completion promises even if a driver never settles them. */
const MAX_GPU_COMPLETIONS=2;

/**
 * How long a frame keeps the busier of processor and graphics card occupied. The frame rate cannot say it: at its
 * limit it is the same whether a frame took a tenth of the time there was or all of it. Auto quality needs to know
 * before it draws more (AdaptiveQuality). The processor's share is timed directly; the graphics card's is the time
 * from handing a frame over until the card reports it finished, watched on one frame in a dozen, never waited for.
 */
export class FrameLoad {
 private frames=0;private watching=false;private result:number|null=null;private gpuPending=0;
 constructor(private readonly done:(()=>Promise<unknown>)|null,private readonly gl:WebGL2RenderingContext|null,private readonly now:()=>number=()=>performance.now(),private readonly later:(task:()=>void,delayMs?:number)=>void=(task,delayMs)=>{setTimeout(task,delayMs??1);}){}
 /** A frame was handed over; its work on the page began at `startedMs`. */
 submitted(startedMs:number):void{
  if(this.watching||++this.frames%EVERY)return;
  const at=this.now(),cpuMs=Math.max(0,at-startedMs),finished=()=>{this.watching=false;this.result=Math.max(cpuMs,this.now()-at);};
  if(this.done){
   // No new measurement while two previous completion requests are still unresolved.
   // The auto-quality controller can use the actual frame rate until a slot frees.
   if(this.gpuPending>=MAX_GPU_COMPLETIONS)return;
   this.watching=true;this.gpuPending++;let active=true,settled=false;
   const finish=()=>{if(!active)return;active=false;finished();};
   const failed=()=>{if(!active)return;active=false;this.watching=false;};
   const release=()=>{if(settled)return false;settled=true;this.gpuPending--;return true;};
   // WebGPU's completion can stall (or survive a lost device). As with a GL fence,
   // count the wait as load and let new samples proceed; late results are obsolete.
   try{this.done().then(()=>{if(release())finish();},()=>{if(release())failed();});}catch{if(release())failed();return;}
   this.later(finish,LONGEST_MS);
   return;
  }
  const gl=this.gl,sync=gl?.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);if(!gl||!sync)return;
  this.watching=true;gl.flush();
  const look=()=>{
   if(gl.isContextLost()){this.watching=false;return;}
   const status=gl.clientWaitSync(sync,0,0),over=this.now()-at>LONGEST_MS;
   if(status===gl.TIMEOUT_EXPIRED&&!over){this.later(look);return;}
   gl.deleteSync(sync);if(status===gl.WAIT_FAILED)this.watching=false;else finished();
  };
  this.later(look);
 }
 /** The newest measurement, once. */
 take():number|null{const result=this.result;this.result=null;return result;}
}

interface GpuEngine {_device?:{queue?:{onSubmittedWorkDone?():Promise<unknown>}};_adapterInfo?:{vendor?:string;architecture?:string;device?:string;description?:string}}
/** WebGPU: settles when the graphics card has finished everything handed to it so far. */
export function gpuDone(engine:AbstractEngine):(()=>Promise<unknown>)|null{
 const queue=(engine as unknown as GpuEngine)._device?.queue;
 return queue?.onSubmittedWorkDone?()=>queue.onSubmittedWorkDone!():null;
}
/** The graphics card as the browser names it. */
export function deviceName(engine:AbstractEngine):string{
 try{
  if(engine instanceof Engine)return `WebGL ${engine.getGlInfo().renderer}`;
  const {vendor='',architecture='',device='',description=''}=(engine as unknown as GpuEngine)._adapterInfo??{};
  return `WebGPU ${vendor} ${architecture} ${device} ${description}`.trim();
 }catch{return 'unknown';}
}
export function deviceMemory():{cores?:number;memoryGb?:number}{
 if(typeof navigator==='undefined')return {};
 const {hardwareConcurrency,deviceMemory:memoryGb}=navigator as Navigator&{deviceMemory?:number};
 return {...(hardwareConcurrency?{cores:hardwareConcurrency}:{}),...(memoryGb?{memoryGb}:{})};
}
