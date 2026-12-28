import {allocation,budget,segmentBudget} from './ground-budget';
import {pack4,groundTier} from '../trials/pack-4';
import type {Bed} from './refine-ground';
import {SurfaceSampler} from './surface-sampler';
import type {WorldRoute} from './route';
import type {LandUse} from './land-use';
import {LAND} from './land-classes';

// Local axes follow the contour, up and outward. The broad bottom ring
// extends into the bank. All pieces use the same eight-corner index buffer.
export const ledgeFaces=[0,1,2,0,2,3,4,6,5,4,7,6,0,4,5,0,5,1,1,5,6,1,6,2,2,6,7,2,7,3,3,7,4,3,4,0];
export const ledgeShapes=[
 [-1,-1,-1,1,-1,-1,.83,-1,.86,-.92,-1,1,-.92,.65,-.9,.78,.88,-1,.72,.68,.77,-.82,.57,.86],
 [-1,-1,-1,.94,-1,-1,1,-1,.78,-.76,-1,.92,-.7,.93,-1,.9,.98,-.94,.66,.55,.47,-.83,.4,.57],
 [-1,-1,-1,1,-1,-1,.88,-1,1,-.85,-1,.77,-.8,.43,-1,.93,.74,-1,.61,.34,.94,-.98,.31,.79],
] as const;
export function outcrops(tile:Bed,route:WorldRoute,use:LandUse,from:number,to:number,triangles:number,free:(x:number,z:number)=>boolean,spend:(s:number,cost:number)=>boolean=()=>true){
  const {anchor,mesh}=tile,bed=new SurfaceSampler([mesh],12),p=Array.from(mesh.positions),f=Array.from(mesh.indices),uv=Array.from(tile.uvs??[]);
  let left=triangles;
  for(let s=Math.ceil((from+2)/5)*5;s<to-2&&left>=12;s+=5){
    const road=route.sample(s),tx=Math.sin(road.heading),tz=Math.cos(road.heading);
    if(road.structure==='bridge'||road.structure==='tunnel')continue;
    for(const side of [-1,1]){
      if(left<12)break;
      const nx=tz*side,nz=-tx*side;
      for(let d=road.width/2+6;d<road.width/2+56;d+=4){
        const X=road.x+nx*d,Z=road.z+nz*d,x=X-anchor.x,z=Z-anchor.z;
        const hit=bed.sample(x,z);
        if(!hit||hit.height+anchor.y<road.y+2||Math.abs(hit.normal.y)>.865||use.waterWithin(X,Z,4))continue;
        if(!free(X,Z)||!free(X-nx*2,Z-nz*2)||!free(X+tx*2,Z+tz*2)||!free(X-tx*2,Z-tz*2))continue;
        const rock=use.at(X,Z)===LAND.rock,high=use.region(X,Z)==='rockies';
        const shape=ledgeShapes[rock?0:high?1:2],scale=rock?1.55:1.08,base=p.length/3;
        const foot:number[]=[];
        for(let j=0;j<12;j+=3){
          const a=shape[j]*1.9,b=shape[j+2]*scale;
          const u=x+tx*a-nx*b,v=z+tz*a-nz*b;
          const h=bed.sampleHeight(u,v);
          if(h===undefined||!free(u+anchor.x,v+anchor.z)||Math.abs(h-hit.height)>4)break;
          foot.push(Math.min(h-.35,hit.height-1.2*scale));
        }
        if(foot.length!==4)continue;
        // No overhanging crown inside a clearance mask or mapped channel.
        let clear=true;
        for(let j=12;j<shape.length;j+=3){
          const a=shape[j]*1.9,b=shape[j+2]*scale;
          const u=X+tx*a-nx*b,v=Z+tz*a-nz*b;
          if(!free(u,v)||use.waterWithin(u,v,1)||foot[(j-12)/3]>=hit.height+shape[j+1]*scale-.15){
            clear=false;break;
          }
        }
        if(!clear||!spend(s,ledgeFaces.length/3))continue;
        for(let j=0;j<shape.length;j+=3){
          const a=shape[j]*1.9,b=shape[j+2]*scale;
          const u=x+tx*a-nx*b,v=z+tz*a-nz*b;
          p.push(u,j<12?foot[j/3]:hit.height+shape[j+1]*scale,v);
          uv.push(u/600,v/600);
        }
        for(let j=0;j<ledgeFaces.length;j+=3)f.push(base+ledgeFaces[j],base+ledgeFaces[j+(side>0?1:2)],base+ledgeFaces[j+(side>0?2:1)]);
        left-=12;break;
      }
    }
  }
  if(left===triangles)return;
  mesh.positions=Float32Array.from(p);mesh.indices=Uint32Array.from(f);
  if(tile.uvs)tile.uvs=uv;
}

import type {ThingBuilder,ThingsInput} from './land-things';
/** Sample along the downhill normal so roots end in the ground even
 * where the crest turns away from the road. */
export function exposedRoots(input:ThingsInput,out:ThingBuilder){
  const {bounds,anchor,use,sampler,route,interval}=input;
  if(!route||!interval||pack4.ground==='now')return;
  const tier=groundTier(),rates=budget[pack4.ground as keyof typeof budget];
  const spend=segmentBudget(interval[0],interval[1],allocation(rates[tier<0?2:tier]).roots);
  for(let i=Math.ceil(bounds.x0/7);i*7<bounds.x1;i++)for(let j=Math.ceil(bounds.z0/7);j*7<bounds.z1;j++){
    const x=i*7,z=j*7,d=input.beyondVerge(x,z);
    if(d>55||d<6||input.taken(x,z)||use.waterWithin(x,z,2))continue;
    const kind=use.at(x,z);
    if(kind!==LAND.wood&&kind!==LAND.grassland&&kind!==LAND.coniferWood&&kind!==LAND.scrub)continue;
    const X=x-anchor.x,Z=z-anchor.z,hit=sampler.sample(X,Z);
    if(!hit||hit.normal.y<.68||hit.normal.y>.98)continue;
    const n=hit.normal,l=Math.hypot(n.x,n.z),u=n.x/l,v=n.z/l;
    const low=sampler.sampleHeight(X+u,Z+v);
    if(low===undefined||hit.height-low<.72)continue;
    const s=route.project(x,z,(interval[0]+interval[1])/2,(interval[1]-interval[0])/2+60).chainage;
    if(s<interval[0]||s>=interval[1])continue;
    out.begin(X,Z,true);
    for(const side of [-1,0,1]){
      let p={x:X,y:hit.height+.035,z:Z};
      for(let k=1;k<=5;k++){
        const a=k*.23,b=side*k*.063+.03*Math.sin(i+j+k);
        const xx=X+u*a-v*b,zz=Z+v*a+u*b,h=sampler.sampleHeight(xx,zz);
        if(h===undefined||Math.abs(p.y-h)>.85)break;
        const q={x:xx,y:h+(k===5?-.06:.041),z:zz};
        if(!spend(s,2))break;
        out.line(p,q,.048-.006*k,[88,63,41],true);p=q;
      }
    }
  }
}
