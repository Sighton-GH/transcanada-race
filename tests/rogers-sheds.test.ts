import { expect, it } from 'vitest';
import { tunnelPieces } from '../src/render/look/tunnels';
import { sheds } from '../src/world/generated/pass-structures';
import { buildStructureTile, coveredSpans, insideTunnel } from '../src/world/highway-structures';
import { frameAt } from '../src/world/interchanges';
import { oppositeAt } from '../src/world/medians';
import { raceWorld } from './support/ground-tiles';

it('G03 keeps all five divided Rogers Pass sheds roofed over both roads', async () => {
  const race = await raceWorld(), pass = race.sections.find(s => s.leg.id === 'revelstoke-golden')!;
  const { world: { route } } = pass, five = sheds.filter(d => d.from >= 70_000 && d.from < 74_000);
  expect(five).toHaveLength(5);
  const pieces = tunnelPieces(race.route);
  for (const { from, to } of five) {
    const s = (from + to) / 2, width = route.sample(s).width, far = oppositeAt(route, s, width).pavedOuterM;
    expect(route.hasOppositeCarriageway(s)).toBe(true);
    // A snow shed, not the twin arch of a wildlife crossing.
    expect(coveredSpans(route).some(([a, b]) => a < to && b > from)).toBe(false);
    const f = frameAt(route, s), anchor = route.sample(s), roof: number[] = [];
    const { structure: { positions: p } } = buildStructureTile({ route, anchor, interval: [from, to] });
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i]! + anchor.x - f.x, z = p[i + 2]! + anchor.z - f.z;
      if (Math.abs(x * f.tx + z * f.tz) < 8 && p[i + 1]! > 6) roof.push(x * f.nx + z * f.nz);
    }
    expect(Math.min(...roof)).toBeLessThan(far);
    expect(Math.max(...roof)).toBeGreaterThan(width / 2);
    // Both directions are inside it, and it is lit as one shed.
    expect(insideTunnel(race.route, s + pass.offsetM, -far - 2, 3, race.route.sample(s + pass.offsetM).y)).toBe(true);
    const lit = pieces.filter(q => q.length === to - from && q.lining === 'shed' && q.openSide!==undefined);
    expect(lit.length).toBeGreaterThan(0);
    for (const q of lit) expect(q.halfWidthM).toBeGreaterThan((width / 2 - far) / 2);
  }
}, 120_000);

it('places real central supports in all five Parks Canada galleries, outside both paved carriageways',async()=>{
 const race=await raceWorld(),route=race.sections.find(s=>s.leg.id==='revelstoke-golden')!.world.route;
 const {crossSection}=await import('../src/world/carriageway');
 for(const {from,to} of sheds.filter(d=>d.from>=70_000&&d.from<74_000)){
  const anchor=route.sample(from),{structure}=buildStructureTile({route,anchor,interval:[from,to]});
  const p=structure.positions;let medianLow=0,medianHigh=0;
  for(let i=0;i<p.length;i+=3){
   const q=route.project(anchor.x+p[i]!,anchor.z+p[i+2]!,from,to-from+20);
   const section=crossSection(q.sample.width),other=oppositeAt(route,q.chainage,q.sample.width),east=section.pavedLeftM,west=other.pavedInnerM;
   const h=anchor.y+p[i+1]!-q.sample.y;
   if(h<5){
    expect(q.lateral<other.pavedOuterM+.05||q.lateral>section.pavedRightM-.05||q.lateral>west+.05&&q.lateral<east-.05,String(from)+' lateral '+q.lateral).toBe(true);
   }
   if(q.lateral>west+.05&&q.lateral<east-.05){
    if(h<1)medianLow++;
    else if(h>5.5&&h<6.5)medianHigh++;
   }
  }
  expect(medianLow, String(from)).toBeGreaterThan(20);
  expect(medianHigh, String(from)).toBeGreaterThan(20);
 }
},120_000);

it('installs the actual median columns as both drawn and solid streamed geometry',async()=>{
 const {drawnTiles}=await import('./support/ground-tiles'),{createHash}=await import('node:crypto'),{crossSection}=await import('../src/world/carriageway');
 const hash=(a:Float32Array,b:ArrayLike<number>)=>createHash('sha256').update(Buffer.from(a.buffer,a.byteOffset,a.byteLength)).update(Buffer.from(Uint32Array.from(b).buffer)).digest('hex');
 const collision=new Set<string>(),at=729_020;
 const {race,tiles}=await drawnTiles([[at-25,at+25]],(mesh,terrain)=>{if(!terrain)collision.add(hash(mesh.positions,mesh.indices));});
 let columnVertices=0;
 for(const tile of tiles)for(const surf of tile.surfaces){
  if(surf.kind!=='structure')continue;
  let hits=0;const p=surf.positions;
  for(let i=0;i<p.length;i+=3){
   const q=race.route.project(p[i]!+tile.anchor.x,p[i+2]!+tile.anchor.z,at,150);
   if(Math.abs(q.chainage-at)>30)continue;
   const east=crossSection(q.sample.width).pavedLeftM,west=oppositeAt(race.route,q.chainage,q.sample.width).pavedInnerM;
   if(q.lateral>west+.05&&q.lateral<east-.05&&p[i+1]!+tile.anchor.y-q.sample.y<1)hits++;
  }
  if(hits){expect(collision.has(hash(p,surf.indices))).toBe(true);columnVertices+=hits;}
 }
 expect(columnVertices).toBeGreaterThan(20);
},180_000);

it('streams the real Rogers Pass timber screens with identical collision and render surfaces',async()=>{
 const {drawnTiles}=await import('./support/ground-tiles'),{createHash}=await import('node:crypto'),{crossSection}=await import('../src/world/carriageway');
 const hash=(a:Float32Array,b:ArrayLike<number>)=>createHash('sha256').update(Buffer.from(a.buffer,a.byteOffset,a.byteLength)).update(Buffer.from(Uint32Array.from(b).buffer)).digest('hex');
 const collision=new Set<string>(),at=729_020;
 const {race,tiles}=await drawnTiles([[at-25,at+25]],(mesh,terrain)=>{if(!terrain)collision.add(hash(mesh.positions,mesh.indices));});
 let checked=0;
 for(const tile of tiles)for(const surf of tile.surfaces){
  if(surf.kind!=='shed-timber')continue;
  expect(collision.has(hash(surf.positions,surf.indices))).toBe(true);
  for(let i=0;i<surf.positions.length;i+=3){
   const p=surf.positions,q=race.route.project(p[i]!+tile.anchor.x,p[i+2]!+tile.anchor.z,at,200);
   if(Math.abs(q.chainage-at)<35){expect(q.lateral).toBeGreaterThan(crossSection(q.sample.width).pavedRightM);checked++;}
  }
 }
 expect(checked).toBeGreaterThan(100);
},180000);
