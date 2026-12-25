import type {AbstractEngine} from '@babylonjs/core/Engines/abstractEngine';

/**
 * Notices when the computer runs short of memory, so that Auto quality can draw less before the browser has to stop the page.
 * A page can't ask how much memory is free. What it can see: how much its own scripts hold against what the browser allows them
 * (Chrome and Edge), how much the computer has in all (in rough steps, 8 GB at most), and a graphics card that ran out.
 */
const EVERY_S=5;
/** After giving something up, wait this long for it to be freed before giving up more. */
const SETTLE_S=40;
/** Scripts may fill this much of what the browser allows them, and this much of the computer's memory. */
const SHARE_OF_LIMIT=.7,SHARE_OF_COMPUTER=.2;
export interface ScriptMemory {readonly usedBytes:number;readonly limitBytes:number}
export function scriptMemory():ScriptMemory|null{
 const m=(globalThis.performance as {memory?:{usedJSHeapSize?:number;jsHeapSizeLimit?:number}}|undefined)?.memory;
 return m?.usedJSHeapSize&&m.jsHeapSizeLimit?{usedBytes:m.usedJSHeapSize,limitBytes:m.jsHeapSizeLimit}:null;
}
/** The most bytes the scripts may hold here before Auto draws less. */
export function memoryAllowance(limitBytes:number,computerGb?:number):number{
 return Math.min(limitBytes*SHARE_OF_LIMIT,computerGb?computerGb*1024**3*SHARE_OF_COMPUTER:Infinity);
}
export class MemoryWatch {
 private cardFull=false;private lookedAtS=-Infinity;private relievedAtS=-Infinity;private over=0;
 constructor(private readonly computerGb:number|undefined,private readonly read:()=>ScriptMemory|null=scriptMemory){}
 /** The graphics card refused something for want of memory, or dropped the page's drawings. */
 cardRanOut():void{this.cardFull=true;}
 /** Ask once a frame: true when something should be given up now. */
 short(nowS:number):boolean{
  if(nowS-this.relievedAtS<SETTLE_S){this.cardFull=false;return false;}
  if(this.cardFull){this.cardFull=false;this.over=0;this.relievedAtS=nowS;return true;}
  if(nowS-this.lookedAtS<EVERY_S)return false;this.lookedAtS=nowS;
  const m=this.read();
  // Rubbish not yet collected counts as held: only a figure that stays high says anything.
  this.over=m&&m.usedBytes>memoryAllowance(m.limitBytes,this.computerGb)?this.over+1:0;
  if(this.over<4)return false;this.over=0;this.relievedAtS=nowS;return true;
 }
}
interface GpuDevice {addEventListener?(kind:'uncapturederror',heard:(event:{error?:{constructor?:{name?:string}}})=>void):void}
/** Tells `watch` when this engine's graphics card runs out. */
export function watchGraphicsMemory(engine:AbstractEngine,watch:MemoryWatch):void{
 engine.onContextLostObservable?.add(()=>watch.cardRanOut());
 (engine as unknown as {_device?:GpuDevice})._device?.addEventListener?.('uncapturederror',event=>{if(event.error?.constructor?.name==='GPUOutOfMemoryError')watch.cardRanOut();});
}
interface PictureEngine {createImageBitmap?(image:ImageBitmapSource,options?:ImageBitmapOptions):Promise<ImageBitmap>}
/**
 * With WebGPU a picture is decoded into ordinary memory (48 MB for the largest) and copied to the graphics card as soon as it is
 * there. Babylon then leaves the decoded copy for the browser to find, which can take minutes: this lets go of it at once.
 */
export function freeDecodedPictures(engine:AbstractEngine,later:(task:()=>void)=>void=task=>{setTimeout(task,2000);}):void{
 const own=engine as unknown as PictureEngine,make=own.createImageBitmap?.bind(engine);if(!make)return;
 own.createImageBitmap=async(image,options)=>{const picture=await make(image,options);later(()=>picture.close?.());return picture;};
}
