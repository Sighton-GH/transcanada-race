/**
 * Christmas lights of the Christmas scenery: strings along the eaves of houses, garlands and a gold
 * star on conifers beside the road, and strings round the canopies of the fuel stops.
 *
 * A string is a flat ribbon with bulbs painted on it, so a whole roof edge is two triangles and a tree
 * is one instance. Which houses and trees are lit depends on where they stand, so a place looks the
 * same every time. Nothing here is solid: strings hang on roofs and trees that already are. The bulbs
 * burn steadily; nothing flashes. Original procedural art, no downloads.
 */
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {DynamicTexture} from '@babylonjs/core/Materials/Textures/dynamicTexture';
import {Texture} from '@babylonjs/core/Materials/Textures/texture';
import {Color3} from '@babylonjs/core/Maths/math.color';
import type {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import type {Scene} from '@babylonjs/core/scene';
import type {FacadeMesh} from '../world/facade-mesh';
import {CLAD} from '../world/facade-layers';
import {CARD_TREE_HEIGHT_M,CONIFER_CROWNS,FOLIAGE_CARD_HEIGHT_M,FOLIAGE_SPECIES,coordinateHash} from './coastal-foliage';
import type {TreeInstance} from './roadside-trees';
import type {SceneryLook} from './scenery-look';

/** Bulbs of one repeat of the string: red, gold, green, blue. */
const BULBS=['255,62,48','255,190,70','70,235,110','84,150,255'] as const;
const CELL_PX=64;
/** Height of a string on a roof edge; its bulbs are as far apart. */
export const EAVE_STRING_M=.5;
/** One house in this many stays dark. */
const DARK_HOUSE_IN=4;
/** Trees that can be lit stand this close to the verge; one in LIT_TREE_IN of them is. */
export const LIT_TREE_REACH_M=30;
const LIT_TREE_IN=4,LIT_TREE_HEIGHT_M=[5,34] as const;
/** Lit trees drawn at once, nearest first. */
export const LIT_TREES=48;
const GARLAND_TURNS=7,GARLAND_STEPS=14;

export interface Ribbon {positions:number[];uvs:number[];indices:number[]}
const ribbon=():Ribbon=>({positions:[],uvs:[],indices:[]});
type Point=readonly [number,number,number];
/** Hangs a string between two points, `heightM` tall and centred just below them. */
function hang(out:Ribbon,a:Point,b:Point,heightM:number,startU=0):number{
 const at=out.positions.length/3,endU=startU+Math.max(1,Math.round(Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2])/(heightM*BULBS.length)*BULBS.length))/BULBS.length,top=heightM*.35,bottom=heightM*.65;
 out.positions.push(a[0],a[1]+top,a[2],b[0],b[1]+top,b[2],b[0],b[1]-bottom,b[2],a[0],a[1]-bottom,a[2]);
 out.uvs.push(startU,1,endU,1,endU,0,startU,0);out.indices.push(at,at+1,at+2,at,at+2,at+3);return endU;
}

/**
 * Strings for the pitched roofs of one tile's buildings (positions relative to the tile's anchor): along
 * the eaves, and up the edges of a gable. FacadeWriter.quad writes a roof face as four corners with the
 * eave first, and every triangle of it starts at the first corner.
 */
