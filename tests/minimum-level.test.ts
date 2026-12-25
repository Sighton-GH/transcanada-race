import {afterEach,describe,expect,it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {FreeCamera} from '@babylonjs/core/Cameras/freeCamera';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {defaultPixelShader} from '@babylonjs/core/Shaders/default.fragment';
import {defaultPixelShaderWGSL} from '@babylonjs/core/ShadersWGSL/default.fragment';
import {GROUND_TINTS,gradeGround} from '../src/render/ground-grade';
import {lightPlainly} from '../src/render/plain-light';
import {riverWaterSurfaces} from '../src/render/roadside-materials';
import {DRAW_RANGES_M,DrawRanges,rangedKind} from '../src/render/draw-range';
import {QUALITY} from '../src/render/quality';

const scenes:Scene[]=[];const engines:NullEngine[]=[];
const newScene=()=>{const engine=new NullEngine(),scene=new Scene(engine);engines.push(engine);scenes.push(scene);return scene;};
afterEach(()=>{for(const s of scenes.splice(0))s.dispose();for(const e of engines.splice(0))e.dispose();});
/** The light code a plain material puts into Babylon's own shader, and how often its place is found there. */
const lightCode=(material:StandardMaterial,language:0|1)=>{
 const plugin=material.pluginManager!.getPlugin('PlainLight')!,[place,code]=Object.entries((plugin as unknown as {getCustomCode:(type:string,language:number)=>Record<string,string>}).getCustomCode('fragment',language))[0]!;
 const shader=language?defaultPixelShaderWGSL.shader:defaultPixelShader.shader;return {code,found:shader.match(new RegExp(place.slice(1),'g'))?.length??0};
};

describe('the Minimum level looks like the others',()=>{
 it('keeps the ground green: the plain ground shares the tint of the full one',()=>{
  const scene=newScene(),full=new PBRMaterial('coastal-earth',scene),plain=new StandardMaterial('coastal-earth-minimum-lit-diffuse',scene);
  plain.diffuseColor=full.albedoColor;gradeGround(scene);
  const [r,g,b]=GROUND_TINTS['coastal-earth']!;expect(plain.diffuseColor.equalsFloats(r,g,b)).toBe(true);expect(plain.diffuseColor).toBe(full.albedoColor);
 });
 it('finds the line of Babylon’s shader that it lights anew, in WebGL and WebGPU',()=>{
  const material=new StandardMaterial('plain',newScene());lightPlainly(material);
  for(const language of [0,1] as const){const {code,found}=lightCode(material,language);expect(found).toBe(1);expect(code).toContain('plainMean');expect(code.trimEnd().endsWith('#endif')).toBe(true);}
 });
 it('lets rivers and the sea mirror the sky, and nothing else',()=>{
  const scene=newScene(),dry=new StandardMaterial('dry',scene);lightPlainly(dry);
  const smooth=(m:StandardMaterial)=>{const defines={} as {PLAINSMOOTH?:boolean};m.pluginManager!.getPlugin('PlainLight')!.prepareDefines(defines as never,scene,null as never);return defines.PLAINSMOOTH;};
  expect(smooth(dry)).toBe(false);for(const water of Object.values(riverWaterSurfaces(scene)))expect(smooth(water.minimumMaterial)).toBe(true);
 });
});

describe('what is too far off to make out is not drawn',()=>{
 const drawnAt=(scene:Scene,mesh:ReturnType<typeof MeshBuilder.CreateBox>,distance:number)=>{
  const camera=new FreeCamera('c',new Vector3(0,0,-distance),scene);scene.activeCamera=camera;camera.computeWorldMatrix();const lod=mesh.getLOD(camera);camera.dispose();return lod===mesh;
 };
 it('leaves a thing out beyond its range from its nearest edge, and follows the level',()=>{
  const scene=newScene(),mesh=MeshBuilder.CreateBox('barrier',{size:200},scene),ranges=new DrawRanges(0);mesh.computeWorldMatrix(true);ranges.add(mesh,'barrier');
  const edge=mesh.getBoundingInfo().boundingSphere.radius,[near,,,,,far]=DRAW_RANGES_M.barrier;
  expect(drawnAt(scene,mesh,near+edge-5)).toBe(true);expect(drawnAt(scene,mesh,near+edge+5)).toBe(false);
  ranges.setDetail(5);expect(drawnAt(scene,mesh,near+edge+5)).toBe(true);expect(drawnAt(scene,mesh,far+edge+5)).toBe(false);
  ranges.setDetail(0);expect(drawnAt(scene,mesh,near+edge+5)).toBe(false);expect(mesh.getLODLevels()).toHaveLength(1);
 });
 it('gives every kind a longer range on every higher level, none past the render distance, and never limits the road or the land',()=>{
  const levels=Object.values(QUALITY);
  for(const range of Object.values(DRAW_RANGES_M)){expect(range).toHaveLength(levels.length);for(let i=1;i<range.length;i++)expect(range[i]!).toBeGreaterThan(range[i-1]!);levels.forEach((level,i)=>expect(range[i]!).toBeLessThanOrEqual(level.viewDistance));}
  for(const kind of ['road','terrain','shoulder','structure','water-sea','water-silty'])expect(rangedKind(kind)).toBeNull();
 });
});
