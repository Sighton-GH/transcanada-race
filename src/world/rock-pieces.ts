import {stoneAtlas,restingChip,chipFaces} from './rock-rings';
import {pack7} from '../trials/pack-7';
import {allocation,GROUND_BUDGET,segmentBudget} from './ground-budget';
import {groundTier} from './ground-tier';
import type {Bed} from './refine-ground';
import {SurfaceSampler} from './surface-sampler';
import type {WorldRoute} from './route';
import type {LandUse} from './land-use';
import {LAND} from './land-classes';
import {landHash} from './land-map';

// Local axes follow the contour, up and outward. The broad bottom ring
// extends into the bank and has no underside. Every side has corners of its own: rock breaks along edges.
export const ledgeFaces=[[4,7,6,5],[0,4,5,1],[1,5,6,2],[2,6,7,3],[3,7,4,0]] as const;
/** A block takes this many triangles. */
const BLOCK=ledgeFaces.length*2;
export const ledgeShapes=[
 [-1,-1,-1,1,-1,-1,.83,-1,.86,-.92,-1,1,-.92,.65,-.9,.78,.88,-1,.72,.68,.77,-.82,.57,.86],
 [-1,-1,-1,.94,-1,-1,1,-1,.78,-.76,-1,.92,-.7,.93,-1,.9,.98,-.94,.66,.55,.47,-.83,.4,.57],
 [-1,-1,-1,1,-1,-1,.88,-1,1,-.85,-1,.77,-.8,.43,-1,.93,.74,-1,.61,.34,.94,-.98,.31,.79],
] as const;
export function outcrops(tile:Bed,route:WorldRoute,use:LandUse,from:number,to:number,triangles:number,free:(x:number,z:number)=>boolean,spend:(s:number,cost:number)=>boolean=()=>true){
  const {anchor,mesh}=tile,bed=new SurfaceSampler([mesh],12),p=Array.from(mesh.positions),f=Array.from(mesh.indices),uv=Array.from(tile.uvs??[]);
  let left=triangles;
  const occupied:{x:number;z:number;r:number}[]=[];
  for(let s=Math.ceil((from+2)/5)*5;s<to-2&&left>=BLOCK;s+=5){
    const road=route.sample(s),tx=Math.sin(road.heading),tz=Math.cos(road.heading);
    if(road.structure==='bridge'||road.structure==='tunnel')continue;
    for(const side of [-1,1]){
      if(left<BLOCK)break;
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
        const high=use.region(X,Z)==='rockies';
        const shape=ledgeShapes[rock?0:high?1:2],scale=(rock?1.55:1.08)*(.65+.7*landHash(Math.round(s/5),side,63)),long=1.3+1.5*landHash(Math.round(s/5),side,64);
        const foot:number[]=[];
        for(let j=0;j<12;j+=3){
          const a=shape[j]*long,b=shape[j+2]*scale;
          const u=x+tx*a-nx*b,v=z+tz*a-nz*b;
          const h=bed.sampleHeight(u,v);
          if(h===undefined||!free(u+anchor.x,v+anchor.z)||Math.abs(h-hit.height)>4)break;
          foot.push(Math.min(h-.35,hit.height-1.2*scale));
        }
        if(foot.length!==4)continue;
        // No overhanging crown inside a clearance mask or mapped channel.
        let clear=true;
        for(let j=12;j<shape.length;j+=3){
          const a=shape[j]*long,b=shape[j+2]*scale;
          const u=X+tx*a-nx*b,v=Z+tz*a-nz*b;
          if(!free(u,v)||use.waterWithin(u,v,1)||foot[(j-12)/3]>=hit.height+shape[j+1]*scale-.15){
            clear=false;break;
          }
        }
        if(!clear)continue;
        const detailed=pack7.rock!=='now'||pack7.canyon==='d',radius=Math.hypot(long*1.25,scale);
        if(detailed&&occupied.some(q=>(q.x-x)**2+(q.z-z)**2<(radius+q.r)**2))continue;
        const seed=landHash(Math.round(s/5),side,91);
        const form=!rock?6+Math.floor(seed*2):d<road.width/2+12?8+Math.floor(seed*2):(high?0:3)+Math.floor(seed*3);
        let lod=detailed?Math.min(groundTier(),d<(pack7.rock==='b'?30:20)?2:d<44?1:0):0;
        while(lod>0&&left<[10,18,34][lod])lod--;
        const rings=detailed?stoneAtlas[form][lod]:[shape.slice(0,12),shape.slice(12)];
        if(detailed&&rings.some(ring=>[0,3,6,9].some(j=>{
          const u=X+tx*ring[j]*long-nx*ring[j+2]*scale,v=Z+tz*ring[j]*long-nz*ring[j+2]*scale;
          return !free(u,v)||use.waterWithin(u,v,1);
        })))continue;
        const cost=8*(rings.length-1)+2;
        if(!spend(s,cost))continue;
        if(detailed)occupied.push({x,z,r:radius});
        for(let layer=1;layer<rings.length;layer++)for(const quad of ledgeFaces){
          if(quad===ledgeFaces[0]&&layer!==rings.length-1)continue;
          const base=p.length/3;
          for(const corner of quad){
            const level=layer-(corner<4?1:0),j=corner%4*3,ring=rings[level];
            const a=ring[j]*long,b=ring[j+2]*scale;
            const u=x+tx*a-nx*b,v=z+tz*a-nz*b;
            p.push(u,!level?foot[corner]:hit.height+ring[j+1]*scale,v);
            uv.push(u/600,v/600);
          }
          for(const [m,n] of [[1,2],[2,3]])f.push(base,base+(side>0?m:n),base+(side>0?n:m));
        }
        left-=cost;
        if((pack7.rock==='c'||pack7.canyon==='d')&&d<44&&Math.abs(hit.normal.y)>.4){
          const top=rings.at(-1)!;
          const crown=(i:number)=>{
            const a=top[i*3]*long,b=top[i*3+2]*scale;
            return [x+tx*a-nx*b,hit.height+top[i*3+1]*scale,z+tz*a-nz*b];
          };
          for(const tri of [[0,3,2],[0,2,1]]){
            if(left<chipFaces.length)break;
            const [a,b,c]=tri.map(crown);
            if(Math.max(a[1],b[1],c[1])-Math.min(a[1],b[1],c[1])>.72)continue;
            const chip=restingChip(a,b,c,scale*(.19+.24*seed));
            if(chip.some(v=>!free(v[0]+anchor.x,v[2]+anchor.z))||!spend(s,chipFaces.length))continue;
            for(const face of chipFaces){
              const base=p.length/3;
              for(const i of face){const q=chip[i];p.push(...q);uv.push(q[0]/600,q[2]/600);}
              f.push(base,base+(side>0?1:2),base+(side>0?2:1));
            }
            left-=chipFaces.length;
          }
        }
        break;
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
