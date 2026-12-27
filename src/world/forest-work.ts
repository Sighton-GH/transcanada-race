import type {ThingsInput,ThingBuilder} from './land-things';
import {LAND,STREETS} from './land-classes';
import {walk} from './line-plan';
import {forestGap} from './field-layout';
import {wash} from './habitat';
import {landHash} from './land-map';

export function forestWork(input:ThingsInput,out:ThingBuilder){
  const {anchor,use,sampler,bounds}=input;
  if(!['monashee','rockies','shuswap','selkirk','columbia'].includes(input.region))return;
  const wooded=(x:number,z:number)=>{
    const k=use.at(x,z);
    return k===LAND.wood||k===LAND.coniferWood||k===LAND.broadleafWood;
  };
  // Ruts stay on mapped forest tracks, never on an adjacent public road.
  for(const cell of input.cells)cell.streets.forEach((line,i)=>{
    if(cell.data.streets[i][0]!==STREETS.track||line.x0>bounds.x1||line.x1<bounds.x0||line.z0>bounds.z1||line.z1<bounds.z0)return;
    for(const sign of [-1,1]){
      let prev:{x:number;y:number;z:number}|undefined;
      for(const p of walk(line,3,0)){
        const x=p.x+sign*p.dz*.76,z=p.z-sign*p.dx*.76;
        const y=sampler.sampleHeight(x-anchor.x,z-anchor.z);
        if(y===undefined||!wooded(p.x+p.dz*sign*8,p.z-p.dx*sign*8)||input.beyondVerge(x,z)<10||input.taken(x,z)||use.waterWithin(x,z,2)){
          prev=undefined;continue;
        }
        const q={x:x-anchor.x,y:y+.033,z:z-anchor.z};
        if(prev&&Math.abs(prev.y-q.y)<.7){
          out.begin(q.x,q.z,true);
          out.line(prev,q,.096,[91,76,59],true);
        }
        prev=q;
      }
    }
  });
  // Keep the same disturbance patches as the tree scatter. The stems are
  // inferred scenery, never a claim about historic fire locations.
  for(let i=Math.floor(bounds.x0/11);i<=bounds.x1/11;i++)for(let j=Math.floor(bounds.z0/11);j<=bounds.z1/11;j++){
    const f=landHash(i,j,32),x=(i+f)*11,z=(j+landHash(i,j,33))*11;
    if(!wooded(x,z)||input.beyondVerge(x,z)>155||input.taken(x,z)||input.built(x,z)||!input.clearing(x,z,0,5))continue;
    const X=x-anchor.x,Z=z-anchor.z,hit=sampler.sample(X,Z);
    if(!hit)continue;
    const gap=forestGap(input.region,x,z,hit.height+anchor.y,Math.sqrt(Math.max(0,1-hit.normal.y**2)),wash(x,z));
    if(gap!==2&&gap!==3)continue;
    const y=hit.height,h=gap===2?.26+f*.29:2+7*f;
    out.begin(X,Z,true,true);
    out.solid(X,y,Z,0,.17,h);
    out.drum(X,y,Z,.17,h,gap===2?[92,71,49]:[49,43,39],gap===2?[166,141,94]:[62,57,53],0,6,-.36);
    if(gap===3)out.line({x:X,y:y+h*.6,z:Z},{x:X+.65,y:y+h*.74,z:Z-.3},.045,[56,46,40]);
  }
}
