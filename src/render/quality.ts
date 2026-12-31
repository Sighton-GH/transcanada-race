import type {QualityName} from '../app/settings';
export interface QualityProfile {scale:number;shadows:number;trees:number;
  /** How far the land, the road and what stands beside it are drawn, in metres. The road is loaded ahead to match (viewPrefetch), as far as memory allows. */
  viewDistance:number;reflectionSize:number;particles:number;
  /** Far view (sky, clouds and distant mountains) resolution as a share of the screen; 0 draws no distant land. */
  farView:number;
  /** Far terrain grid step (1 = every ~440 m sample, 2 = every other); unused while farView is 0. */
  farTerrainStep:number;
  clouds:boolean;
  /** Post-processing: 0 none, 1 anti-aliasing and filmic grade, 2 plus bloom, 3 plus a finer, wider bloom. */
  post:number;
  /** Samples per pixel while the post-processing draws the scene: with 4, thin things (paint lines, cables, rails) no longer shimmer as the car moves. At 1 the edges are smoothed afterwards. */
  samples:1|4;
  /** Sharpness of the road and walls seen at a shallow angle: anisotropic filtering taps. */
  anisotropy:number;
  /** Pixels across a rear-view mirror. */
  mirrorSize:number;
  /** Extra detail for its own sake, 0 (Minimum) to 5 (Extreme): 0 and 1 draw nothing extra, 2 what a mid-range laptop can hold, 3 suits a dedicated graphics card, 4 and 5 the strongest. */
  detail:number;}
export const QUALITY:Record<Exclude<QualityName,'Auto'|'Custom'>,QualityProfile>={
  Minimum:{scale:0.7,shadows:0,trees:150,viewDistance:1500,reflectionSize:32,particles:80,farView:0,farTerrainStep:0,clouds:false,post:0,samples:1,anisotropy:2,mirrorSize:128,detail:0},
  Low:{scale:0.85,shadows:1024,trees:400,viewDistance:2400,reflectionSize:64,particles:150,farView:0.5,farTerrainStep:3,clouds:true,post:0,samples:1,anisotropy:4,mirrorSize:192,detail:1},
  Medium:{scale:1,shadows:2048,trees:1000,viewDistance:3500,reflectionSize:64,particles:250,farView:0.6,farTerrainStep:2,clouds:true,post:1,samples:1,anisotropy:8,mirrorSize:256,detail:2},
  High:{scale:1,shadows:2048,trees:2500,viewDistance:5000,reflectionSize:128,particles:450,farView:1,farTerrainStep:1,clouds:true,post:2,samples:4,anisotropy:8,mirrorSize:384,detail:3},
  Ultra:{scale:1,shadows:4096,trees:5000,viewDistance:7500,reflectionSize:128,particles:650,farView:1,farTerrainStep:1,clouds:true,post:3,samples:4,anisotropy:16,mirrorSize:640,detail:4},
  Extreme:{scale:1.25,shadows:4096,trees:9000,viewDistance:10000,reflectionSize:256,particles:850,farView:1,farTerrainStep:1,clouds:true,post:3,samples:4,anisotropy:16,mirrorSize:1024,detail:5},
};
/** The render distances a player may set by hand, in metres; 0 leaves it to the quality level. */
export const RENDER_DISTANCE_M={min:1000,max:10000} as const;
/** A profile drawn to a render distance set by hand: the same picture, reaching farther or less far. The trees go with it. */
export function atRenderDistance(profile:QualityProfile,renderDistanceM:number):QualityProfile{
 if(!(renderDistanceM>0))return profile;
 const viewDistance=Math.min(RENDER_DISTANCE_M.max,Math.max(RENDER_DISTANCE_M.min,renderDistanceM)),share=viewDistance/profile.viewDistance;
 return {...profile,viewDistance,trees:Math.round(profile.trees*Math.min(4,Math.max(.4,share)))};
}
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
 * Auto's feature steps, the richest first. Drawing one pixel for one pixel, so that the resolution is Auto's own to
 * give up. Below Medium a computer that is still too slow at the lowest resolution gives up, in order: the
 * anti-aliasing and filmic pass (one full-screen pass and a half-float target less), then Low's shadows, trees and
 * view distance, then Minimum's (no shadow map, no far view, plain lit ground).
 */
