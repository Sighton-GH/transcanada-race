import {expect,it} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {LocalFrame} from '../src/world/geodesy';
import {MeshHeights,NaturalGround} from '../src/world/natural-ground';
import {fraserWestBankSampler} from '../src/world/fraser-west-bank-sampler';
import {drawnWater,hangingWater} from '../scripts/audit-surfaces';

const source=[
 {lat:49.76887458629472,lon:-121.44407509745538,height:75.40093330759555},
 {lat:49.76888139376494,lon:-121.44407258966385,height:75.45978384651244},
 {lat:49.76886509915959,lon:-121.44408721921533,height:75.67894821427763},
 {lat:49.772481357227925,lon:-121.44066047575288,height:99.3441666495055},
 {lat:49.77249165747276,lon:-121.4406575329799,height:100.00006225332618},
 {lat:49.77247048392091,lon:-121.44066548495707,height:98.54462597705424}
];
it('carries the native survey into the rendered far west bank and its mapped stream',async()=>{
 const {race,tiles}=await drawnTiles([[223000,223700]]);
 const tile=tiles.find(t=>t.id==='hwy1-hope-cache-creek-023')!,g=tile.ground!;
 expect(g.inland).toBeDefined();
 const ground=new SurfaceSampler([g],24),sheet=drawnWater(g.inland!),water=new SurfaceSampler([sheet],24);
 for(const p of source){
  const q=race.route.frame.toLocal(p),y=ground.sampleHeight(q.x-tile.anchor.x,q.z-tile.anchor.z);
  expect(y).toBeDefined();
  const actual=race.route.frame.toGlobal({...q,y:y!+tile.anchor.y}).height;
  if(process.env.TCR_AUDIT_FRASER==='1')console.log(JSON.stringify({source:p,actual}));
  expect(Math.abs(actual-p.height)).toBeLessThan(20);
 }
 for(const p of [source[0]!,source[3]!]){
  const q=race.route.frame.toLocal(p),x=q.x-tile.anchor.x,z=q.z-tile.anchor.z;
  let hasWater=false;
  for(let dx=-6;dx<=6;dx+=.5)for(let dz=-6;dz<=6;dz+=.5)if(water.sampleHeight(x+dx,z+dz)!==undefined)hasWater=true;
  expect(hasWater).toBe(true);
 }
 const hanging=hangingWater(g,sheet);
 if(process.env.TCR_AUDIT_FRASER==='1')console.log(JSON.stringify({hanging}));
 expect(hanging.count).toBe(0);
},120000);

it('selects only the relevant source and smoothly keeps fallback beyond the crop',()=>{
 const p=source[0]!,frame=new LocalFrame(p);
 const sampler=fraserWestBankSampler('hwy1-hope-cache-creek-dev-v1',p)!;
 expect(Math.abs(sampler(0,0,157))).toBeLessThan(8);
 const outside=frame.toLocal({lat:49.777,lon:-121.44407509745538,height:75.4});
 expect(sampler(outside.x,outside.z,157)).toBe(157);
 expect(fraserWestBankSampler('other',p)).toBeUndefined();
});


it('does not override either own or neighbouring surveyed triangles',()=>{
 const mesh={positions:[0,10,0,20,10,0,0,10,20],indices:[0,2,1],anchor:{x:0,y:0,z:0}};
 const neighbour={...mesh,anchor:{x:40,y:0,z:0}};
 const base=new NaturalGround(new MeshHeights(mesh),mesh,[new MeshHeights(neighbour)],()=>100);
 let calls=0;
 const changed=new NaturalGround(new MeshHeights(mesh),mesh,[new MeshHeights(neighbour)],()=>100,(x,z,y)=>{calls++;return y-30;});
 expect(changed.at(2,2)).toEqual(base.at(2,2));
 expect(changed.at(42,2)).toEqual(base.at(42,2));
 expect(calls).toBe(0);
 expect(changed.at(30,40)!.height).toBeCloseTo(base.at(30,40)!.height-30,8);
 expect(calls).toBe(1);
});
