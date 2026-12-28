import {it,expect} from 'vitest';
import {Footprints,outline} from '../src/world/outline.mjs';
import {pack4} from '../src/trials/pack-4';
import {network} from '../src/world/channel';
import {gradeLots} from '../src/world/lot-grade';
it('rejects cross-cell duplicates without rejecting neighbours',()=>{
 const cell=new Footprints(5);
 const box=(x:number)=>outline([{x,z:0},{x:x+6,z:0},{x:x+6,z:3},{x,z:3}]);
 expect([0,1,6].map(x=>cell.add(box(x)))).toEqual([true,false,true]);
});
it('joins tributaries either side of a rounding boundary',()=>{
 const old=pack4.review;
 try{
  pack4.review='a';
  const a={x:1.99,z:0,height:6},b={x:2.01,z:0,height:7};
  network([[a,{...a,z:20}],[b,{...b,z:20}]]);
  expect(b.height).toBe(6);
 }finally{pack4.review=old;}
});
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
import {lotPlanes} from '../src/world/lot-planes';
it('limits the grade normal to a long parking aisle and leaves the kerb pinned',()=>{
 const p=Float32Array.of(0,0,0,20,0,0,10,.25,1),f=Uint32Array.of(0,1,2),mask=Uint8Array.of(1,1,2);
 expect(lotPlanes(p,f,mask,false).grade).toBeCloseTo(.25);
 expect(lotPlanes(p,f,mask,true).grade).toBeLessThan(.05);
 expect([p[1],p[4]]).toEqual([0,0]);
});
import {duplicateRows} from '../src/world/osm-roadside';
it('resolves a hairpin duplicate across separate chainage windows',()=>{
 const ring=[-120,50,-119.9999,50,-119.9999,50.0001,-120,50.0001];
 expect([...duplicateRows([['a',10,5,ring,'house//m'],['b',1200,4,ring,'house//']])]).toEqual([1,0]);
});
import {pavementGaps} from '../scripts/audit-pavement-edges';
it('finds opposing cracked margins across frames but excludes stacked decks',()=>{
 const left={mesh:{positions:[0,0,0,4,0,0,0,0,4],indices:[0,1,2]},offset:{x:0,y:0,z:0}};
 const right={mesh:{positions:[-10,0,0,-6,0,0,-10,0,-4],indices:[0,1,2]},offset:{x:10,y:0,z:-.03}};
 expect(pavementGaps([left,right]).worst).toBeCloseTo(.03);
 right.offset.y=4;
 expect(pavementGaps([left,right]).count).toBe(0);
});
