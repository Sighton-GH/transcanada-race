import {expect,it} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {cableSupportedSpans,signatureBridgesFor} from '../src/world/highway-structures';
import {crossSection} from '../src/world/carriageway';
import {oppositeAt} from '../src/world/medians';

it('streams the cable-supported Port Mann unit without generic columns beneath the highway lanes',async()=>{
 const {race,tiles}=await drawnTiles([[45385,46236]]),r=race.sections[0]!.world.route,toLocal=race.route.frame.transformTo(r.frame);
 const b=signatureBridgesFor(r).find(x=>x.kind==='cable-stayed')!,[from,to]=cableSupportedSpans(r)[0]!;
 let checked=0,deck=0;const violations:unknown[]=[];
 for(const tile of tiles)for(const surface of tile.surfaces.filter(s=>s.kind==='structure')){
  for(let i=0;i<surface.positions.length;i+=3){
   const p=toLocal.point({x:tile.anchor.x+surface.positions[i]!,y:tile.anchor.y+surface.positions[i+1]!,z:tile.anchor.z+surface.positions[i+2]!});
   const at=r.project(p.x,p.z,(from+to)/2,850),s=at.chainage;
   if(s<=from+12||s>=to-12||b.towersM.some(t=>Math.abs(s-t)<15))continue;
   const east=crossSection(at.sample.width),west=oppositeAt(r,s,at.sample.width),d=at.lateral;
   // Leave the outer parapets, central tower, and unrelated lower road
   // geometry to their own checks; this is the under-deck vehicle envelope.
   if(d<west.pavedOuterM-2||d>east.pavedRightM+2)continue;
   checked++;const below=at.sample.y-p.y;
   if(below>0&&below<3)deck++;
   if(below>6&&(d>east.pavedLeftM+.5&&d<east.pavedRightM-.5||d>west.pavedOuterM+.5&&d<west.pavedInnerM-.5))violations.push({s,d,below});
  }
 }
 const south=b.towersM[1]!,p=r.sample(south),east=crossSection(p.width),west=oppositeAt(r,south,p.width),median=(east.pavedLeftM+west.pavedInnerM)/2,x=p.x+Math.cos(p.heading)*median,z=p.z-Math.sin(p.heading)*median;
 let railNear=Infinity,railSections=0;
 for(const tile of tiles)for(const rail of tile.ground?.things?.rails??[]){
  const pts=rail.points;for(let i=3;i<pts.length;i+=3){const a=toLocal.point({x:tile.anchor.x+pts[i-3]!,y:tile.anchor.y+pts[i-2]!,z:tile.anchor.z+pts[i-1]!}),b=toLocal.point({x:tile.anchor.x+pts[i]!,y:tile.anchor.y+pts[i+1]!,z:tile.anchor.z+pts[i+2]!}),dx=b.x-a.x,dz=b.z-a.z,t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz||1))),d=Math.hypot(x-a.x-t*dx,z-a.z-t*dz);railNear=Math.min(railNear,d);if(d<80)railSections++;}
 }
 console.log({checked,deck,violations:violations.length,witnesses:violations.slice(0,10),railNear,railSections});
 expect(railSections).toBeGreaterThan(10);expect(railNear).toBeGreaterThan(Math.hypot(3.2,7)+2.3);
 expect(checked).toBeGreaterThan(100);expect(deck).toBeGreaterThan(50);expect(violations).toEqual([]);
},180000);
