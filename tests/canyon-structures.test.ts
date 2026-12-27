import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
// @ts-expect-error Offline compiler.
import { compile, output, phaseFour } from '../scripts/canyon-structures.mjs';
// @ts-expect-error OSM input.
import { roads } from '../scripts/east-structures.mjs';
import { canyon } from '../src/world/generated/canyon-structures';
import { buildCanyon } from '../src/world/canyon';
import { linkOpenings } from '../src/world/road-links';
import { MeshBuilder } from '../src/world/interchanges';
import { buildStructureTile } from '../src/world/highway-structures';
import { raceWorld } from './support/ground-tiles';

it('keeps the thirteen decks ordered on the packaged and OSM eastbound lines', () => {
  expect(readFileSync(output,'utf8')).toBe(compile());
  const ids = [498383478,498383467,498383469,498383450,1228968356,1228968358,498383456,1228968359,1228968361,1228968363,1228968365,1228968368,498383451,1228968370];
  const ways = roads();
  const points: {lat:number;lon:number;chainage:number}[] = [];
  for (const id of ids) for (const [lat,lon] of ways.find((w:{id:number})=>w.id===id).points) {
    const p=points.at(-1), step=p?Math.hypot((lat-p.lat)*111200,(lon-p.lon)*69600):0;
    if(!p || step>0) points.push({lat,lon,chainage:(p?.chainage??0)+step});
  }
  const proxy: typeof canyon = phaseFour({origin:points[0],points});
  expect(proxy.decks.map(d=>d.name)).toEqual(canyon.decks.map(d=>d.name));
  for(const {decks,faces,walls} of [proxy,canyon]) {
    expect(faces).toHaveLength(4);
    expect(faces.reduce((n,f)=>n+f.to-f.from,0)).toBe(1200);
    expect(walls.filter(w=>w.kind==='MSE')).toHaveLength(7);
    expect(walls.filter(w=>w.kind==='MSE').reduce((n,w)=>n+w.to-w.from,0)).toBe(1203);
    expect(walls.filter(w=>w.kind==='concrete').map(w=>w.to-w.from)).toEqual([95]);
    for(const [i,w] of walls.entries()){
      expect(w.from).toBeGreaterThanOrEqual(walls[i-1]?.to??0);
      expect(decks.some(d=>w.from<d.to&&d.from<w.to)).toBe(false);
    }
    expect(decks).toHaveLength(13);
    expect(decks.filter(d=>d.span!==23).map(d=>d.to-d.from)).toEqual([108,160,134,110]);
    for(const [i,d] of decks.entries()){
      expect(d.from).toBeGreaterThanOrEqual(decks[i-1]?.to??0);
      expect(d.to).toBeGreaterThan(d.from);
    }
  }
},30000);

it('builds finite girder, catchment and fence meshes', async()=>{
  const route=(await raceWorld()).sections.at(-1)!.world.route;
  const tile=buildStructureTile({route,anchor:route.sample(0),interval:[canyon.decks[0]!.from,canyon.decks.at(-1)!.to]});
  for(const mesh of [tile.steel,tile.structure,tile.ground]){
    expect(mesh.indices.length).toBeGreaterThan(0);
    expect(mesh.positions.every(Number.isFinite)).toBe(true);
  }
});


