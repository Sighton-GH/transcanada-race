import { expect, it } from 'vitest';
import { partitionSolidSurface, partitionStreamedSurface, THIN_PARTITION } from '../src/render/mesh-geometry';
import { thinLineU } from '../src/world/thin-members';
import { buildStructureTile } from '../src/world/highway-structures';
import { canyon } from '../src/world/generated/canyon-structures';
import { raceWorld } from './support/ground-tiles';

it('batches nearby spans across the tile origin but keeps cable and distant draws separate', () => {
  const positions: number[] = [], indices: number[] = [], uv: number[] = [];
  for (const [x,u] of [[-20,1],[20,2],[50,thinLineU(.2)],[1800,4]] as const) {
    const i = positions.length/3;
    positions.push(x,0,0,x+1,0,0,x,0,1);
    indices.push(i,i+1,i+2);
    uv.push(u,0,u,1,u,2);
  }
  const parts = partitionStreamedSurface('rail',positions,indices,uv);
  expect(parts).toHaveLength(3);
  expect(parts.find(p=>p.key.startsWith(THIN_PARTITION))?.positions[0]).toBe(50);
  const joined=parts.find(p=>p.indices.length===6)!;
  expect(joined.indices.map(i=>joined.uvs[i*2+1])).toEqual([0,2,1,0,2,1]);
  expect(joined.indices.map(i=>joined.positions[i*3])).toEqual([-20,-20,-19,20,20,21]);
  expect(joined.normals).toHaveLength(joined.positions.length);
});

it('reduces Phase 4 concrete and steel batches without dropping faces', async () => {
  const route=(await raceWorld()).sections.at(-1)!.world.route;
  const start=canyon.decks[0]!.from, end=canyon.decks.at(-1)!.to;
  let before=0, after=0;
  for(let s=start;s<end;s+=2000){
    const tile=buildStructureTile({route,anchor:route.sample(s),interval:[s,Math.min(s+2000,end)]});
    for(const [kind,mesh] of [['rail',tile.steel],['structure',tile.structure]] as const){
      const old=partitionSolidSurface(mesh.positions,mesh.indices,mesh.uvs,[],undefined,kind==='rail');
      const parts=partitionStreamedSurface(kind,mesh.positions,mesh.indices,mesh.uvs);
      expect(parts.reduce((n,p)=>n+p.indices.length,0)).toBe(mesh.indices.length);
      expect(parts.every(p=>p.indices.every(i=>i>=0 && i<p.positions.length/3))).toBe(true);
      before+=old.length;
      after+=parts.length;
    }
  }
  expect(after).toBeLessThan(before);
});