export function roofStrings(facades:readonly FacadeMesh[]):Ribbon{
 const out=ribbon();
 for(const part of facades){
  if(part.detail)continue;
  const {positions:p,normals:n,codes:k,indices}=part;let last=-1;
  for(let t=0;t<indices.length;t+=3){
   const at=indices[t]!;if(at===last)continue;last=at;
   const clad=k[at*4]!,up=n[at*4+1]!;
   if((clad!==CLAD.shingle&&clad!==CLAD.seam)||up<30||up>125||(at+4)*3>p.length)continue;
   // Every face of a house has its seed, so a house is lit as a whole or not at all.
   if(k[at*4+2]!%DARK_HOUSE_IN===0)continue;
   const corner=(i:number):Point=>{const o=(at+i)*3;return [p[o]!+n[at*4]!/127*.12,p[o+1]!,p[o+2]!+n[at*4+2]!/127*.12];},[a,b,c,d]=[corner(0),corner(1),corner(2),corner(3)];
   const length=Math.hypot(b[0]-a[0],b[2]-a[2]);
   // Level but for the lean of the race frame's axes far from its origin (under 3 degrees).
   if(length<2||Math.abs(a[1]-b[1])>.08*length)continue;
   hang(out,a,b,EAVE_STRING_M);
   // A gable: the ridge is as long as the eave, so the edges run straight up the roof. Their strings hang just clear of the board there.
   if(Math.abs(Math.hypot(c[0]-d[0],c[2]-d[2])-length)<.1){
    const ex=(b[0]-a[0])/length*.08,ez=(b[2]-a[2])/length*.08,off=(q:Point,s:number):Point=>[q[0]+ex*s,q[1],q[2]+ez*s];
    hang(out,off(b,1),off(c,1),EAVE_STRING_M);hang(out,off(a,-1),off(d,-1),EAVE_STRING_M);
   }
  }
 }
 return out;
}

/** A garland wound round a cone of height 1 and foot radius 1 standing on y 0, pointed at the top. */
export function garland():Ribbon{
 const out=ribbon(),steps=GARLAND_TURNS*GARLAND_STEPS,height=.052;
 // The turns are closer together toward the top, where the crown is narrow.
 const at=(i:number)=>{const t=i/steps,y=.03+.93*Math.pow(t,.9),r=1.02-y*.97,a=t*GARLAND_TURNS*2*Math.PI;return {x:Math.cos(a)*r,y,z:Math.sin(a)*r,r};};
 let u=0;
 for(let i=0;i<=steps;i++){
  const p=at(i),v=out.positions.length/3;
  out.positions.push(p.x,p.y+height/2,p.z,p.x,p.y-height/2,p.z);out.uvs.push(u,1,u,0);
  if(i<steps)out.indices.push(v,v+2,v+3,v,v+3,v+1);
  // Bulbs stay about as far apart on every turn of a tree four times as tall as its crown is wide at the foot.
  u+=2*Math.PI*p.r/GARLAND_STEPS*.25/height/BULBS.length;
 }
 return out;
}
/** A five-pointed star, one unit from centre to tip, standing on y 0 and thick in the middle, facing +z and -z. */
function star():{positions:number[];indices:number[]}{
 const positions:number[]=[0,1,.28,0,1,-.28],indices:number[]=[];
 for(let i=0;i<10;i++){const a=Math.PI/2+i*Math.PI/5,r=i%2?.42:1;positions.push(Math.cos(a)*r,1+Math.sin(a)*r,0);}
 for(let i=0;i<10;i++){const a=2+i,b=2+(i+1)%10;indices.push(0,b,a,1,a,b);}
 return {positions,indices};
}

function paintString(texture:DynamicTexture){
 const c=texture.getContext() as unknown as CanvasRenderingContext2D,w=CELL_PX*BULBS.length;
 c.clearRect(0,0,w,CELL_PX);
 // The wire, then each bulb: a soft glow that fades out before the cell's edge, its colour, and a hot middle.
 c.strokeStyle='rgba(24,44,30,.9)';c.lineWidth=2.5;c.beginPath();c.moveTo(0,CELL_PX*.3);c.lineTo(w,CELL_PX*.3);c.stroke();
 BULBS.forEach((rgb,i)=>{
  const x=(i+.5)*CELL_PX,y=CELL_PX*.5,disc=(r:number,style:string)=>{c.fillStyle=style;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill();};
  for(let r=CELL_PX*.47;r>CELL_PX*.2;r-=2)disc(r,`rgba(${rgb},.05)`);
  disc(CELL_PX*.2,`rgba(${rgb},1)`);disc(CELL_PX*.09,'rgba(255,250,236,.85)');
 });
 texture.update();
}

