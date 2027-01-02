import {it,expect} from 'vitest';
import type {WorldRoute} from '../src/world/route';
import {cutPast} from '../src/app/race-section-tiles';
import {solidPart} from '../src/app/surface-pieces';
const route={project:(_x:number,z:number)=>({chainage:z})} as unknown as WorldRoute;
function lease(visible:number[],solid:number[]){
 return {kind:'rail',mesh:{positions:Float32Array.of(0,0,5,1,0,5,0,1,5,0,0,15,1,0,15,0,1,15),indices:Uint32Array.from(visible),solid:Uint32Array.from(solid)},anchor:{x:0,y:0,z:0},uvs:[]};
}
it('trims the rail collision subset along with the visible faces at the package join',()=>{
 const [v]=cutPast([lease([0,1,2,3,4,5],[0,1,2,3,4,5])],route,10,20);
 expect([...v!.mesh.indices]).toEqual([0,1,2]);
 expect([...v!.mesh.solid]).toEqual([0,1,2]);
});
it('does not retain invisible collision-only faces past the join when the visible geometry already ends',()=>{
 const [v]=cutPast([lease([0,1,2],[3,4,5])],route,10,20);
 expect([...v!.mesh.indices]).toEqual([0,1,2]);
 expect(v!.mesh.solid.length).toBe(0);
 expect(solidPart(v!.mesh,v!.uvs)).toBeNull();
});

it('retains a separate collision subset and untouched mesh identity where no faces need trimming',()=>{
 const before=lease([0,1,2],[0,1,2]), mesh=before.mesh;
 const [after]=cutPast([before],route,10,20);
 expect(after!.mesh).toBe(mesh);
 expect(solidPart(after!.mesh,after!.uvs)?.indices).toBe(mesh.solid);
});
