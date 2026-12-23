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
/** The cap on phones and tablets: a 3x phone screen drawn at 2x is four times the pixels of its CSS size, on a small GPU that also shares memory with the page. */
export const MOBILE_PIXEL_RATIO=1.5;
export function hardwareScaling(devicePixelRatio:number|undefined,scale:number,maxRatio=MAX_PIXEL_RATIO):number{return 1/(Math.min(devicePixelRatio||1,maxRatio)*scale);}
/**
 * Vertical field of view (radians) for a chosen one. The camera's angle is vertical, so a phone held
 * upright would see a slot 30 degrees wide and no bend until it was in it: a tall screen opens the
 * angle until the view is at least this wide. Screens wider than tall are unchanged.
 */
export const PORTRAIT_MIN_WIDTH_DEG=46;
export function verticalFov(fovDegrees:number,aspect:number):number{
 const chosen=fovDegrees*Math.PI/180;if(!(aspect>0)||aspect>=1)return chosen;
 return Math.max(chosen,Math.min(100*Math.PI/180,2*Math.atan(Math.tan(PORTRAIT_MIN_WIDTH_DEG*Math.PI/360)/aspect)));
}

export const ADAPTIVE_MIN_SCALE=0.75;
/**
 * Auto's lowest resolution scale. On a high-density screen (drawn at up to MAX_PIXEL_RATIO device
 * pixels per CSS pixel) it may go down to one device pixel per CSS pixel, which is still as sharp
 * as an ordinary screen, rather than stopping at 0.75 of a 2x screen (2.25 times the pixels).
 */
export function adaptiveFloor(devicePixelRatio:number|undefined,maxRatio=MAX_PIXEL_RATIO):number{
 const ratio=Math.min(Math.max(1,devicePixelRatio||1),maxRatio);return Math.round(Math.min(ADAPTIVE_MIN_SCALE,1/ratio)*100)/100;
}
/**
 * Auto's feature steps, from the Medium profile down. A computer that is still too slow at the
 * lowest resolution gives up, in order: the anti-aliasing and filmic pass (one full-screen pass and
 * a half-float target less), then Low's shadows, trees and view distance, then Minimum's (no shadow
 * map, no far view, plain lit ground). Resolution is given up first because it costs least to see.
 */
export const AUTO_TIERS:readonly QualityProfile[]=[
 {...QUALITY.Medium,scale:1},
 {...QUALITY.Medium,scale:1,post:0},
 {...QUALITY.Low,scale:1},
 {...QUALITY.Minimum,scale:1},
];
/** On phones and tablets Auto starts with Low's shadows, trees and view distance, and climbs no further than Medium without its full-screen pass. */
export const MOBILE_AUTO={startTier:2,bestTier:1} as const;
/** The profile Auto draws with at a feature step. */
export function autoProfile(tier:number):QualityProfile{return {...AUTO_TIERS[Math.min(AUTO_TIERS.length-1,Math.max(0,Math.round(tier)||0))]!};}
/**
 * Auto's resolution and features. It starts sharp (every pixel of the screen) and gives resolution up only while
 * that buys frame time: when the processor is what limits the frame rate, a blurrier picture is no
 * faster, so the step is taken back. A step down is tried upward again later, less and less often
 * when it keeps failing. Below its lowest resolution it steps features down (AUTO_TIERS) by the
 * same rule, and tries them back up, resolution first, once frames have room to spare.
 * Changes cosmetic resolution and features only; simulation is never modified.
 */
export class AdaptiveQuality {
  private samples:number[]=[];private lastChange=0;scale=1;
  /** Index into AUTO_TIERS: 0 is Medium. */
  tier=0;
  /** The richest step Auto may climb to (startAt). */
  bestTier=0;
  startAt(limits:{startTier:number;bestTier:number}):void{this.bestTier=limits.bestTier;this.tier=Math.max(limits.bestTier,limits.startTier);}
  /** Lowest resolution scale (adaptiveFloor). */
  floor=ADAPTIVE_MIN_SCALE;
  /** Typical frame time before the last step down, while it is being judged. */
  private before:number|null=null;private holdUntil=0;private retryAfter=20;private raised=false;
  private tierBefore:number|null=null;private tierHoldUntil=0;private tierRetryAfter=45;private tierRaised=false;private lastTierChange=-Infinity;
  sample(frameMs:number,nowS:number,targetFps=60):number{
    // A slow rendered frame remains evidence that cosmetic work needs reducing.
    // Clock suspension is handled independently; do not discard the worst devices.
    if(!Number.isFinite(frameMs)||frameMs<=0||frameMs>10000)return this.scale;
    this.samples.push(frameMs);if(this.samples.length>90)this.samples.shift();
    if(this.samples.length<60||nowS-this.lastChange<3)return this.scale;
    // The typical frame decides; a single hitch (a shader, a new road tile) is not a reason to blur the picture.
    const sorted=[...this.samples].sort((a,b)=>a-b),typical=sorted[Math.floor(sorted.length*0.6)]!;
    const budget=1000/Math.max(30,targetFps||60),floor=Math.min(1,Math.max(.25,this.floor));
    if(this.tierBefore!==null){
      const helped=typical<this.tierBefore*0.94;this.tierBefore=null;
      if(!helped){this.tierHoldUntil=nowS+90;return this.changeTier(this.tier-1,nowS);}
    }
    if(this.before!==null){
      const helped=typical<this.before*0.94;this.before=null;
      if(!helped){this.holdUntil=nowS+60;return this.change(this.scale+0.1,nowS);}
    }
    if(typical>budget*1.25){
      // A feature step taken back up that made frames slow again goes straight back down.
      if(this.tierRaised){this.tierRaised=false;this.tierRetryAfter=Math.min(600,this.tierRetryAfter*2);return this.changeTier(this.tier+1,nowS);}
      if(this.scale>floor+1e-6&&nowS>=this.holdUntil){
        if(this.raised){this.retryAfter=Math.min(300,this.retryAfter*2);this.raised=false;}
        this.before=typical;return this.change(Math.max(floor,this.scale-0.1),nowS);
      }
      if(this.tier<AUTO_TIERS.length-1&&nowS>=this.tierHoldUntil&&nowS-this.lastTierChange>=10){this.tierBefore=typical;return this.changeTier(this.tier+1,nowS);}
    }
    if(typical<budget*1.1){
      if(this.scale<1&&nowS-this.lastChange>=this.retryAfter){this.raised=true;return this.change(this.scale+0.1,nowS);}
      if(this.scale>=1&&this.tier>this.bestTier&&nowS-this.lastTierChange>=this.tierRetryAfter){this.tierRaised=true;return this.changeTier(this.tier-1,nowS);}
    }
    else this.tierRaised=false;
    return this.scale;
  }
  private change(scale:number,nowS:number):number{
    this.scale=Math.round(Math.min(1,Math.max(Math.min(1,Math.max(.25,this.floor)),scale))*100)/100;this.lastChange=nowS;this.samples=[];return this.scale;
  }
  private changeTier(tier:number,nowS:number):number{
    this.tier=Math.min(AUTO_TIERS.length-1,Math.max(this.bestTier,tier));this.lastTierChange=nowS;this.lastChange=nowS;this.samples=[];return this.scale;
  }
}
export function profileFor(name:QualityName):QualityProfile{return {...QUALITY[name==='Auto'||name==='Custom'?'Medium':name]};}
