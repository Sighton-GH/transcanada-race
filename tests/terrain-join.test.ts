import {it,expect} from 'vitest';
import {joinTerrain} from '../src/world/terrain-join';

it('G03 aligns shared ground vertices across local frames without dragging a separate surface',()=>{
  const resident={mesh:{positions:Float32Array.of(100,5,0,101,5,1)},anchor:{x:0,y:0,z:0}};
  const next={mesh:{positions:Float32Array.of(.001,0,0,1,12,1)},anchor:{x:100,y:4,z:0}};
  joinTerrain(next,resident,6,6);
  expect([...next.mesh.positions]).toEqual([0,1,0,1,12,1]);
});
