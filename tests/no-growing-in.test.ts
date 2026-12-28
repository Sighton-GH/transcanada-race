import {afterEach,expect,it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {Scene} from '@babylonjs/core/scene';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {BLADE_LEVELS,stripDistance,Verge,VERGE_LEVELS} from '../src/render/look/verge';
import {BLADE_VERTEX,FAR_VERTEX,FOREST_UNIFORMS,NEAR_VERTEX,VERGE_VERTEX,type ForestState} from '../src/render/look/forest-shaders';
import {VERGE_COLUMNS,VERGE_OFFSETS_M,VERGE_ROW_M,VERGE_STRIPS} from '../src/render/look/verge-strips';
import {CLOSE_TREES_M} from '../src/render/look/close-reach';
import {Forest,FOREST_LEVELS,fillTree} from '../src/render/look/forest';
import {FOREST_SPECIES} from '../src/world/forest-mix';

let engine:NullEngine|null=null,scene:Scene|null=null;
afterEach(()=>{scene?.dispose();engine?.dispose();scene=engine=null;});
const ROWS=120,ground={lon:-123,lat:49.3,seaOffsetM:0};
const verge=(detail:number)=>{
 const points=new Float32Array(VERGE_STRIPS*ROWS*VERGE_COLUMNS*3).fill(NaN);
 for(const strip of [0,1])for(let r=0;r<ROWS;r++)VERGE_OFFSETS_M.forEach((d,c)=>points.set([(strip?1:-1)*(8+d),0,r*VERGE_ROW_M],((strip*ROWS+r)*VERGE_COLUMNS+c)*3));
 engine=new NullEngine();scene=new Scene(engine);const state=Object.fromEntries(FOREST_UNIFORMS.map(u=>[u,0])) as unknown as ForestState,made=new Verge(scene,new TransformNode('root',scene),state);
 made.setDetail(detail);made.addTile('a',points,ground as never,30);return made;
};
const standing=(name='')=>scene!.meshes.filter(m=>m.name.startsWith('verge-'+(name||'')));

it('no tree, tuft or blade is drawn at a height that depends on how near the camera is (rule, Dec 27)',()=>{
 // Whatever comes in does so by how much of it covers what is behind, or by a blade's width: the height takes only all or nothing.
 for(const [name,shader,there] of [['far',FAR_VERTEX,'trThere'],['near',NEAR_VERTEX,'trThere'],['verge',VERGE_VERTEX,'trStands']] as const){
  expect(shader,name).toContain(name==='verge'?'trStands=step(.001,trThere)':'step(.001,trThere)');
  expect(shader.replaceAll('step(.001,trThere)',''),name).not.toMatch(/(trRise|worldPos)=[^;]*\btrThere\b/);expect(shader,name).toContain(there);
 }
 const lift=/float trStand=([^;]*);/.exec(BLADE_VERTEX)![1]!.replace('step(.01,trComes)','');expect(lift).not.toMatch(/trComes|trShare|trFar|trKeep/);
 expect(/float trWide=([^;]*);/.exec(BLADE_VERTEX)![1]).toContain('trComes');
});
it('the solid trees come in further off at every stronger level, and never nearer than the car can reach them',()=>{
 for(let i=1;i<CLOSE_TREES_M.length;i++)expect(CLOSE_TREES_M[i]!).toBeGreaterThanOrEqual(CLOSE_TREES_M[i-1]!);
 expect(CLOSE_TREES_M[0]!).toBeGreaterThanOrEqual(55);expect(CLOSE_TREES_M[5]!).toBeGreaterThan(200);
});
it('grass stands until the grass that takes its place is there, when the season turns or the land under it is painted',()=>{
 const grass=verge(3);grass.prime(0,200);const before=standing().length;expect(before).toBeGreaterThan(8);
 let version=1,colour:[number,number,number]=[.3,.4,.2];grass.land={get version(){return version;},colourAt:()=>colour};
 grass.setLook('autumn');for(let i=0;i<60;i++){grass.update(0,200);expect(standing().length).toBeGreaterThanOrEqual(before-1);}
 const autumn=new Set(standing());version=2;colour=[.6,.5,.2];let kept=before;
 for(let i=0;i<60;i++){grass.update(0,200);kept=Math.min(kept,standing().length);}
 expect(kept).toBeGreaterThanOrEqual(before-1);expect(standing().some(m=>!autumn.has(m))).toBe(true);
});
it('the first picture has its grass, all of it',()=>{
 const grass=verge(5);grass.prime(0,300);const first=standing().length;for(let i=0;i<100;i++)grass.update(0,300);expect(standing().length).toBe(first);
});
for(const speed of [30,90])it(`at ${speed} m/s every stretch of grass is there before it comes within reach`,()=>{
 const detail=5,grass=verge(detail);grass.prime(0,40);const known=new Set(standing()),reach={blades:BLADE_LEVELS[detail]!.reachM,grass:VERGE_LEVELS[detail]!.reachM};let late=0,seen=0;
 for(let z=40;z<480;z+=speed/60){
  grass.update(0,z);
  for(const m of standing())if(!known.has(m)){known.add(m);m.computeWorldMatrix(true);const b=m.getBoundingInfo().boundingBox,off=Math.max(b.minimumWorld.z-z,0),name=m.name.includes('blades')?'blades':'grass';if(b.maximumWorld.z<z)continue;seen++;if(off<reach[name]*.97)late++;}
 }
 expect(seen).toBeGreaterThan(20);expect(late).toBe(0);
});
it('looks ahead along the way, and as far back as before',()=>{
 expect(stripDistance(-40,0,1,0)).toBe(1600);expect(stripDistance(40,0,1,0)).toBe(100);expect(stripDistance(40,3,0,0)).toBe(1609);
});
it('where more trees stand than may cast, their shade ends softly at the last of them',()=>{
 engine=new NullEngine();scene=new Scene(engine);const forest=new Forest(scene,new TransformNode('root',scene),async()=>new ArrayBuffer(0)),most=FOREST_LEVELS[2]!.shadows;
 const trees=Array.from({length:most*3},(_,i)=>fillTree(Float32Array.of((i%20)*3-30,0,5+Math.floor(i/20)*2.4,18,FOREST_SPECIES.indexOf('douglas-fir')+.32),0,ground));
 forest.setDetail(2);forest.setPlanted(trees);forest.update(Vector3.Zero(),Vector3.Zero(),Vector3.Zero(),false,0,.3,new Vector3(.4,.7,.3));
 const mesh=forest.shadowMesh,p=mesh.getVerticesData('position')!,n=mesh.subMeshes[0]!.indexCount/6;expect(n).toBe(most);
 const widths=Array.from({length:n},(_,i)=>[Math.hypot(p[i*12]!+p[i*12+3]!+2*mesh.position.x,p[i*12+2]!+p[i*12+5]!+2*mesh.position.z)/2,Math.hypot(p[i*12+3]!-p[i*12]!,p[i*12+5]!-p[i*12+2]!)] as const).sort((a,b)=>a[0]-b[0]);
 expect(widths[0]![1]).toBeGreaterThan(2);expect(widths.at(-1)![1]).toBeLessThan(.2);
 forest.dispose();
});
