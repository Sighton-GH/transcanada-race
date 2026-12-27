import {expect, it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {Snowbanks,bankGeometry} from '../src/render/look/snowbanks';
import {VERGE_COLUMNS,VERGE_STRIPS} from '../src/render/look/verge-strips';

const rows=5, points=new Float32Array(rows*VERGE_COLUMNS*VERGE_STRIPS*3).fill(NaN);
for(const side of [0,1])for(const r of [0,1,3,4])for(const c of [0,1]){
  points.set([500000+(side?1:-1)*(8+c*1.25),0,r*6],((side*rows+r)*VERGE_COLUMNS+c)*3);
}
const tiles=[{points,rows,bounds:{left:499990,right:500010,bottom:0,top:24}}];
it('keeps both plough ridges outside the shoulder and breaks them at excluded rows (G23)',()=>{
  const low=bankGeometry(tiles,500000,0,1,1);
  expect(low.indices.length).toBe(4*(2*6+2*3));
  expect(bankGeometry(tiles,500000,0,1,5).indices.length).toBeGreaterThan(low.indices.length);
  expect(bankGeometry(tiles,500000,0,0,5).indices).toHaveLength(0);
  for(let i=0;i<low.indices.length;i+=3){
    const v=low.indices.slice(i,i+3).map(j=>low.positions.slice(3*j,3*j+3));
    expect(v.every(p=>Math.abs(p[0]!)>=8)).toBe(true);
    const z=v.map(p=>p[2]!);
    expect(Math.max(...z)-Math.min(...z)).toBeLessThanOrEqual(6);
  }
});
it('reuses a single rebased mesh and hides it on thaw or tile removal',()=>{
  const engine=new NullEngine(),scene=new Scene(engine),root=new TransformNode('root',scene),banks=new Snowbanks(root);
  try {
    banks.update(tiles,500000,0,1,3);
    const mesh=banks.mesh;
    expect(mesh.isEnabled()).toBe(true);
    expect(mesh.isPickable).toBe(false);
    expect(mesh.getBoundingInfo().boundingBox.maximum.y).toBeGreaterThan(.25);
    expect(mesh.getVerticesData('normal')!.every((v,i)=>i%3!==1||v>0)).toBe(true);
    root.position.x=-500000;
    expect(mesh.computeWorldMatrix(true).getTranslation().x).toBe(0);
    banks.update(tiles,500000,0,0,3);
    expect(mesh.isEnabled()).toBe(false);
    banks.update(tiles,500000,0,1,1);
    expect(mesh.getTotalIndices()).toBe(72);
    banks.invalidate();banks.update([],500000,0,1,1);
    expect(mesh.isEnabled()).toBe(false);
  }finally{scene.dispose();engine.dispose();}
});

it('buries both ends of each two-row bank without losing the crest (G23)',()=>{
  for(const detail of [1,3,5]){
    const {positions}=bankGeometry(tiles,500000,0,1,detail);
    let height=0;
    for(let i=0;i<positions.length;i+=3){
      const y=positions[i+1]!,z=positions[i+2]!;
      if(z%6===0)expect(y).toBeLessThan(0);
      height=Math.max(height,y);
    }
    expect(height).toBeGreaterThan(.5);
  }
});
