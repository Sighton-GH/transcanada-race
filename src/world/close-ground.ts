import {outcrops} from './rock-pieces';
import {pack4,groundTier} from '../trials/pack-4';
import {refine,type Bed} from './refine-ground';
import {sceneryFor,zoneAt} from './canyon-scenery';
import {groundCoverGroups} from './ground-cover';
import type {WorldRoute} from './route';
import type {LandUse} from './land-use';
import {LAND} from './land-classes';

// Additional triangles per 100 m. Minimum, Low, Medium, High, Ultra, Extreme.
export const budget={a:[320,600,1250,2200,3400,4600],b:[480,900,1800,3200,4800,6400],c:[240,460,920,1600,2400,3200]};
export function segmentBudget(from:number,to:number,rate:number){
  const start=Math.floor(from/100),n=Math.max(1,Math.ceil(to/100)-start);
  const remaining=Int32Array.from({length:n},(_,i)=>{
    const left=(start+i)*100;
    return Math.floor(rate*(Math.min(to,left+100)-Math.max(from,left))/100);
  });
  return (s:number,cost:number)=>{
    const j=Math.max(0,Math.min(n-1,Math.floor(s/100)-start));
    if(cost>remaining[j])return false;
    remaining[j]-=cost;
    return true;
  };
}
export function ditch(d:number){
  return -.44*Math.max(0,Math.min(1,(d-1.2)/1.5,(5.8-d)/2))+.055*Math.max(0,1-Math.abs(d-1.1));
}
type Near=(x:number,z:number)=>{chainage:number;beyond:number};
export function closeGround(tile:Bed,route:WorldRoute,use:LandUse,from:number,to:number,near:Near,free:(x:number,z:number)=>boolean){
  const ledges=[0,.22,.28,.19,-.08,-.13,.04,.13];
  const mode=pack4.ground as keyof typeof budget;
  if(!Object.hasOwn(budget,mode))return;
  const tier=groundTier();
  const limit=Math.floor(budget[mode][tier<0?2:tier]*(to-from)/200);
  const spend=segmentBudget(from,to,budget[mode][tier<0?2:tier]);
  const {mesh,anchor}=tile,spec=sceneryFor(route.id);
  const coarse:number[]=[],start=mesh.indices.length;
  if(mode==='a'){
    // Work on a separate strip, retaining the original vertex ids at its seam.
    const fine:number[]=[],p=mesh.positions,f=mesh.indices;
    const distances=new Float32Array(p.length/3);
    for(let k=0;k<distances.length;k++)distances[k]=near(p[3*k]+anchor.x,p[3*k+2]+anchor.z).beyond;
    for(let k=0;k<f.length;k+=3){
      const a=f[k],b=f[k+1],c=f[k+2];
      (Math.min(distances[a],distances[b],distances[c])<60?fine:coarse).push(a,b,c);
    }
    mesh.indices=Uint32Array.from(fine);
  }
  refine(tile,6,(x,z,len,slope,ax,az,bx,bz)=>{
    const {chainage,beyond:d}=near(x,z);
    const split=(fraction:number)=>spend(chainage,2)?fraction:0;
    if(d>60+len/2||d< -len/2)return 0;
    if(mode==="c")return slope>.32&&len>2?split(.5):0;
    if(mode==="b")return len>Math.max(1,(2+d*.14)/(1+Math.min(2,slope*2)))?split(.5):0;
    if(mode==='a'){
      const l=near(ax,az).beyond,r=near(bx,bz).beyond;
      if(l>=60&&r>=60)return 0;
      for(const edge of [5.8,2.7,3.8,1.2,12,24,42,60]){
        const t=(edge-l)/(r-l);
        if(t>.08&&t<.92&&len>1)return split(t);
      }
      return len>(d<10?2.5:8)?split(.5):0;
    }
    return 0;
  },mode==='c'?Math.floor(limit*.55):limit);
  if(coarse.length)mesh.indices=Uint32Array.from([...mesh.indices,...coarse]);
  const p=mesh.positions;
  for(let i=0;i<p.length;i+=3){
    const x=p[i]+anchor.x,z=p[i+2]+anchor.z,{chainage:s,beyond:d}=near(x,z);
    if(d<.5||d>=60||!free(x,z)||use.waterWithin(x,z,3))continue;
    const road=route.sample(s);
    if(road.structure==='bridge'||road.structure==='tunnel')continue;
    const h=p[i+1]+anchor.y-road.y;
    const region=use.region(x,z),dry=region==='dry-thompson'||region==='thompson-canyon';
    const hard=use.at(x,z)===LAND.rock||spec&&String(zoneAt(spec,s,.5).rock).includes('granite');
    const fade=Math.min(1,(60-d)/8),phase=x*.7+z*.31;
    let offset=ditch(d)*(dry?.65:1);
    if(h>d*.38&&d>5){
      if(mode==="c")offset+=ledges[Math.floor((h+Math.sin(s*.3))*2)&7];
      const pitch=hard?5:3.2;
      const layer=h/pitch+.06*Math.sin(phase);
      const bench=Math.max(0,1-Math.abs(layer-Math.round(layer))*6);
      offset+=bench*.34+.065*Math.sin(phase*6)+.12*Math.cos(phase);
      if(h<5)offset+=.16*Math.abs(Math.sin(x*3+z));
    }else if(h< -2)offset+=.08*Math.sin(phase)*Math.min(1,d/12);
    p[i+1]+=fade*offset;
  }
  if(mode==='c')outcrops(tile,route,use,from,to,2*limit-(mesh.indices.length-start)/3,free,spend);
  mesh.groundCover=groundCoverGroups(spec,route,mesh.positions,mesh.indices,anchor,[from,to]);
}
