import {it,expect} from 'vitest';
import {gradeLots} from '../src/world/lot-grade';
it('keeps reserved lot vertices pinned',()=>{
 const p=new Float32Array([0,0,0,10,3,0,10,0,10]);
 gradeLots(p,new Uint32Array([0,1,2]),new Uint8Array([1,2,1]),true);
 expect(p[1]+p[7]).toBe(0);
});
import {refine} from '../src/world/refine-ground';
it('propagates every cover pass to the children of a split triangle',()=>{
 const mesh={positions:new Float32Array([0,0,0,4,0,0,0,0,4,4,0,4]),
   indices:new Uint32Array([0,1,2,2,1,3]),groundCover:{rock:[0,1,2],soil:[0,1,2,2,1,3]}};
 const bed={mesh,anchor:{x:0,y:0,z:0},uvs:[0,0,1,0,0,1,1,1]};
 refine(bed,1,()=>.5);
 expect(mesh.groundCover.rock).toHaveLength(12);
 expect(mesh.groundCover.soil).toEqual([...mesh.indices]);
 expect(bed.uvs.length*3).toEqual(mesh.positions.length*2);
});
import {clearance,pavement} from '../scripts/audit-surfaces';
it('measures plan clearance independently of grade and diagnoses duplicate deck faces',()=>{
 const positions=[0,0,0,5,3,0,3,1,.04];
 expect(clearance(positions,0,1,2)).toBeCloseTo(.04);
 const issues:string[]=[];
 pavement({positions,indices:[0,1,2,0,1,2,0,1,2]},(_x,_z,name)=>issues.push(name));
 expect(issues).toContain('narrow pavement');
 expect(issues).toContain('overlapping pavement');
});
import {overAsphalt} from '../src/world/cover-clearance';
import {SurfaceSampler} from '../src/world/surface-sampler';
it('checks rotating brush without clearing it under a high bridge',()=>{
 const card={key:'brush',positions:Float32Array.of(0,0,0),shape:Float32Array.of(-2),kind:Uint8Array.of(11,3),indices:new Uint16Array()};
 const road=(y:number)=>new SurfaceSampler([{positions:[1,y,-2,4,y,0,1,y,2],indices:[0,1,2]}]);
 expect(overAsphalt(card,0,road(0))).toBe(true);
 expect(overAsphalt(card,0,road(5))).toBe(false);
});
import {pavementGaps} from '../scripts/audit-pavement-edges';
it('finds opposing cracked margins across frames but excludes stacked decks',()=>{
 const left={mesh:{positions:[0,0,0,4,0,0,0,0,4],indices:[0,1,2]},offset:{x:0,y:0,z:0}};
 const right={mesh:{positions:[-10,0,0,-6,0,0,-10,0,-4],indices:[0,1,2]},offset:{x:10,y:0,z:-.03}};
 expect(pavementGaps([left,right]).worst).toBeCloseTo(.03);
 right.offset.y=4;
 expect(pavementGaps([left,right]).count).toBe(0);
});
