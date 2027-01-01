import {expect,it} from 'vitest';
import {trainsBetween,trainOf,lineSpeed,TRAIN_SPACING_M} from '../src/world/rolling-stock';
import {RAIL_LINES} from '../src/world/generated/land-cells';
import {landHash} from '../src/world/land-map';
/** Reference implementation that constructs every consist before testing visibility. */
function unpruned(line:number,length:number,t:number,low:number,high:number){
 const speed=lineSpeed(line),way=speed<0?-1:1,round=Math.ceil((length+2200)/TRAIN_SPACING_M)*TRAIN_SPACING_M,out=[];
 for(let n=0;n<round/TRAIN_SPACING_M;n++){
  const run=((n*TRAIN_SPACING_M+Math.abs(speed)*t+landHash(line,17,315)*TRAIN_SPACING_M)%round+round)%round,frontM=way>0?run:length-run,back=frontM-way*trainOf(line,n).lengthM;
  if(Math.max(frontM,back)>=low&&Math.min(frontM,back)<=high)out.push({n,frontM,way});
 }
 return out;
}
it('keeps exactly the same visible trains across all mapped lines and windows',()=>{
 let checked=0;const directions=new Set<number>();
 const entries=Object.entries(RAIL_LINES).map(([id,length])=>[Number(id),Number(length)] as const).filter(([,length])=>length>0);
 for(const [line,length] of entries)for(const t of [-20000,-1,0,500,90000,1e6])for(const fraction of [0,.17,.5,.93,1]){
  const low=Math.max(0,length*fraction-1800),high=Math.min(length,length*fraction+1800),old=unpruned(line,length,t,low,high),now=trainsBetween(line,length,t,low,high);
  expect(now).toEqual(old);checked++;
  for(const v of now)directions.add(v.way);
  // Visibility at an exact car boundary remains inclusive.
  for(const v of now){const at=v.frontM-v.way*trainOf(line,v.n).lengthM;expect(trainsBetween(line,length,t,at,at)).toEqual(unpruned(line,length,t,at,at));}
 }
 expect(checked).toBeGreaterThan(100);expect(directions.size).toBe(2);
});
