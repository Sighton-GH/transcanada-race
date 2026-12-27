import {it,expect} from 'vitest';
import {ThingBuilder,FACE} from '../src/world/land-things';
it('survives identical colours and triangular gable ends',()=>{
 const b=new ThingBuilder(),colour=[180,180,180] as const;
 b.begin(0,0,false,true);
 for(const skin of ['brick','wood'] as const){
  b.wall(skin);b.box(0,0,0,6,4,3,0,colour,colour,FACE.house,.1,1);
 }
 const walls=b.finish()[0].walls!;
 expect(walls.map(w=>w.material)).toEqual([...Array(4).fill('brick'),...Array(4).fill('wood')]);
 expect(walls[1].start-walls[0].start).toBe(21);
});
