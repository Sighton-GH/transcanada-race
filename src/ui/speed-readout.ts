/**
 * A small readout of where each frame's time goes, for judging speed on a real computer. Open the game
 * with `?diagnostics=speed`. It reads the existing diagnostics twice a second and changes nothing.
 */
export interface FrameSample {atMs:number;mode:string;clockMs:number;updateMs:number;audioMs:number;drawMs:number;hudMs:number;totalMs:number}
export interface SpeedDiagnostics {
 mode:string;frameTrace:readonly FrameSample[];physicalRivals?:readonly string[];traffic?:number;
 render?:{api:string;width:number;height:number;scale:number;drawCalls:number;activeMeshes:number;autoTier:number|null;upscaling?:boolean}|undefined;
}
export type Limit='processor'|'graphics card'|'frame rate limit'|'none';
/** The frame rate the game aims for now, and whether the frame rate limit in Settings holds it there (src/app/frame-pace.ts). */
export interface PaceTarget {fps:number;limited:boolean}
export interface SpeedSummary {
 frames:number;fps:number;frameMs:number;slowFrameMs:number;
 /** Processor time per drawn frame: driving (physics, rivals, traffic), preparing the picture, and the rest (sound, dials). */
 drivingMs:number;pictureMs:number;otherMs:number;limit:Limit;
}
/** Samples kept: about ten seconds at 60 frames a second. */
export const KEPT_FRAMES=600;
const sorted=(values:readonly number[])=>[...values].sort((a,b)=>a-b);
const at=(values:readonly number[],share:number)=>values.length?values[Math.min(values.length-1,Math.floor(values.length*share))]!:0;

/** Adds the frames not seen yet. The trace holds only the last 64, so it is read often and kept here. */
export function keepFrames(kept:FrameSample[],trace:readonly FrameSample[]):FrameSample[]{
 const last=kept.at(-1)?.atMs??-Infinity,next=[...kept,...trace.filter(frame=>frame.atMs>last&&frame.mode==='driving')];
 return next.slice(-KEPT_FRAMES);
}
/**
 * What the frames say. Animation callbacks that drew nothing (a frame rate cap, or the graphics card still
 * busy) add their time to the next drawn frame.
 */
export function summariseSpeed(frames:readonly FrameSample[],target:PaceTarget={fps:60,limited:false}):SpeedSummary|null{
 const gaps:number[]=[],driving:number[]=[],picture:number[]=[],other:number[]=[];
 let previous:number|null=null,d=0,p=0,o=0;
 for(const frame of frames){
  d+=frame.clockMs;p+=frame.updateMs+frame.drawMs;o+=frame.audioMs+frame.hudMs;
  if(frame.drawMs<.2)continue;
  // A gap of a second is a pause, not a frame.
  if(previous!==null&&frame.atMs-previous<1000){gaps.push(frame.atMs-previous);driving.push(d);picture.push(p);other.push(o);}
  previous=frame.atMs;d=p=o=0;
 }
 if(gaps.length<30)return null;
 const order=sorted(gaps),frameMs=at(order,.5),drivingMs=at(sorted(driving),.5),pictureMs=at(sorted(picture),.5),otherMs=at(sorted(other),.5);
 const wanted=1000/Math.max(30,target.fps||60),busy=drivingMs+pictureMs+otherMs;
 const limit:Limit=frameMs<=wanted*1.15?target.limited?'frame rate limit':'none':busy>=frameMs*.7?'processor':'graphics card';
 return {frames:gaps.length,fps:1000/frameMs,frameMs,slowFrameMs:at(order,.99),drivingMs,pictureMs,otherMs,limit};
}
export function speedLines(summary:SpeedSummary|null,diagnostics:SpeedDiagnostics):string[]{
 if(!summary)return ['Start driving to measure speed.'];
 const ms=(value:number)=>`${value.toFixed(1)} ms`,r=diagnostics.render;
 return [`${summary.fps.toFixed(0)} frames a second (${ms(summary.frameMs)}, slowest 1 in 100: ${ms(summary.slowFrameMs)})`,
  `Held back by: ${summary.limit==='none'?'nothing, at full speed':'the '+summary.limit+(summary.limit==='frame rate limit'?' in Settings':'')}`,
  `Processor: driving ${ms(summary.drivingMs)}, picture ${ms(summary.pictureMs)}, other ${ms(summary.otherMs)}`,
  ...(r?[`Picture: ${r.width} x ${r.height}, scale ${r.scale}${r.upscaling?' with FSR':''}${r.autoTier===null?'':`, Auto step ${r.autoTier}`}`,`${r.api}, ${r.drawCalls} draws, ${r.activeMeshes} meshes in view`]:[]),
  `Cars near you: ${diagnostics.physicalRivals?.length??0} rivals, ${diagnostics.traffic??0} in traffic`];
}
/** Corners of the window for the readout, best first. */
const CORNERS=[{left:'12px',top:'12px'},{right:'12px',top:'12px'},{right:'12px',bottom:'12px'},{left:'12px',bottom:'12px'}] as const;
/** Puts the readout into the first corner where it covers no menu or dialog, and hides it while there is none. */
function keepClear(box:HTMLElement):void{
 const covered=[...document.querySelectorAll('.dialog,.main-menu>*')].map(e=>e.getBoundingClientRect()).filter(r=>r.width>0&&r.height>0);
 for(const corner of CORNERS){
  Object.assign(box.style,{left:'auto',right:'auto',top:'auto',bottom:'auto',visibility:'visible'},corner);
  const b=box.getBoundingClientRect();if(!covered.some(r=>r.left<b.right&&r.right>b.left&&r.top<b.bottom&&r.bottom>b.top))return;
 }
 box.style.visibility='hidden';
}
/** Shows the readout in the corner until the page closes. Returns a function that takes it away. */
export function showSpeedReadout(read:()=>SpeedDiagnostics|undefined,target:()=>PaceTarget=()=>({fps:60,limited:false})):()=>void{
 const box=document.createElement('aside'),text=document.createElement('pre'),copy=document.createElement('button');
 box.id='speed-readout';box.setAttribute('aria-label','Speed readout');
 box.style.cssText='position:fixed;left:12px;top:12px;z-index:1000;padding:10px 12px;border-radius:8px;background:#0c171de0;color:#e6ede5;font:12px/1.5 ui-monospace,monospace';
 text.style.cssText='margin:0 0 6px;white-space:pre-wrap;font:inherit';copy.type='button';copy.textContent='Copy';
 box.append(text,copy);document.body.append(box);
 let kept:FrameSample[]=[];
 const refresh=()=>{const diagnostics=read();if(!diagnostics)return;kept=keepFrames(kept,diagnostics.frameTrace);text.textContent=[...speedLines(summariseSpeed(kept,target()),diagnostics),'144 Hz CPU budget (ms): simulation 2, update 1, draw 2.5, audio + HUD 0.5, logging 0.2 = 6.2','Parallel GPU budget: 6.2 ms'].join('\n');keepClear(box);};
 copy.addEventListener('click',()=>void navigator.clipboard?.writeText(text.textContent??'').then(()=>{copy.textContent='Copied';},()=>{copy.textContent='Select the text to copy it';}));
 refresh();const timer=setInterval(refresh,500);
 return()=>{clearInterval(timer);box.remove();};
}