it('closes swept sections at both tile ends and shares vertices along the fence and deck runs',async()=>{
  const route=(await raceWorld()).sections.at(-1)!.world.route;
  const anchor=route.sample(canyon.decks[0]!.from);
  const concrete=new MeshBuilder(anchor), steel=new MeshBuilder(anchor), earth=new MeshBuilder(anchor);
  const seam=canyon.walls[0]!.from+8;
  buildCanyon(route,0,seam,concrete,steel,earth);
  buildCanyon(route,seam,route.length,concrete,steel,earth);
  // Concrete and steel previously needed over 55,000 vertices just for the
  // girders, rails and catchments. This budget includes all eight fill walls.
  expect((steel.positions.length+concrete.positions.length)/3).toBeLessThan(19000);
  for(const mesh of [concrete,steel]){
    // MeshBuilder.box uses individual face vertices. Weld at submillimetre
    // precision before checking that each edge has a matching reverse.
    const ids=new Map<string,number>(), vertices:number[]=[];
    for(let j=0;j<mesh.positions.length;j+=3){
      const key=mesh.positions.slice(j,j+3).map(v=>Math.round(v*1e4)).join(',');
      if(!ids.has(key)) ids.set(key,ids.size);
      vertices.push(ids.get(key)!);
    }
    const edges=new Map<number,number>();
    for(let i=0;i<mesh.indices.length;i+=3) for(let j=0;j<3;j++){
      const a=vertices[mesh.indices[i+j]!]!, b=vertices[mesh.indices[i+(j+1)%3]!]!;
      const key=Math.min(a,b)*ids.size+Math.max(a,b);
      edges.set(key,(edges.get(key)??0)+(a<b?1:-1));
    }
    expect([...edges.values()].every(balance=>balance===0)).toBe(true);
  }
});

it('keeps cut and ditch surfaces facing up with no collapsed triangles at the toes',async()=>{
  const route=(await raceWorld()).sections.at(-1)!.world.route;
  const anchor=route.sample(canyon.faces[0]!.from);
  const concrete=new MeshBuilder(anchor), steel=new MeshBuilder(anchor), earth=new MeshBuilder(anchor);
  buildCanyon(route,0,route.length,concrete,steel,earth);
  const {positions:p,indices}=earth;
  // Three longitudinal strips, two triangles per bay except at the two tapered ends.
  expect(indices.length/3).toBe(canyon.faces.reduce((sum,f)=>sum+6*Math.ceil((f.to-f.from)/6)-2,0));
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i]!*3,b=indices[i+1]!*3,c=indices[i+2]!*3;
    const ny=(p[b+2]!-p[a+2]!)*(p[c]!-p[a]!)-(p[b]!-p[a]!)*(p[c+2]!-p[a+2]!);
    expect(ny).toBeGreaterThan(0);
  }
  // Room for extra bends when the new road arrives. Previously 18k vertices.
  expect((concrete.positions.length+steel.positions.length+p.length)/3).toBeLessThan(15000);
});

it('keeps the viaduct handrail out of the mouth of a side road',async()=>{
  const route=(await raceWorld()).sections.at(-1)!.world.route;
  const mouths=canyon.decks.flatMap(deck=>linkOpenings(route,deck.from,deck.to).filter(o=>o.toM>deck.from&&o.fromM<deck.to));
  expect(mouths.length).toBeGreaterThan(0);
  const anchor=route.sample(canyon.decks[0]!.from), steel=new MeshBuilder(anchor);
  buildCanyon(route,0,route.length,new MeshBuilder(anchor),steel,new MeshBuilder(anchor));
  // The handrail is the only steel between knee and roof height over the deck's edge. Its triangles are long: look at each from end to end.
  const inMouth:number[]=[], rail:number[]=[], {positions:p,indices}=steel;
  for(let i=0;i<indices.length;i+=3){
    const corners=[0,1,2].map(k=>{ const v=indices[i+k]!*3; return {at:route.project(p[v]!+anchor.x,p[v+2]!+anchor.z), y:p[v+1]!+anchor.y}; });
    if(!corners.every(c=>c.y-c.at.sample.y>.5&&c.y-c.at.sample.y<1.5)) continue;
    const from=Math.min(...corners.map(c=>c.at.chainage)), to=Math.max(...corners.map(c=>c.at.chainage)), side=corners[0]!.at.lateral>0?1:0;
    rail.push(from);
    if(mouths.some(o=>o.side===side&&to>o.fromM+.2&&from<o.toM-.2)) inMouth.push(from);
  }
  expect(rail.length).toBeGreaterThan(100);
  expect(inMouth).toEqual([]);
});