export const AUTO_TIERS:readonly QualityProfile[]=[
 {...QUALITY.Extreme,scale:1},
 {...QUALITY.Ultra,scale:1},
 {...QUALITY.High,scale:1},
 {...QUALITY.Medium,scale:1},
 {...QUALITY.Medium,scale:1,post:0},
 {...QUALITY.Low,scale:1},
 {...QUALITY.Minimum,scale:1},
];
/** Auto's step on a computer nothing is known about yet. */
export const AUTO_MEDIUM=3;
/** The step with Low's shadows, trees and view distance. */
const AUTO_LOW=5;
/**
 * How much heavier each step is than the lightest, for telling beforehand whether there is room for the next one up.
 * On the careful side: a step that turns out too heavy is taken back within seconds, but the change shows.
 */
const TIER_LOAD:readonly number[]=[5.2,3.6,2.3,1.35,1.1,.75,.45];
/** On phones and tablets Auto starts with Low's shadows, trees and view distance, and climbs no further than Medium without its full-screen pass. */
export const MOBILE_AUTO={startTier:5,bestTier:4} as const;
/** The profile Auto draws with at a feature step. */
export function autoProfile(tier:number):QualityProfile{return {...AUTO_TIERS[Math.min(AUTO_TIERS.length-1,Math.max(0,Math.round(tier)||0))]!};}
/**
 * What Auto draws with when its step changes in the middle of a drive. Anti-aliasing, the finishing passes, shadows and extra
 * detail are part of every shader: another value means tens of new ones, and the graphics card shows no picture while it builds
 * them. Those stay as the scene was set up (`prepared`) until the drive next stops; what is drawn, and how far, changes at once.
 */
export function whileDriving(prepared:QualityProfile,wanted:QualityProfile):QualityProfile{
 return {...prepared,viewDistance:wanted.viewDistance,trees:wanted.trees,particles:wanted.particles,mirrorSize:wanted.mirrorSize,
  // Neither may come or go: the near land and the haze are drawn differently without a far view.
  farTerrainStep:prepared.farView>0?Math.max(1,wanted.farTerrainStep||3):prepared.farTerrainStep};
}
/** Below 22 pictures a second, a short stop to set a lighter step up in full is better than to drive on like that. */
export const TOO_SLOW_MS=45;
/** How light a feature step of Auto is: 0 the best, 1 the lightest. */
export function autoLightness(tier:number):number{return Math.min(1,Math.max(0,tier/(AUTO_TIERS.length-1)));}
/** What a browser tells about the computer: the graphics card's name (WebGL) or its vendor and design (WebGPU), processor cores and memory. */
export interface DeviceHints {graphics:string;cores?:number;memoryGb?:number;pixels?:number}
/**
 * Auto's first step on a computer it has not driven on: a guess from the graphics card's name, put right within
 * seconds by the measured frames (AdaptiveQuality). An unknown card starts at Medium.
 */
