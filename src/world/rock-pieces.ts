import {rockTriangles,someRock,type RockForm} from './rock-shape';
import {pack7} from '../trials/pack-7';
import {allocation,GROUND_BUDGET,segmentBudget} from './ground-budget';
import {groundTier} from './ground-tier';
import type {Bed} from './refine-ground';
import {SurfaceSampler} from './surface-sampler';
import type {WorldRoute} from './route';
import type {LandUse} from './land-use';
import {LAND} from './land-classes';
import {landHash} from './land-map';

/** A rock of the plainest shape takes this many triangles. */
export const LEAST_ROCK=rockTriangles(0);
export function outcrops(tile:Bed,route:WorldRoute,use:LandUse,from:number,to:number,triangles:number,free:(x:number,z:number)=>boolean,spend:(s:number,cost:number)=>boolean=()=>true){
  const {anchor,mesh}=tile,bed=new SurfaceSampler([mesh],12),p=Array.from(mesh.positions),f=Array.from(mesh.indices),uv=Array.from(tile.uvs??[]);
  let left=triangles;const tier=groundTier();
  const occupied:{x:number;z:number;r:number}[]=[];
  for(let s=Math.ceil((from+2)/5)*5;s<to-2&&left>=LEAST_ROCK;s+=5){
    const road=route.sample(s),tx=Math.sin(road.heading),tz=Math.cos(road.heading);
    if(road.structure==='bridge'||road.structure==='tunnel')continue;
    for(const side of [-1,1]){
      if(left<LEAST_ROCK)break;
      const nx=tz*side,nz=-tx*side;
      // Bare rock is full of blocks, woods and meadows show one now and then, and never two in a row at one height.
      const luck=landHash(Math.round(s/5),side,61);
      for(let d=road.width/2+6+14*landHash(Math.round(s/5),side,62);d<road.width/2+(pack7.canyon==="c"?125:56);d+=4){
        const X=road.x+nx*d,Z=road.z+nz*d,x=X-anchor.x,z=Z-anchor.z;
        const hit=bed.sample(x,z);
        if(!hit||hit.height+anchor.y<road.y+2||Math.abs(hit.normal.y)>.865||use.waterWithin(X,Z,4))continue;
        if(!free(X,Z)||!free(X-nx*2,Z-nz*2)||!free(X+tx*2,Z+tz*2)||!free(X-tx*2,Z-tz*2))continue;
        const kind=use.at(X,Z),rock=kind===LAND.rock||kind===LAND.bare;
        if(luck>(rock?(pack7.canyon==="c"?.94:.7):.07))continue;
        const mark=Math.round(s/5),luckOf=(k:number)=>landHash(mark,side,k),scale=(rock?1.55:1.08)*(.65+.7*luckOf(63)),long=1.3+1.5*luckOf(64),toe=d<road.width/2+12;
        const form:RockForm=rock?luckOf(66)<.6?'ledge':'block':toe||luckOf(66)<.45?'block':'boulder';
        // Finer beside the road, plainer up the bank, and by what the graphics level and this stretch can spare.
        let lod=Math.min(tier-1,d<road.width/2+20?2:d<road.width/2+36?1:0);
        while(lod>0&&left<rockTriangles(lod)*2)lod--;
        const along=form==='boulder'?scale*(.9+.5*luckOf(67)):long;
        if(!stand(X,Z,hit.height,along,scale,form,luckOf(65),lod))continue;
        // What fell off it lies at its foot.
        if(tier>1)for(let k=0,most=Math.floor(luckOf(68)*(rock?4:3));k<most;k++){
          const size=scale*(.16+.2*luckOf(70+k)),a=long*(luckOf(75+k)*2.4-1.2),b=scale*(1.15+.9*luckOf(80+k)),u=X+tx*a-nx*b,v=Z+tz*a-nz*b,h=bed.sampleHeight(u-anchor.x,v-anchor.z);
          if(h!==undefined&&(u-road.x)*nx+(v-road.z)*nz>road.width/2+4.5)stand(u,v,h+size*.35,size*(1+.4*luckOf(85+k)),size,'block',luckOf(90+k),0);
        }
        break;
        /** Puts a rock with its middle at x, z and that height, or says that there is no room for it. */
        function stand(atX:number,atZ:number,height:number,longM:number,sizeM:number,kindOf:RockForm,which:number,level:number):boolean{
          const radius=Math.max(longM,sizeM);
          if(occupied.some(q=>(q.x-atX)**2+(q.z-atZ)**2<(.8*(radius+q.r))**2))return false;
          const {points,faces,sides}=someRock(kindOf,which,level),at:number[]=[];
          for(let j=0;j<points.length;j+=3){
            const a=points[j]!*longM,b=points[j+2]!*sizeM,u=atX+tx*a-nx*b,v=atZ+tz*a-nz*b;let y=height+points[j+1]!*sizeM;
            // No crown leans into the road's clear space or over a mapped channel, and every foot is in the ground.
            if(!free(u,v)||use.waterWithin(u,v,1))return false;
            if(j<sides*3){
              const h=bed.sampleHeight(u-anchor.x,v-anchor.z);if(h===undefined||Math.abs(h-height)>4)return false;
              y=Math.min(h-.35,y-.2*sizeM);
            }else if(j>=points.length-sides*3&&y<at[j%(sides*3)+1]!+.15)return false;
            at.push(u-anchor.x,y,v-anchor.z);
          }
          const cost=faces.length/3;if(left<cost||!spend(s,cost))return false;
          left-=cost;occupied.push({x:atX,z:atZ,r:radius});
          // Rock breaks along edges: every face has corners of its own.
          for(let k=0;k<faces.length;k+=3){
            const base=p.length/3;
            for(let c=0;c<3;c++){const i=faces[k+c]!*3;p.push(at[i]!,at[i+1]!,at[i+2]!);uv.push(at[i]!/600,at[i+2]!/600);}
            f.push(base,base+(side>0?1:2),base+(side>0?2:1));
          }
          return true;
        }
      }
    }
  }
  if(left===triangles)return;
  mesh.blocks=[mesh.positions.length/3,p.length/3];
  mesh.positions=Float32Array.from(p);mesh.indices=Uint32Array.from(f);
  if(tile.uvs)tile.uvs=uv;
}

import type {ThingBuilder,ThingsInput} from './land-things';
/** Sample along the downhill normal so roots end in the ground even
 * where the crest turns away from the road. */
export function exposedRoots(input:ThingsInput,out:ThingBuilder){
  const {bounds,anchor,use,sampler,route,interval}=input;
  if(!route||!interval)return;
  const {roots}=allocation(GROUND_BUDGET[groundTier()]!);
  if(!roots)return;
  const spend=segmentBudget(interval[0],interval[1],roots);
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
