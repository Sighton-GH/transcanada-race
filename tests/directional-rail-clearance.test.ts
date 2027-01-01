import {expect,it} from 'vitest';
import {raceWorld,drawnTiles} from './support/ground-tiles';
import {directionalBridges} from '../src/world/generated/river-structures';
import {mappedDeckSides} from '../src/world/directional-bridges';
import {crossSection} from '../src/world/carriageway';
import {westboundProfile} from '../src/world/westbound';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {placed} from './support/link-clearance';

type V=[number,number,number];
// Triangle vs a finite clearance prism, including vertical pier/abutment
// walls which a vertical ground-height ray would fail to detect.
function intersects(triangle:V[],half:V){
 let poly=triangle;
 for(const k of [0,1,2] as const)for(const sign of [-1,1] as const){
  const result:V[]=[];for(let j=0;j<poly.length;j++){
   const a=poly[j]!,b=poly[(j+1)%poly.length]!,da=half[k]-sign*a[k],db=half[k]-sign*b[k];
   if(da>=0)result.push(a);if((da>=0)!==(db>=0)){const t=da/(da-db);result.push(a.map((x,i)=>x+t*(b[i]!-x)) as V);}
  }poly=result;if(!poly.length)return false;
 }
 return poly.length>0;
}
it('keeps the mapped rail corridors below both skew highway bridges clear of deck blocks and piers',async()=>{
 const race=await raceWorld(),sec=race.sections.at(-1)!,local=sec.world.route,pairs=directionalBridges[local.id]!.filter(p=>p.rail.length),toRace=local.frame.transformTo(race.route.frame),toLocal=race.route.frame.transformTo(local.frame);
 const {tiles}=await drawnTiles(pairs.map(p=>[p.from+sec.offsetM-35,p.to+sec.offsetM+35] as const));
 const terrain=new SurfaceSampler(tiles.flatMap(t=>t.surfaces.filter(s=>s.kind==='terrain').map(s=>({positions:placed(s.positions,t.anchor),indices:s.indices}))),16);
 const solids=tiles.flatMap(t=>t.surfaces.filter(s=>['structure','weathering-steel'].includes(s.kind)).map(s=>{
  const p=s.positions,out=new Float64Array(p.length);for(let i=0;i<p.length;i+=3){const q=toLocal.point({x:p[i]!+t.anchor.x,y:p[i+1]!+t.anchor.y,z:p[i+2]!+t.anchor.z});out.set([q.x,q.y,q.z],i);}return {positions:out,indices:s.indices};
 }));
 const trackSegments=tiles.flatMap(t=>(t.ground?.things?.rails??[]).flatMap(rail=>{
  const a=rail.points,pts=Array.from({length:a.length/3},(_,i)=>toLocal.point({x:a[3*i]!+t.anchor.x,y:a[3*i+1]!+t.anchor.y,z:a[3*i+2]!+t.anchor.z}));
  return pts.slice(1).map((p,i)=>[pts[i]!,p] as const);
 }));
 const blocked:unknown[]=[],missingTrack:unknown[]=[],missingGround:unknown[]=[],heads:number[]=[],railHeights:number[]=[];let samples=0;
 for(const p of pairs)for(const [ax,az,bx,bz] of p.rail){
  const dx=bx-ax,dz=bz-az,length=Math.hypot(dx,dz);if(length<.01)continue;
  const ux=dx/length,uz=dz/length,vx=uz,vz=-ux,n=Math.ceil(length/2);
  for(let k=0;k<n;k++){
   const t=(k+.5)/n,x=ax+t*dx,z=az+t*dz,at=local.project(x,z,(p.from+p.to)/2,250),s=at.chainage,d=at.lateral;
   const sides=mappedDeckSides(local,s);if(!sides)continue;
   const c=crossSection(at.sample.width),w=westboundProfile(local.id,s,at.sample.width);
   if(!(sides.east&&d>=c.vergeLeftM&&d<=c.vergeRightM||sides.west&&w&&d>=w.vergeOuterM&&d<=w.pavedInnerM+.3))continue;
   const raw=sec.world.terrain.sampleHeight(x,z);if(raw===undefined){missingGround.push({x,z,s,stage:"source"});continue;}
   const gp=toRace.point({x,y:raw,z}),ground=terrain.sampleHeight(gp.x,gp.z,gp.y-30,gp.y+30);if(ground===undefined){missingGround.push({x,z,s,stage:"streamed"});continue;}
   const base=toLocal.point({x:gp.x,y:ground,z:gp.z}).y;
   heads.push(at.sample.y-base);samples++;
   // The rendered track must be present as well as the clear empty space.
   let nearest=Infinity,top=0;
   for(const [a,b] of trackSegments){const dx=b.x-a.x,dz=b.z-a.z,t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz||1))),distance=Math.hypot(x-a.x-t*dx,z-a.z-t*dz);if(distance<nearest){nearest=distance;top=a.y+(b.y-a.y)*t;}}
   if(nearest>3||!Number.isFinite(top))missingTrack.push({s,nearest});else railHeights.push(top-base);
   // Rail geometry is 0.5m above its smoothed bed, which may sit 0.25m
   // above local ground. Test 6.7m above that conservative rail top,
   // not a certified railway clearance survey. Half-width 3.2m.
   const upper=Math.max(7.45, nearest<=3?top-base+6.7:7.45);
   const centre=base+(upper+.2)/2,half:V=[length/n/2,3.2,(upper-.2)/2];
   let fail=false;
   for(const mesh of solids){
    const make=(i:number):V=>{const xx=mesh.positions[i*3]!-x,zz=mesh.positions[i*3+2]!-z;return [xx*ux+zz*uz,xx*vx+zz*vz,mesh.positions[i*3+1]!-centre];};
    for(let j=0;j<mesh.indices.length;j+=3){
     const a=make(mesh.indices[j]!),b=make(mesh.indices[j+1]!),c=make(mesh.indices[j+2]!);
     if([0,1,2].some(k=>Math.min(a[k]!,b[k]!,c[k]!)>half[k]!||Math.max(a[k]!,b[k]!,c[k]!)< -half[k]!))continue;
     if(intersects([a,b,c],half)){fail=true;break;}
    }if(fail)break;
   }
   if(fail)blocked.push({local:s,x,z,base,road:at.sample.y,head:at.sample.y-base});
  }
 }
 console.log({samples,minimumRoadAboveRailBed:Math.min(...heads),blocked:blocked.slice(0,15),blockedCount:blocked.length,missingTrack,missingGround,highestRailAboveBed:Math.max(...railHeights)});expect(samples).toBeGreaterThanOrEqual(56);expect(missingGround).toEqual([]);expect(blocked).toEqual([]);expect(missingTrack).toEqual([]);expect(Math.min(...railHeights)).toBeGreaterThan(-.15);
},240000);
