import {SkinHistory} from './skin-history'
import {isMobileDevice} from '../app/device'
import {trials} from '../trials/pack-1'
import {CarFilm} from './look/car-film';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {Texture} from '@babylonjs/core/Materials/Textures/texture';
import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {Scene} from '@babylonjs/core/scene';

/** How one part of a car takes the light: colour, metal, shine, clear coat and its own glow. */
export interface Finish{albedo:readonly [number,number,number];metallic:number;roughness:number;glow:readonly [number,number,number];coat:readonly [strength:number,roughness:number];}
/** Finishes a car can have, and cars that can be drawn at once (a replay holds up to 128, and a few more are made to prepare shaders). */
export const PALETTE_COLUMNS=32,PALETTE_ROWS=192;
/** The brightest lamp, emergency lights included: glows are kept as shares of it. */
const BRIGHTEST=2.2;
type Sheet='albedo'|'surface'|'glow'|'coat';
const SHEETS:readonly Sheet[]=['albedo','surface','glow','coat'];
const palettes=new WeakMap<Scene,CarPalette>();

/**
 * The finishes of every car but the player's, one row a car, in four small textures that all of them share.
 *
 * A car used to have a material for each of its fifteen finishes and so a draw for each, and none could be shared, since
 * its paint, wheels, lamps and wetness are its own. Here a vertex says which finish it has, so one car is one mesh, and
 * all cars are drawn with the same material: changing a colour or a lamp changes a few bytes in the car's row.
 */
export class CarPalette{
 static of(scene:Scene):CarPalette{let palette=palettes.get(scene);if(!palette)palettes.set(scene,palette=new CarPalette(scene));return palette;}
 /** For cars with clear coat over some of their parts, and for ordinary traffic, which has none. */
 readonly coated:PBRMaterial;readonly plain:PBRMaterial;
 /** See-through glass is the same on every racing car. */
 readonly glass:PBRMaterial;
 private readonly bytes:Record<Sheet,Uint8Array>;private readonly textures:Record<Sheet,RawTexture>;
 private readonly changed=new Set<Sheet>();private readonly free=Array.from({length:PALETTE_ROWS},(_,i)=>PALETTE_ROWS-1-i);
 private constructor(scene:Scene){
  this.bytes=Object.fromEntries(SHEETS.map(sheet=>[sheet,new Uint8Array(PALETTE_COLUMNS*PALETTE_ROWS*4).fill(255)])) as Record<Sheet,Uint8Array>;
  this.textures=Object.fromEntries(SHEETS.map(sheet=>{
   const texture=RawTexture.CreateRGBATexture(this.bytes[sheet],PALETTE_COLUMNS,PALETTE_ROWS,scene,false,false,Texture.NEAREST_SAMPLINGMODE);
   texture.name=`car-finishes-${sheet}`;texture.gammaSpace=false;texture.wrapU=texture.wrapV=Texture.CLAMP_ADDRESSMODE;return[sheet,texture];
  })) as Record<Sheet,RawTexture>;
  const material=(name:string)=>{
   const m=new PBRMaterial(name,scene);m.albedoColor=Color3.White();m.metallic=1;m.roughness=1;m.albedoTexture=this.textures.albedo;new CarFilm(m);
   m.metallicTexture=this.textures.surface;m.useRoughnessFromMetallicTextureAlpha=false;m.useRoughnessFromMetallicTextureGreen=true;m.useMetallnessFromMetallicTextureBlue=true;
   m.emissiveColor=Color3.White();m.emissiveTexture=this.textures.glow;this.textures.glow.level=BRIGHTEST;return m;
  };
  this.plain=material('traffic-finishes');this.coated=material('car-finishes');
  if(trials.sharp==='a'&&scene.getEngine().isWebGPU&&!isMobileDevice()){new SkinHistory(this.plain,scene);new SkinHistory(this.coated,scene)}
  this.coated.clearCoat.isEnabled=true;this.coated.clearCoat.intensity=1;this.coated.clearCoat.roughness=1;this.coated.clearCoat.texture=this.textures.coat;
  const glass=this.glass=new PBRMaterial('car-glass',scene);dressCarGlass(glass);glass.alpha=ROAD_GLASS_ALPHA;
  scene.onBeforeRenderObservable.add(()=>this.flush());
 }
 /** A row for one car, until it is given back. */
 take():number{const row=this.free.pop();if(row===undefined)throw new Error('More cars than the shared finishes can hold');return row;}
 giveBack(row:number):void{this.free.push(row);}
 /** Where in the textures a finish is. */
 static uv(row:number,column:number):[number,number]{return[(column+.5)/PALETTE_COLUMNS,(row+.5)/PALETTE_ROWS];}
 set(row:number,column:number,finish:Finish):void{
  this.put('albedo',row,column,finish.albedo[0],finish.albedo[1],finish.albedo[2]);this.put('surface',row,column,1,finish.roughness,finish.metallic);
  this.glow(row,column,finish.glow[0],finish.glow[1],finish.glow[2]);this.put('coat',row,column,finish.coat[0],finish.coat[1],0);
 }
 colour(row:number,column:number,r:number,g:number,b:number):void{this.put('albedo',row,column,r,g,b);}
 surface(row:number,column:number,metallic:number,roughness:number):void{this.put('surface',row,column,1,roughness,metallic);}
 glow(row:number,column:number,r:number,g:number,b:number):void{this.put('glow',row,column,r/BRIGHTEST,g/BRIGHTEST,b/BRIGHTEST);}
 coat(row:number,column:number,strength:number,roughness:number):void{this.put('coat',row,column,strength,roughness,0);}
 /** The colour of a finish as it is drawn now. */
 colourOf(row:number,column:number):[number,number,number]{const at=(row*PALETTE_COLUMNS+column)*4,b=this.bytes.albedo;return[b[at]!/255,b[at+1]!/255,b[at+2]!/255];}
 private put(sheet:Sheet,row:number,column:number,x:number,y:number,z:number):void{
  const bytes=this.bytes[sheet],at=(row*PALETTE_COLUMNS+column)*4,byte=(value:number)=>Math.round(Math.min(1,Math.max(0,value))*255),a=byte(x),b=byte(y),c=byte(z);
  if(bytes[at]===a&&bytes[at+1]===b&&bytes[at+2]===c)return;
  bytes[at]=a;bytes[at+1]=b;bytes[at+2]=c;this.changed.add(sheet);
 }
 /** Sends what changed to the graphics card, at most once a frame. */
 flush():void{for(const sheet of this.changed)this.textures[sheet].update(this.bytes[sheet]);this.changed.clear();}
}
/** How much the glass of the player's car hides: tinted from outside, clear for the driver. */
export const GLASS_FROM_OUTSIDE=.49,GLASS_FROM_INSIDE=.05;
/** And that of rivals, traffic and police cars. */
export const ROAD_GLASS_ALPHA=.62;
/** The canopy glass of the racing cars: dark, see-through and shining. */
export function dressCarGlass(glass:PBRMaterial):void{
 new CarFilm(glass,true);
 glass.albedoColor=Color3.FromHexString('#06090b');glass.metallic=0;glass.roughness=.06;
 glass.alpha=GLASS_FROM_OUTSIDE;glass.transparencyMode=PBRMaterial.PBRMATERIAL_ALPHABLEND;glass.backFaceCulling=false;glass.needDepthPrePass=true;glass.indexOfRefraction=1.48;glass.clearCoat.isEnabled=true;glass.clearCoat.intensity=1;glass.clearCoat.roughness=.03;
}