export function guessTier({graphics,cores,memoryGb,pixels}:DeviceHints):number{
 const g=graphics.toLowerCase();let tier=AUTO_MEDIUM;
 if(/swiftshader|llvmpipe|softpipe|basic render|software/.test(g))return AUTO_TIERS.length-1;
 if(/rtx\s*(?:50|40)\d\d|rtx\s*30[789]0|\brx\s*(?:7[789]|69|68|9)\d+|blackwell|lovelace|m\d (?:max|ultra)/.test(g))tier=1;
 else if(/rtx|gtx\s*(?:16|10[678])\d*|\brx\s*(?:[5679]\d\d\d)|\barc\b|xe-hpg|ampere|turing|rdna-[34]|apple m\d|metal-3|common-3/.test(g))tier=2;
 else if(/\bu?hd graphics|gen-(?:7|8|9|11)\b|mali|adreno|powervr/.test(g))tier=5;
 // A strong card behind a small processor or little memory, or in front of a very large screen, has less to spare. Any other card there starts at Low.
 if((cores!==undefined&&cores<=4)||(memoryGb!==undefined&&memoryGb<=4))tier=tier<AUTO_MEDIUM?AUTO_MEDIUM:Math.max(tier,AUTO_LOW);
 if(pixels!==undefined&&pixels>5e6&&tier<AUTO_MEDIUM)tier++;
 return tier;
}
/** Where Auto had settled on this computer. */
export interface AutoMemory {device:string;tier:number;scale:number;/** The lightest step that proved too heavy. */tooHeavy:number}
const AUTO_KEY='transcanada-race:auto-quality:v1';
export function recallAuto(device:string,read:()=>string|null=()=>localStorage.getItem(AUTO_KEY)):AutoMemory|null{
 try{const m=JSON.parse(read()??'null') as Partial<AutoMemory>|null;
  if(!m||m.device!==device||!Number.isInteger(m.tier)||m.tier!<0||m.tier!>=AUTO_TIERS.length||!(m.scale!>=.25&&m.scale!<=1)||!Number.isInteger(m.tooHeavy)||m.tooHeavy!<-1||m.tooHeavy!>=AUTO_TIERS.length)return null;
  return {device,tier:m.tier!,scale:m.scale!,tooHeavy:m.tooHeavy!};}catch{return null;}
}
export function rememberAuto(memory:AutoMemory):void{try{localStorage.setItem(AUTO_KEY,JSON.stringify(memory));}catch{/* private window: guessed again next time */}}
/** What the processor is doing: the share of the time that the page's own work takes, and the simulated time over the real time (below 1: slow motion). */
export interface ProcessorLoad {busy:number;rate:number}
/** From this share of the time on, the page's own work is what a frame waits for. */
const PROCESSOR_FULL=.8;
/** Below this the drive is visibly slower than the clock. */
const SLOW_MOTION=.94;
/**
 * The frame time worth working toward, ms, where the wish (the screen's or the limit's) is shorter than what the page's
 * own work takes. A plainer picture hardly shortens that work, so on a fast screen Auto takes the next frame rate that
 * the screen can show evenly, down to sixty a second, and leaves the picture alone. Within a quarter of the wish it still tries.
 */
function reachable(wishMs:number,ownMs:number):number{return ownMs<=wishMs*1.25?wishMs:Math.max(wishMs,Math.min(1000/60,Math.ceil(ownMs/wishMs)*wishMs));}
/** The lightest step of all may go down to this resolution: with nothing else left to give up, a soft picture that moves beats a sharp one that does not. */
export const LAST_STEP_SCALE=.5;
/** Share of a frame's time a step up may be expected to fill. */
const ROOM=.72;
const SIXTY_MS=1000/60;
/** The frames of a second or two: the typical one, the average without the worst, and the work a frame takes where it is measured (ms). */
interface Pace {typical:number;even:number;work:number|null}
/**
 * Whether a step down made frames cheaper. The frame time alone cannot tell: a screen shows a picture on its next
 * refresh, so a frame of 30 ms and one of 20 both take two refreshes at 60 Hz, and a step that saved a tenth of the
 * work looked useless. It was taken back, and a weak computer stayed at 20 to 30 frames a second near Medium for good.
 * Above sixty a second only a frame rate that can be seen to rise is worth a plainer picture.
 */
const quicker=(now:Pace,before:Pace):boolean=>now.typical<before.typical*.94||before.even>SIXTY_MS*1.1&&(now.even<before.even*.94||now.work!==null&&before.work!==null&&now.work<before.work*.94);
/**
 * Auto's resolution and features. It gives resolution up only while that buys frame time: when the processor is
 * what limits the frame rate, a blurrier picture is no faster, so the step is taken back. A step down is tried
 * upward again later, less and less often when it keeps failing. Above Medium the extra features go first, since
 * they cost the most; from Medium down the resolution goes first, because that costs least to see, and then the
 * features (AUTO_TIERS). A frame rate at its limit does not tell how much a computer has to spare, so Auto climbs
 * past Medium, or past a richer step it started on, only on measured work: `workMs`, the time a frame keeps the busier of processor and
 * graphics card occupied. Where the processor is what holds the frames up (`ProcessorLoad`) a lower resolution cannot
 * help, so Auto goes straight to the step that should fit, within a few seconds, and does not wait to be shown that it helped.
 * Changes cosmetic resolution and features only; simulation is never modified.
 */
