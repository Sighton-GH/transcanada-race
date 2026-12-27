import {it,expect} from 'vitest';
import {laneCuts} from '../src/world/road-link-meshes';
it('keeps a seam on the divider',()=>expect(laneCuts({left:-5,laneLeft:-3.6,laneRight:3.6,right:6},2)).toEqual([-5,-3.6,0,3.6,6]));
it('clips at a narrowing gore',()=>expect(laneCuts({left:1,laneLeft:-3,laneRight:3,right:4},2)).toEqual([1,1,1,3,4]));
