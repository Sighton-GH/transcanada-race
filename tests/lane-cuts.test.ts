import {it,expect} from 'vitest';
import {laneCuts} from '../src/world/road-link-meshes';
it('keeps a seam on the divider',()=>expect(laneCuts({left:-5,laneLeft:-3.6,laneRight:3.6,right:6},2)).toEqual([-5,-3.6,0,3.6,6]));
it('clips at a narrowing gore',()=>expect(laneCuts({left:1,laneLeft:-3,laneRight:3,right:4},2)).toEqual([1,1,1,3,4]));
import {paveRows,pavingEdges} from '../src/world/lane-paving';
import {sheetArea} from '../src/world/channel';
it('preserves area across a lane addition',()=>{
 const p=paveRows({positions:Float32Array.of(0,0,0,10,0,0,0,0,5,14,0,5),indices:Uint32Array.of(0,2,1,1,2,3),uvs:[0,0,3,0,0,1,4,1]},[pavingEdges(9,1),pavingEdges(12.6,1)]);
 expect(sheetArea(p.positions,p.indices)).toBeCloseTo(60);
 expect(p.uvs.length*3).toBe(p.positions.length*2);
});
it('keeps breaks in the opposite carriageway',()=>{
 const p=paveRows({positions:new Float32Array(12),indices:new Uint32Array(),uvs:[]},[[0,1],[0,1]],true);
 expect(p.indices).toHaveLength(0);
});
import {laneTexture} from '../src/world/lane-paving';
it('holds the asphalt centre through widening and merges the tip',()=>{
 for(const w of [0,.2,1,2,3.6,4.1])
   expect((laneTexture(2,w,-1)+laneTexture(2,w,1))/2).toBeCloseTo(.74);
 expect(laneTexture(2,0,-1)).toBe(laneTexture(2,0,1));
 expect(laneTexture(2,3,-1)).toBe(laneTexture(2,4,-1));
});