export class AdaptiveQuality {
  private samples:number[]=[];private work:number[]=[];private busy:number[]=[];private firstAt=-1;private behindSince=-1;private lastChange=0;scale=1;
  /** Index into AUTO_TIERS. */
  tier=AUTO_MEDIUM;
  /** The richest step Auto may climb to (startAt), and the one it may climb back to without measured work. */
  bestTier=0;private provenTier=AUTO_MEDIUM;
  /** The lightest step that proved too heavy, or -1. */
  tooHeavy=-1;
  /** The step the scene is set up for in full, or null where every step is at once. Auto climbs one step past it at most: what a step costs shows only once it is. */
  prepared:number|null=null;
  /** The typical frame at the present step and resolution, ms; null until there are enough of them. */
  typicalMs:number|null=null;
  /** The present step is lighter than the scene is set up for, and that is not enough: only the whole of it can help. */
  needsWhole(nowS:number):boolean{return this.prepared!==null&&this.tier>this.prepared&&this.typicalMs!==null&&this.typicalMs>TOO_SLOW_MS&&this.settledS(nowS)>=4;}
  startAt(limits:{startTier:number;bestTier:number}):void{this.bestTier=limits.bestTier;this.tier=Math.max(limits.bestTier,limits.startTier);this.provenTier=Math.max(limits.bestTier,Math.min(AUTO_MEDIUM,this.tier));}
  /** Carries on where it had settled on this computer. A step that was too heavy then is left alone for a while. */
  resume(memory:Pick<AutoMemory,'tier'|'scale'|'tooHeavy'>):void{
    this.tier=Math.max(this.bestTier,memory.tier);this.provenTier=Math.max(this.bestTier,Math.min(AUTO_MEDIUM,this.tier));this.scale=Math.max(this.lowest(),memory.scale);this.tooHeavy=memory.tooHeavy;
    if(this.tooHeavy>=0){this.tierRetryAfter=300;this.lastTierChange=0;}
  }
  /** Memory runs short: one step lighter at once, and no climbing back until the page is opened again. False when there is no lighter step. */
  relieve(nowS:number):boolean{
    if(this.tier>=AUTO_TIERS.length-1)return false;
    this.bestTier=this.tier+1;this.provenTier=Math.max(this.provenTier,this.bestTier);this.tierBefore=this.before=null;this.tierRaised=false;this.changeTier(this.bestTier,nowS);return true;
  }
  /** Seconds at the present step and resolution. */
  settledS(nowS:number):number{return nowS-this.lastChange;}
  /** The player has set the resolution: only the features are Auto's to change. */
  private held=false;
  /** The player set the resolution by hand (`held`) or gave it back to Auto. What was too heavy at the old size need not be at the new one. */
  resolutionChosen(held:boolean):void{
    this.held=held;if(held)this.scale=1;
    this.tooHeavy=-1;this.tierRetryAfter=45;this.retryAfter=20;this.before=this.tierBefore=null;this.raised=this.tierRaised=false;this.samples=[];this.work=[];this.busy=[];this.typicalMs=null;this.tryAgain();
  }
  /** Lowest resolution scale (adaptiveFloor). */
  floor=ADAPTIVE_MIN_SCALE;
  /** The frames before the last step down, while it is being judged. */
  private before:Pace|null=null;private scaleBefore=1;private holdUntil=0;private retryAfter=20;private raised=false;
  private tierBefore:Pace|null=null;private tierStep=1;private tierHoldUntil=0;
  /** How long a try that did not help is not repeated, seconds, and the frame time it was given up at. */
  private holdS=60;private tierHoldS=90;private gaveUpAt=Infinity;private tierRetryAfter=45;private tierRaised=false;private lastTierChange=-Infinity;
  /** Lowest resolution at the present step. */
  private lowest():number{if(this.held)return 1;const floor=Math.min(1,Math.max(.25,this.floor));return this.tier===AUTO_TIERS.length-1?Math.min(floor,LAST_STEP_SCALE):floor;}
  sample(frameMs:number,nowS:number,targetFps=60,workMs:number|null=null,processor:ProcessorLoad|null=null):number{
    // A slow rendered frame remains evidence that cosmetic work needs reducing.
    // Clock suspension is handled independently; do not discard the worst devices.
    if(!Number.isFinite(frameMs)||frameMs<=0||frameMs>10000)return this.scale;
    if(this.lastTierChange===0)this.lastTierChange=nowS;
    this.samples.push(frameMs);if(this.samples.length>90)this.samples.shift();
    if(workMs!==null&&workMs>0&&Number.isFinite(workMs)){this.work.push(workMs);if(this.work.length>30)this.work.shift();}
    if(processor&&Number.isFinite(processor.busy)){this.busy.push(processor.busy);if(this.busy.length>90)this.busy.shift();}
    if(this.firstAt<0)this.firstAt=nowS;
    const waited=nowS-this.lastChange;
    // One long frame leaves the simulation behind for the three seconds its rate is taken over; longer than that it is the computer.
    if(!processor||processor.rate>=SLOW_MOTION)this.behindSince=-1;else if(this.behindSince<0)this.behindSince=nowS;
    // At ten pictures a second sixty of them take six seconds: where the processor's load is known, twenty in two seconds say enough about frames that slow.
    const early=processor!==null&&this.samples.length>=20&&waited>=2&&nowS-this.firstAt>=3;
    if(!early&&(this.samples.length<60||waited<3))return this.scale;
    // The typical frame decides; a single hitch (a shader, a new road tile) is not a reason to blur the picture.
    const middle=(values:readonly number[],share:number)=>[...values].sort((a,b)=>a-b)[Math.floor(values.length*share)]!,typical=middle(this.samples,.6);
    this.typicalMs=typical;
    // A finished frame is noticed late, never early, so the lower measurements are the true ones.
    const work=this.work.length>=4?middle(this.work,.3):null;
    const wish=1000/Math.max(30,targetFps||60),floor=this.lowest(),last=AUTO_TIERS.length-1,share=this.busy.length>=20?middle(this.busy,.5):0;
    const budget=reachable(wish,share*typical);
    // Without the few worst frames, which are hitches.
    const kept=[...this.samples].sort((a,b)=>a-b).slice(0,Math.ceil(this.samples.length*.95)),even=kept.reduce((sum,ms)=>sum+ms,0)/kept.length,now:Pace={typical,even,work};
    // Frames a good deal slower than when a try was given up are another case.
    if(typical>this.gaveUpAt*1.3)this.tryAgain();
    if(processor){
      const full=share>=PROCESSOR_FULL,needed=Math.max(budget,1000/60),behind=this.behindSince>=0&&nowS-Math.max(this.behindSince,this.lastChange)>=5;
      if((full&&typical>needed*1.25||behind)&&this.tier<last){
        // Sixty frames a second are worth giving features up for; a hundred and more, on a fast screen, are not (reachable).
        // Straight to the step that should fit. No step but the lightest is sure to, so it is not taken back for helping too little.
        const wanted=TIER_LOAD[this.tier]!*Math.min(.9,needed/typical);let next=this.tier+1;while(next<last&&TIER_LOAD[next]!>wanted)next++;
        this.tierRetryAfter=this.tierRaised?Math.min(600,this.tierRetryAfter*2):Math.max(90,this.tierRetryAfter);
        this.tierBefore=null;this.before=null;this.tierRaised=false;this.tooHeavy=next-1;return this.changeTier(next,nowS);
      }
      // A graphics card that is far behind gets the lowest resolution at once rather than a tenth less at a time.
      if(!full&&typical>budget*2&&nowS-this.lastTierChange>=6&&this.tier>=AUTO_MEDIUM&&this.before===null&&this.tierBefore===null&&this.scale>floor+1e-6&&nowS>=this.holdUntil){this.before=now;this.scaleBefore=this.scale;return this.change(floor,nowS);}
      if(this.samples.length<60&&typical<=budget*2)return this.scale;
    }
    if(this.tierBefore!==null){
      const helped=quicker(now,this.tierBefore);this.tierBefore=null;
      if(helped){this.tryAgain();if(this.tier<=AUTO_MEDIUM)this.tooHeavy=Math.max(this.tooHeavy,this.tier-1);}
      else{this.tierHoldUntil=nowS+this.tierHoldS;this.tierHoldS=Math.min(1200,this.tierHoldS*2);this.gaveUpAt=Math.min(this.gaveUpAt,typical);return this.changeTier(this.tier-this.tierStep,nowS);}
    }
    if(this.before!==null){
      const helped=quicker(now,this.before);this.before=null;
      if(helped)this.tryAgain();
      else{this.holdUntil=nowS+this.holdS;this.holdS=Math.min(1200,this.holdS*2);this.gaveUpAt=Math.min(this.gaveUpAt,typical);return this.change(this.scaleBefore,nowS);}
    }
    if(typical>budget*1.25||share<PROCESSOR_FULL&&even>Math.max(budget,SIXTY_MS)*1.12){
      // A feature step taken back up that made frames slow again goes straight back down.
      if(this.tierRaised){this.tierRaised=false;this.tooHeavy=this.tier;this.tierRetryAfter=Math.min(600,this.tierRetryAfter*2);return this.changeTier(this.tier+1,nowS);}
      if(this.tier<AUTO_MEDIUM&&nowS>=this.tierHoldUntil){
        this.tierBefore=now;this.tierStep=typical>budget*2.2&&this.tier+2<=AUTO_MEDIUM?2:1;return this.changeTier(this.tier+this.tierStep,nowS);
      }
      if(this.scale>floor+1e-6&&nowS>=this.holdUntil){
        if(this.raised){this.retryAfter=Math.min(300,this.retryAfter*2);this.raised=false;}
        this.before=now;this.scaleBefore=this.scale;return this.change(Math.max(floor,this.scale-0.1),nowS);
      }
      if(this.tier>=AUTO_MEDIUM&&this.tier<AUTO_TIERS.length-1&&nowS>=this.tierHoldUntil&&(nowS-this.lastTierChange>=10||early&&typical>budget*2)){this.tierBefore=now;this.tierStep=1;return this.changeTier(this.tier+1,nowS);}
    }
    if(typical<budget*1.1){
      // A step up that has held for a while is not too heavy after all.
      if(this.tierRaised&&nowS-this.lastTierChange>=20){this.tierRaised=false;this.tooHeavy=Math.min(this.tooHeavy,this.tier-1);}
      if(this.scale<1&&nowS-this.lastChange>=this.retryAfter){this.raised=true;return this.change(this.scale+0.1,nowS);}
      if(this.scale>=1&&this.tier>this.bestTier&&(this.prepared===null||this.tier>=this.prepared)){
        const next=this.tier-1,waited=nowS-this.lastTierChange;
        // Room enough, measured: a step it has not failed at is taken at once, one it has failed at after a while.
        const room=work!==null&&work*TIER_LOAD[next]!/TIER_LOAD[this.tier]!<wish*ROOM;
        if(room?next>this.tooHeavy||waited>=this.tierRetryAfter:work===null&&next>=this.provenTier&&waited>=this.tierRetryAfter){this.tierRaised=true;return this.changeTier(next,nowS);}
      }
    }
    else this.tierRaised=false;
    return this.scale;
  }
  private tryAgain():void{this.holdUntil=this.tierHoldUntil=0;this.holdS=60;this.tierHoldS=90;this.gaveUpAt=Infinity;}
  private change(scale:number,nowS:number):number{
    this.scale=Math.round(Math.min(1,Math.max(this.lowest(),scale))*100)/100;this.lastChange=nowS;this.samples=[];this.work=[];this.busy=[];this.typicalMs=null;return this.scale;
  }
  private changeTier(tier:number,nowS:number):number{
    this.tier=Math.min(AUTO_TIERS.length-1,Math.max(this.bestTier,tier));this.lastTierChange=nowS;this.lastChange=nowS;this.samples=[];this.work=[];this.busy=[];this.typicalMs=null;return this.scale;
  }
}
export function profileFor(name:QualityName):QualityProfile{return {...QUALITY[name==='Auto'||name==='Custom'?'Medium':name]};}
