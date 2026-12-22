import type {QualityName} from '../app/settings';
export interface QualityProfile {scale:number;shadows:number;trees:number;viewDistance:number;reflectionSize:number;particles:number;
  /** Far view (sky, clouds and distant mountains) resolution as a share of the screen; 0 draws no distant land. */
  farView:number;
  /** Far terrain grid step (1 = every ~440 m sample, 2 = every other); unused while farView is 0. */
  farTerrainStep:number;
  clouds:boolean;
  /** Post-processing: 0 none, 1 anti-aliasing and filmic grade, 2 plus bloom, 3 plus multisampling and finer bloom. */
  post:number;}
export const QUALITY:Record<Exclude<QualityName,'Auto'|'Custom'>,QualityProfile>={
  Minimum:{scale:0.7,shadows:0,trees:150,viewDistance:1800,reflectionSize:32,particles:80,farView:0,farTerrainStep:0,clouds:false,post:0},
  Low:{scale:0.85,shadows:1024,trees:300,viewDistance:2400,reflectionSize:64,particles:150,farView:0.5,farTerrainStep:3,clouds:true,post:0},
  Medium:{scale:1,shadows:2048,trees:600,viewDistance:3500,reflectionSize:64,particles:250,farView:0.6,farTerrainStep:2,clouds:true,post:1},
  High:{scale:1,shadows:2048,trees:1000,viewDistance:5000,reflectionSize:128,particles:450,farView:0.8,farTerrainStep:1,clouds:true,post:2},
  Ultra:{scale:1,shadows:2048,trees:1400,viewDistance:6500,reflectionSize:128,particles:650,farView:1,farTerrainStep:1,clouds:true,post:3},
  Extreme:{scale:1.2,shadows:4096,trees:1800,viewDistance:8000,reflectionSize:256,particles:850,farView:1,farTerrainStep:1,clouds:true,post:3},
};
/** Device pixels drawn per CSS pixel at scale 1: high-density screens get their own pixels up to this ratio. */
export const MAX_PIXEL_RATIO=2;
export function hardwareScaling(devicePixelRatio:number|undefined,scale:number):number{return 1/(Math.min(devicePixelRatio||1,MAX_PIXEL_RATIO)*scale);}

export const ADAPTIVE_MIN_SCALE=0.75;
/**
 * Auto's resolution. It starts sharp (every pixel of the screen) and gives resolution up only while
 * that buys frame time: when the processor is what limits the frame rate, a blurrier picture is no
 * faster, so the step is taken back. A step down is tried upward again later, less and less often
 * when it keeps failing. Changes cosmetic resolution only; simulation is never modified.
 */
export class AdaptiveQuality {
  private samples:number[]=[];private lastChange=0;scale=1;
  /** Typical frame time before the last step down, while it is being judged. */
  private before:number|null=null;private holdUntil=0;private retryAfter=20;private raised=false;
  sample(frameMs:number,nowS:number,targetFps=60):number{
    // A slow rendered frame remains evidence that cosmetic work needs reducing.
    // Clock suspension is handled independently; do not discard the worst devices.
    if(!Number.isFinite(frameMs)||frameMs<=0||frameMs>10000)return this.scale;
    this.samples.push(frameMs);if(this.samples.length>90)this.samples.shift();
    if(this.samples.length<60||nowS-this.lastChange<3)return this.scale;
    // The typical frame decides; a single hitch (a shader, a new road tile) is not a reason to blur the picture.
    const sorted=[...this.samples].sort((a,b)=>a-b),typical=sorted[Math.floor(sorted.length*0.6)]!;
    const budget=1000/Math.max(30,targetFps||60);
    if(this.before!==null){
      const helped=typical<this.before*0.94;this.before=null;
      if(!helped){this.holdUntil=nowS+60;return this.change(this.scale+0.1,nowS);}
    }
    if(typical>budget*1.25&&this.scale>ADAPTIVE_MIN_SCALE&&nowS>=this.holdUntil){
      if(this.raised){this.retryAfter=Math.min(300,this.retryAfter*2);this.raised=false;}
      this.before=typical;return this.change(this.scale-0.1,nowS);
    }
    if(typical<budget*1.1&&this.scale<1&&nowS-this.lastChange>=this.retryAfter){this.raised=true;return this.change(this.scale+0.1,nowS);}
    return this.scale;
  }
  private change(scale:number,nowS:number):number{
    this.scale=Math.round(Math.min(1,Math.max(ADAPTIVE_MIN_SCALE,scale))*100)/100;this.lastChange=nowS;this.samples=[];return this.scale;
  }
}
export function profileFor(name:QualityName):QualityProfile{return {...QUALITY[name==='Auto'||name==='Custom'?'Medium':name]};}
