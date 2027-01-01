import {createHash} from 'node:crypto';
import {expect,it} from 'vitest';
import {drawnTiles} from './support/ground-tiles';

const fingerprint=(p:Float32Array,i:Uint32Array)=>createHash('sha256').update(Buffer.from(p.buffer,p.byteOffset,p.byteLength)).update(Buffer.from(i.buffer,i.byteOffset,i.byteLength)).digest('hex');

it('installs the same Burnaby weathering steel mesh as a visible surface and solid collision',async()=>{
 const collision=new Set<string>();
 const {tiles}=await drawnTiles([[33640,33660]],(surface,terrain)=>{
  if(!terrain)collision.add(fingerprint(surface.positions,Uint32Array.from(surface.indices)));
 });
 const arches=tiles.flatMap(t=>t.surfaces.filter(s=>s.kind==='weathering-steel'));
 expect(arches.length).toBeGreaterThan(0);
 for(const arch of arches)expect(collision.has(fingerprint(arch.positions,arch.indices))).toBe(true);
},180_000);
