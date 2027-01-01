import {it,expect} from 'vitest';
import {drawnTiles,raceWorld} from './support/ground-tiles';
import {medianAt} from '../src/world/medians';
it('keeps the real Fraser Valley cable barrier continuous without duplicate seam posts or end geometry',async()=>{
 const race=await raceWorld(),route=race.route,seams=[121006.78697371231,123207.87640721459,125406.55184611531];
 for(const seam of seams)for(const s of [seam-5,seam,seam+5])expect(medianAt(route.id,s).barrier).toBe('cable');
 const {tiles}=await drawnTiles(seams.map(s=>[s-2,s+2] as const));
 for(const seam of seams){
  const near=tiles.filter(t=>Math.abs(t.interval[0]-seam)<1||Math.abs(t.interval[1]-seam)<1);expect(near).toHaveLength(2);
  const sides=near.map(t=>{
   const keyed=new Set<string>(),edgeVertices=new Set<string>();let triangles=0;
   for(const part of t.surfaces.filter(s=>s.kind==='rail'))for(let i=0;i<part.indices.length;i+=3){
    const vs=Array.from(part.indices.slice(i,i+3),v=>[part.positions[v*3]!+t.anchor.x,part.positions[v*3+1]!+t.anchor.y,part.positions[v*3+2]!+t.anchor.z]);
    const x=vs.reduce((sum,p)=>sum+p[0]!,0)/3,z=vs.reduce((sum,p)=>sum+p[2]!,0)/3;
    const at=route.project(x,z,seam,50);if(Math.abs(at.chainage-seam)>15||Math.abs(at.lateral)>60)continue;
    const vertexTimes=vs.map(p=>route.project(p[0]!,p[2]!,seam,50).chainage);
    if(vertexTimes.every(s=>Math.abs(s-seam)>2))continue;
    triangles++;
    const keys=vs.map(p=>p.map(n=>Math.round(n*50)).join(','));
    keys.forEach((key,i)=>{if(Math.abs(vertexTimes[i]!-seam)<.3)edgeVertices.add(key);});
    keyed.add(keys.sort().join('|'));
   }
   return {id:t.id,triangles,keyed,edgeVertices};
  });
  expect(sides[0]!.triangles).toBeGreaterThan(0);expect(sides[1]!.triangles).toBeGreaterThan(0);
  const duplicates=[...sides[0]!.keyed].filter(k=>sides[1]!.keyed.has(k));
  expect(duplicates,`duplicate triangles at km ${seam/1000}`).toEqual([]);
  expect([...sides[0]!.edgeVertices].filter(k=>sides[1]!.edgeVertices.has(k)).length,`shared cable cross-section at km ${seam/1000}`).toBeGreaterThanOrEqual(12);
 }
},180000);