/** Which conifers beside the road are lit, nearest to `focus` first. */
export function litTrees(trees:readonly TreeInstance[],focus:Readonly<{x:number;z:number}>,count=LIT_TREES):TreeInstance[]{
 return trees.filter(tree=>tree.roadsideM!==undefined&&tree.roadsideM<=LIT_TREE_REACH_M&&CONIFER_CROWNS[tree.variant]!==undefined
  &&tree.heightM!==undefined&&tree.heightM>=LIT_TREE_HEIGHT_M[0]&&tree.heightM<=LIT_TREE_HEIGHT_M[1]&&coordinateHash(tree.x,tree.z,2512)*LIT_TREE_IN<1)
  .map(tree=>({tree,d:Math.hypot(tree.x-focus.x,tree.z-focus.z)})).sort((a,b)=>a.d-b.d||a.tree.x-b.tree.x).slice(0,count).map(entry=>entry.tree);
}
/** Garland and star matrices of lit trees (column-major, 16 numbers each), fitted to each tree's crown, relative to `anchor`. */
export function litTreeMatrices(trees:readonly TreeInstance[],anchor:Readonly<{x:number;y:number;z:number}>={x:0,y:0,z:0}):{garlands:Float32Array;stars:Float32Array}{
 const garlands=new Float32Array(trees.length*16),stars=new Float32Array(trees.length*16);
 trees.forEach((tree,i)=>{
  // Read the tree's own size and place back from its drawn crown (roadside-trees.ts instanceFor).
  const m=tree.leaves,crown=CONIFER_CROWNS[tree.variant]!,spec=FOLIAGE_SPECIES[tree.variant]!,wide=Math.hypot(m[0]!,m[2]!),tall=m[5]!;
  const x=tree.x-anchor.x+m[12]!,z=tree.z-anchor.z+m[14]!,cardTop=tree.y-anchor.y+m[13]!+FOLIAGE_CARD_HEIGHT_M/2*tall,top=cardTop-.02*FOLIAGE_CARD_HEIGHT_M*tall,foot=cardTop-crown.bottom*FOLIAGE_CARD_HEIGHT_M*tall,radius=crown.halfWidth*.8*spec.cardWidthM*wide,turn=coordinateHash(tree.x,tree.z,77)*2*Math.PI;
  const cos=Math.cos(turn),sin=Math.sin(turn),put=(out:Float32Array,sx:number,sy:number,y:number)=>out.set([cos*sx,0,-sin*sx,0,0,sy,0,0,sin*sx,0,cos*sx,0,x,y,z,1],i*16);
  put(garlands,radius,top-foot,foot);
  const size=Math.min(1.1,.045*CARD_TREE_HEIGHT_M*tall);put(stars,size,size,top-size*.35);
 });
 return {garlands,stars};
}

