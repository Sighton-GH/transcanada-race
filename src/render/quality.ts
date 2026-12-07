import type {QualityName} from '../app/settings';
export interface QualityProfile {scale:number;shadows:number;trees:number;viewDistance:number;reflectionSize:number;particles:number;}
export const QUALITY:Record<Exclude<QualityName,'Auto'|'Custom'>,QualityProfile>={
  Minimum:{scale:0.6,shadows:0,trees:150,viewDistance:1800,reflectionSize:32,particles:80},
  Low:{scale:0.75,shadows:512,trees:300,viewDistance:2400,reflectionSize:64,particles:150},
  Medium:{scale:0.9,shadows:1024,trees:600,viewDistance:3500,reflectionSize:64,particles:250},
  High:{scale:1,shadows:2048,trees:1000,viewDistance:5000,reflectionSize:128,particles:450},
  Ultra:{scale:1,shadows:2048,trees:1400,viewDistance:6500,reflectionSize:128,particles:650},
  Extreme:{scale:1.2,shadows:4096,trees:1800,viewDistance:8000,reflectionSize:256,particles:850},
};
/** Hysteresis changes cosmetic resolution only; simulation is never modified. */
export class AdaptiveQuality {
  private samples:number[]=[];private lastChange=0;scale=0.9;
  sample(frameMs:number,nowS:number,targetFps=60):number{
    // A slow rendered frame remains evidence that cosmetic work needs reducing.
    // Clock suspension is handled independently; do not discard the worst devices.
    if(!Number.isFinite(frameMs)||frameMs<=0||frameMs>10000)return this.scale;
    this.samples.push(frameMs);if(this.samples.length>180)this.samples.shift();
    if(this.samples.length<120||nowS-this.lastChange<8)return this.scale;
    const sorted=[...this.samples].sort((a,b)=>a-b),p95=sorted[Math.floor(sorted.length*0.95)]!;
    const budget=1000/Math.max(30,targetFps||60);
    const next=p95>budget*1.35?Math.max(0.55,this.scale-0.1):p95<budget*0.82?Math.min(1.2,this.scale+0.05):this.scale;
    if(next!==this.scale){this.scale=next;this.lastChange=nowS;this.samples=[];}
    return this.scale;
  }
}
export function profileFor(name:QualityName):QualityProfile{return {...QUALITY[name==='Auto'||name==='Custom'?'Medium':name]};}
