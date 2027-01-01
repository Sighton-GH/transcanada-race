import {it,expect} from 'vitest';
import {LocalFrame} from '../src/world/geodesy';
import {WorldRoute} from '../src/world/route';
import type {RaceWorld} from '../src/world/race-world';
import type {DrawnTile} from './support/ground-tiles';
import {auditGround} from './support/ground-audit';
const origin={lat:49,lon:-123,height:0},frame=new LocalFrame(origin),route=new WorldRoute({schemaVersion:1,id:'lake-flat-fixture',title:'Lake slab audit fixture',fullRouteComplete:false,elevationStatus:'fixture',sourceIds:['fixture'],origin,points:Array.from({length:11},(_,i)=>({...frame.toGlobal({x:0,z:100*i,y:0}),width:8,chainage:100*i,sourceId:'fixture'}))});
const positions=Float32Array.of(-100,0,100,100,0,100,100,0,400,-100,0,400),indices=Uint32Array.of(0,2,1,0,3,2);
function audit(shore?:number,right=100,y=2){
 const terrain={positions,indices},sheet=shore===undefined?undefined:{positions:Float32Array.of(-100,y,100,right,y,100,right,y,400,-100,y,400),indices,shore:Uint8Array.of(shore,shore,shore,shore),flow:new Float32Array(8)};
 const tile:DrawnTile={id:'fixture',interval:[0,1000],anchor:{x:0,y:0,z:0},surfaces:[{kind:'terrain',positions,indices}],ground:{...terrain,inland:sheet},prepareMs:0};
 return auditGround({route} as RaceWorld,[tile],tile,{reachM:150});
}
it('does not report a flat lake bed hidden beneath actually drawn inland water',()=>{
 const dry=audit(),wet=audit(8),discarded=audit(72);
 expect(dry.flatM2).toBeGreaterThan(20000);expect(wet.flatM2).toBe(0);
 // A GPU-discarded bank strip must not hide a terrain problem.
 expect(discarded.flatM2).toBe(dry.flatM2);
 expect(audit(8,100,-2).flatM2).toBe(dry.flatM2);
 expect(wet.uncovered).toBe(dry.uncovered);
 expect(wet.openEdgeM).toBe(dry.openEdgeM);
 expect(wet.doubled).toBe(dry.doubled);
});
it('does not hide a large exposed flat patch merely because part is underwater',()=>{
 expect(audit(8,-20).flatM2).toBeGreaterThan(20000);
});