export class ChristmasLights {
 private readonly texture:DynamicTexture;private readonly strings:StandardMaterial;private readonly gold:StandardMaterial;
 private readonly garlands:Mesh;private readonly stars:Mesh;private readonly canopies:Mesh[]=[];
 private readonly tiles=new Map<string,{facades:readonly FacadeMesh[];anchor:Readonly<{x:number;y:number;z:number}>;mesh:Mesh|null}>();
 private on=false;
 constructor(private readonly scene:Scene,private readonly parent:TransformNode){
  this.texture=new DynamicTexture('christmas-light-string',{width:CELL_PX*BULBS.length,height:CELL_PX},scene,true);
  this.texture.hasAlpha=true;this.texture.wrapU=Texture.WRAP_ADDRESSMODE;this.texture.wrapV=Texture.CLAMP_ADDRESSMODE;this.texture.anisotropicFilteringLevel=4;paintString(this.texture);
  const lit=(name:string)=>{const m=new StandardMaterial(name,scene);m.disableLighting=true;m.diffuseColor=Color3.Black();m.specularColor=Color3.Black();m.backFaceCulling=false;return m;};
  this.strings=lit('christmas-lights');this.strings.emissiveTexture=this.texture;this.strings.opacityTexture=this.texture;this.strings.zOffset=-1;
  this.gold=lit('christmas-star');this.gold.emissiveColor=new Color3(1,.8,.3);
  const wound=garland(),pointed=star();
  this.garlands=this.mesh('christmas-garlands',wound);this.stars=this.mesh('christmas-stars',{...pointed,uvs:new Array<number>(pointed.positions.length/3*2).fill(0)});this.stars.material=this.gold;
  for(const mesh of [this.garlands,this.stars]){mesh.parent=parent;mesh.setEnabled(false);}
 }
 private mesh(name:string,shape:Ribbon):Mesh{
  const mesh=new Mesh(name,this.scene),data=new VertexData();data.positions=shape.positions;data.indices=shape.indices;data.uvs=shape.uvs;
  const normals:number[]=[];VertexData.ComputeNormals(shape.positions,shape.indices,normals);data.normals=normals;data.applyToMesh(mesh);
  mesh.material=this.strings;mesh.isPickable=false;mesh.receiveShadows=false;return mesh;
 }
 get lit():boolean{return this.on;}
 /** Turns the lights on for Christmas and off for every other look. True when that changed. */
 setLook(look:SceneryLook):boolean{
  const on=look==='christmas';if(on===this.on)return false;this.on=on;
  for(const mesh of this.canopies)mesh.setEnabled(on);
  for(const [id,tile] of this.tiles)if(on)this.lightTile(id,tile);else{tile.mesh?.dispose();tile.mesh=null;}
  if(!on){this.garlands.setEnabled(false);this.stars.setEnabled(false);}
  return true;
 }
 /** The buildings of a tile came into memory; the returned function takes their lights down. */
 addBuildings(id:string,facades:readonly FacadeMesh[],anchor:Readonly<{x:number;y:number;z:number}>):()=>void{
  const tile={facades,anchor,mesh:null as Mesh|null};this.tiles.set(id,tile);if(this.on)this.lightTile(id,tile);
  return ()=>{tile.mesh?.dispose();if(this.tiles.get(id)===tile)this.tiles.delete(id);};
 }
 private lightTile(id:string,tile:{facades:readonly FacadeMesh[];anchor:Readonly<{x:number;y:number;z:number}>;mesh:Mesh|null}){
  const strings=roofStrings(tile.facades);if(!strings.indices.length||tile.mesh)return;
  const mesh=this.mesh(`christmas-roof-lights-${id}`,strings);mesh.parent=this.parent;mesh.position.set(tile.anchor.x,tile.anchor.y,tile.anchor.z);tile.mesh=mesh;
 }
 /** A string round the edge of a box (a fuel stop's canopy fascia), drawn with it. */
 addCanopy(box:Mesh):Mesh{
  const {minimum:a,maximum:b}=box.getBoundingInfo(),out=ribbon(),y=a.y,ring:Point[]=[[a.x-.06,y,a.z-.06],[b.x+.06,y,a.z-.06],[b.x+.06,y,b.z+.06],[a.x-.06,y,b.z+.06]];
  ring.forEach((p,i)=>hang(out,p,ring[(i+1)%4]!,EAVE_STRING_M));
  const mesh=this.mesh(`christmas-canopy-lights-${box.name}`,out);mesh.parent=box;mesh.setEnabled(this.on);this.canopies.push(mesh);return mesh;
 }
 /** Before a fuel stop is taken down. */
 removeCanopy(box:Mesh):void{for(let i=this.canopies.length-1;i>=0;i--)if(this.canopies[i]!.parent===box){this.canopies[i]!.dispose();this.canopies.splice(i,1);}}
 /** Lights the chosen trees near the camera. Call it when the drawn trees change. */
 selectTrees(trees:readonly TreeInstance[],focus:Readonly<{x:number;z:number}>,anchor:Readonly<{x:number;y:number;z:number}>={x:0,y:0,z:0}):void{
  if(!this.on)return;
  const chosen=litTrees(trees,focus),{garlands,stars}=litTreeMatrices(chosen,anchor);
  for(const [mesh,matrices] of [[this.garlands,garlands],[this.stars,stars]] as const){mesh.position.set(anchor.x,anchor.y,anchor.z);mesh.setEnabled(chosen.length>0);mesh.thinInstanceSetBuffer('matrix',matrices,16);}
 }
 dispose():void{
  for(const tile of this.tiles.values())tile.mesh?.dispose();this.tiles.clear();
  for(const mesh of [...this.canopies,this.garlands,this.stars])mesh.dispose();
  this.strings.dispose();this.gold.dispose();this.texture.dispose();
 }
}
