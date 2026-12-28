import type {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture';
import type {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import type {Scene} from '@babylonjs/core/scene';
import type {WorldRoute} from '../world/route';
import {GEOID_M} from '../world/ground-cover';
import {farClimate} from '../world/climate';
import {mountainColumn,mountainRow,mountainTileAt,MountainTiles} from '../world/mountain-tiles';
import {localVerticalAt} from '../world/race-vertical';
import {createLandMaterial,createLandNoise,LAND_COVER,LAND_PLACE,LandState} from './land-shader';
import {HillForest} from './hill-forest';
import type {SceneryLook} from './scenery-look';

/** Points of the ground described before the frame may have its turn. */
const STEP_POINTS=400;
/** The slopes of the streamed ground away from the road, with the same look as the far mountains (land-shader.ts). */
export class HillsideLand {
 readonly material:StandardMaterial;readonly state=new LandState();readonly forest:HillForest;
 private readonly noise:RawTexture;private readonly tiles=new MountainTiles(undefined,6);
 constructor(private readonly scene:Scene,private readonly route:WorldRoute){
  this.noise=createLandNoise(scene);this.material=createLandMaterial(scene,'hillside',this.state,this.noise);
  // It lies on the near ground where the two meet.
  this.material.zOffset=-1;this.material.zOffsetUnits=-2;this.forest=new HillForest(scene,this.state);
 }
 /** Tells the hillside meshes of a tile what stands where (the map's part follows when it is read) and plants them, a few hundred points at a step: a tile has tens of thousands. Returns what lets go of it. */
 *add(meshes:readonly Mesh[],interval:readonly [number,number],key:string,planted:(mesh:Mesh)=>boolean=()=>true):Generator<void,()=>void>{
  let clear=()=>{},held=true;const beside=hillsideDistance(this.route,interval);
  const parts:{ready:Promise<void>;release:()=>void}[]=[];
  try{for(const mesh of meshes)parts.push(yield* this.describe(mesh,beside));}
  catch(error){for(const p of parts)p.release();throw error;}
  // Trees wait for the map, which knows woods from fields.
  void Promise.all(parts.map(p=>p.ready)).then(()=>{if(held)clear=this.forest.add(meshes.filter(planted).map(mesh=>({mesh})),key);});
  return ()=>{held=false;for(const p of parts)p.release();clear();};
 }
 private *describe(mesh:Mesh,beside:(x:number,z:number)=>number):Generator<void,{ready:Promise<void>;release:()=>void}>{
  const positions=mesh.getVerticesData(VertexBuffer.PositionKind);if(!positions)return {ready:Promise.resolve(),release:()=>{}};
  const count=positions.length/3,place=new Float32Array(count*4),cover=new Float32Array(count*4),lat=new Float64Array(count),lon=new Float64Array(count),at=mesh.position,frame=this.route.frame;
  const wanted=new Map<string,NonNullable<ReturnType<typeof mountainTileAt>>>();
  for(let v=0;v<count;v++){
   if(v%STEP_POINTS===STEP_POINTS-1)yield;
   const x=positions[v*3]!+at.x,y=positions[v*3+1]!+at.y,z=positions[v*3+2]!+at.z,g=frame.toGlobal({x,y,z}),climate=farClimate(g.lon,g.lat);
   const j=v*4;place[j]=Math.max(1,g.height-GEOID_M);place[j+1]=climate.dry;place[j+2]=climate.wet;place[j+3]=climate.rockies;
   cover[v*4+3]=beside(x,z);lat[v]=g.lat;lon[v]=g.lon;
   const tile=mountainTileAt(Math.floor(mountainColumn(g.lon))>>8,Math.floor(mountainRow(g.lat))>>8);if(tile)wanted.set(`${tile[0]}/${tile[1]}`,tile);
  }
  mesh.setVerticesData(LAND_PLACE,place,false,4);
  const map=()=>{for(let v=0;v<count;v++){const s=this.tiles.coverAt(lat[v]!,lon[v]!);if(s)cover.set(s,v*4);}};
  const missing=[...wanted.values()].filter(t=>!this.tiles.get(t[0],t[1]));let held=true;map();mesh.setVerticesData(LAND_COVER,cover,true,4);
  const ready=missing.length?Promise.all(missing.map(t=>this.tiles.load(t))).then(()=>{if(held&&!mesh.isDisposed()){map();mesh.updateVerticesData(LAND_COVER,cover);}}):Promise.resolve();
  return {ready,release:()=>{held=false;}};
 }
 setLook(look:SceneryLook,focus?:Readonly<{x:number;y:number;z:number}>,fallen=0){
  this.state.look=look;this.state.fallen=fallen;if(focus)this.state.up=localVerticalAt(this.route.frame,focus).up;this.forest.update();
 }
 setRoot(root:Readonly<{x:number;z:number}>){this.state.setRoot(root);}
 dispose(){this.forest.dispose();this.material.dispose();this.noise.dispose();}
}

/** Share one road survey across the tile. Nearby vertices usually have the same
 * nearest sample. Reject whole runs only when their box cannot tie that sample. */
export function hillsideDistance(route:Pick<WorldRoute,'length'|'sample'>,interval:readonly [number,number]){
 const road:number[]=[],boxes:number[]=[];
 const stride=3*8;
 for(let s=Math.max(0,interval[0]-150);s<=Math.min(route.length,interval[1]+150);s+=10){
  const {x,z,width}=route.sample(s);
  if(road.length%stride===0)boxes.push(x,z,x,z);
  else{
   const j=boxes.length-4;
   boxes[j]=Math.min(x,boxes[j]!);boxes[j+1]=Math.min(z,boxes[j+1]!);
   boxes[j+2]=Math.max(x,boxes[j+2]!);boxes[j+3]=Math.max(z,boxes[j+3]!);
  }
  road.push(x,z,width/2);
 }
 let nearest=0;
 return (x:number,z:number)=>{
  if(!road.length)return Infinity;
  let best=(road[nearest]!-x)**2+(road[nearest+1]!-z)**2;
  for(let j=0,start=0;j<boxes.length;j+=4,start+=stride){
   const dx=Math.max(boxes[j]!-x,0,x-boxes[j+2]!),dz=Math.max(boxes[j+1]!-z,0,z-boxes[j+3]!);
   if(dx*dx+dz*dz>best)continue;
   const end=Math.min(road.length,start+stride);
   for(let i=start;i<end;i+=3){
    const d=(road[i]!-x)**2+(road[i+1]!-z)**2;
    if(d<best||(d===best&&i<nearest)){best=d;nearest=i;}
   }
  }
  return Math.sqrt(best)-road[nearest+2]!;
 };
}
