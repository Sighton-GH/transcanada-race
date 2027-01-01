import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {raceWorld,drawnTiles} from './support/ground-tiles';
import {placed} from './support/link-clearance';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {directionalBridges} from '../src/world/generated/river-structures';
import {crossSection} from '../src/world/carriageway';
import {westboundProfile} from '../src/world/westbound';
import {drawnWater} from '../scripts/audit-surfaces';

it('draws the mapped Moraine Creek below both highway decks without flooding their pavement',async()=>{
 const race=await raceWorld(),sec=race.sections.at(-1)!,r=sec.world.route,move=r.frame.transformTo(race.route.frame);
 const pair=directionalBridges[r.id]!.find(p=>p.east.way===269994566)!;
 const records=JSON.parse(readFileSync('tools/surroundings/waterway-supplements.json','utf8')) as {wayId:number;points:[number,number,number][]}[];
 const source=records.find(p=>p.wayId===356877445)!;
 const points=source.points.map(([,lat,lon])=>r.frame.toLocal({lat,lon,height:r.frame.origin.height}));
 const {tiles}=await drawnTiles([[pair.from+sec.offsetM-100,pair.to+sec.offsetM+100]]);
 const ground=new SurfaceSampler(tiles.flatMap(t=>t.surfaces.filter(s=>s.kind==='terrain').map(s=>({positions:placed(s.positions,t.anchor),indices:s.indices}))),8);
 const water=new SurfaceSampler(tiles.flatMap(t=>{
  if(!t.ground?.inland)return [];const sheet=drawnWater(t.ground.inland);return [{positions:placed(Float32Array.from(sheet.positions),t.anchor),indices:sheet.indices}];
 }),8);
 const road=new SurfaceSampler(tiles.flatMap(t=>t.surfaces.filter(s=>s.kind==='road').map(s=>({positions:placed(s.positions,t.anchor),indices:s.indices}))),8);
 const probes:{side:string;at:number;bed:number|undefined;sheet:number|undefined;deck:number|undefined}[]=[];
 for(let i=1;i<points.length;i++){
  const a=points[i-1]!,b=points[i]!,n=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/2));
  for(let j=0;j<n;j++){
   const t=(j+.5)/n,x=a.x+(b.x-a.x)*t,z=a.z+(b.z-a.z)*t,at=r.project(x,z,(pair.from+pair.to)/2,300),s=at.chainage;
   const c=crossSection(at.sample.width),w=westboundProfile(r.id,s,at.sample.width);
   const side=s>=pair.east.from+1&&s<=pair.east.to-1&&at.lateral>=c.pavedLeftM&&at.lateral<=c.pavedRightM?'east':s>=pair.west.from+1&&s<=pair.west.to-1&&w&&at.lateral>=w.pavedOuterM&&at.lateral<=w.pavedInnerM?'west':s>=pair.from&&s<=pair.to&&w&&at.lateral>w.pavedInnerM&&at.lateral<c.pavedLeftM?'median':undefined;
   if(!side)continue;const p=move.point({x,y:at.sample.y,z});
   const bed=ground.sampleHeight(p.x,p.z,p.y-100,p.y+10),sheet=water.sampleHeight(p.x,p.z,p.y-100,p.y+10),deck=road.sampleHeight(p.x,p.z,p.y-8,p.y+8);
   probes.push({side,at:s,bed,sheet,deck});
  }
 }
 const east=probes.filter(p=>p.side==='east'),west=probes.filter(p=>p.side==='west'),median=probes.filter(p=>p.side==='median');
 const missing=probes.filter(p=>p.bed===undefined||p.sheet===undefined||(p.side!=='median'&&p.deck===undefined)||(p.sheet??0)<(p.bed??0)-.05||(p.deck!==undefined&&(p.sheet??0)>p.deck-.5));
 const rises=probes.slice(1).map((p,i)=>(p.sheet??Infinity)-(probes[i]!.sheet??-Infinity));
 console.log({east:east.length,west:west.length,median:median.length,maximumRise:Math.max(...rises),missing,probes});
 expect(east.length).toBeGreaterThanOrEqual(2);expect(west.length).toBeGreaterThanOrEqual(2);expect(median.length).toBeGreaterThanOrEqual(1);expect(missing).toEqual([]);expect(Math.max(...rises)).toBeLessThan(.25);
},180000);
