/**
 * The unmown grass beside the road: tufts, seed heads, weeds and flowers on upright cards, grown a stretch at a time
 * around the camera on the points verge-strips.ts laid out, and gone again behind it. Short by the gravel, tall further
 * out; green on the coast, straw from Lytton to Kamloops; with flowers in spring and summer, dead stalks in winter.
 */
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {Texture} from '@babylonjs/core/Materials/Textures/texture';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {Material} from '@babylonjs/core/Materials/material';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {BoundingInfo} from '@babylonjs/core/Culling/boundingInfo';
import type {Scene} from '@babylonjs/core/scene';
import type {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import type {SceneryLook} from '../scenery-look';
import {GROUND_FILES} from '../generated/ground-art';
import {ForestPlugin,smoothEdges,type ForestState} from './forest-shaders';
import {VERGE_COLUMNS,VERGE_STRIPS} from './verge-strips';
import {landRegion} from './surface-look';
import type {ForestGround} from './forest';

/** By level of detail: tufts a square metre by the road, and how far off grass is drawn, metres. */
export const VERGE_LEVELS:readonly {readonly perM2:number;readonly reachM:number}[]=[{perM2:0,reachM:0},{perM2:0,reachM:0},{perM2:.7,reachM:32},{perM2:1.5,reachM:52},{perM2:2.8,reachM:78},{perM2:4.6,reachM:115}];
/** Rows of points in one stretch of grass (48 m), which is one draw. */
const CHUNK_ROWS=8;
/** Share of the full number of tufts in each lane between two points across, from the gravel outward; the outer ones are larger. */
const SPREAD=[1.5,1.15,.7,.42,.26] as const,TALL=[.32,.5,.7,.82,.9] as const;
const TILE={green:0,mixed:1,straw:2,weeds:3,daisies:4,lupins:5,clover:6,stalks:7} as const;
/** Shares of the cards for a place and a season. `straw` is 0 (lush) to 1 (dry grassland). */
export function vergeMix(straw:number,look:SceneryLook):readonly (readonly [number,number])[]{
 const cold=look==='winter'||look==='christmas',fall=look==='autumn',spring=look==='spring',dry=Math.min(1,Math.max(0,straw+(cold?.45:fall?.15:spring?-.2:0))),wet=1-dry;
 return [[TILE.green,.9*wet*wet+.06*wet],[TILE.mixed,.2*wet*(.2+dry)+.02],[TILE.straw,.9*dry*dry*dry+.01],[TILE.weeds,cold?0:.012],[TILE.stalks,cold||fall?.1:.006+.03*dry],[TILE.clover,cold?0:.2*wet],
  [TILE.daisies,cold||fall?0:.05*wet*(spring?1.5:1)],[TILE.lupins,cold||fall?0:.035*wet*(spring?2.2:.8)]];
}
interface Strips {readonly points:Float32Array;readonly rows:number;readonly ground:ForestGround;readonly straw:number;readonly centres:Float32Array;readonly chunks:Map<number,Mesh|null>}
const hash=(a:number,b:number,c:number)=>{let h=Math.imul(a|0,374761393)^Math.imul(b|0,668265263)^Math.imul(c|0,1274126177);h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0);};
export class Verge {
 readonly material:StandardMaterial;private readonly tiles=new Map<string,Strips>();private detail=0;private look:SceneryLook='summer';private at:{x:number;z:number}|null=null;private readonly sheets:Texture[]=[];private built=0;
 constructor(private readonly scene:Scene,private readonly parent:TransformNode,private readonly state:ForestState){
  const m=this.material=new StandardMaterial('verge-grass',scene);m.diffuseColor=Color3.White();m.specularColor=Color3.Black();m.backFaceCulling=false;m.transparencyMode=Material.MATERIAL_OPAQUE;new ForestPlugin(m,'verge',state);smoothEdges(m,state);
 }
 get count():number{return this.built;}
 addTile(id:string,points:Float32Array,ground:ForestGround,heightM:number):void{
  this.removeTile(id);const rows=points.length/(VERGE_STRIPS*VERGE_COLUMNS*3);if(!Number.isInteger(rows)||rows<2)return;
  const n=Math.ceil((rows-1)/CHUNK_ROWS),centres=new Float32Array(VERGE_STRIPS*n*2).fill(NaN);
  for(let s=0;s<VERGE_STRIPS;s++)for(let c=0;c<n;c++){
   // Any point of the stretch that is ground tells where it is.
   for(let r=c*CHUNK_ROWS;r<=Math.min(rows-1,(c+1)*CHUNK_ROWS)&&Number.isNaN(centres[(s*n+c)*2]!);r++)for(let k=0;k<VERGE_COLUMNS;k++){const i=((s*rows+r)*VERGE_COLUMNS+k)*3;if(!Number.isNaN(points[i]!)){centres[(s*n+c)*2]=points[i]!;centres[(s*n+c)*2+1]=points[i+2]!;break;}}
  }
  this.tiles.set(id,{points,rows,ground,straw:landRegion({lon:ground.lon,lat:ground.lat,heightM}).straw,centres,chunks:new Map()});this.at=null;
 }
 private clear(t:Strips):void{for(const mesh of t.chunks.values())mesh?.dispose();t.chunks.clear();}
 removeTile(id:string):void{const t=this.tiles.get(id);if(!t)return;this.clear(t);this.tiles.delete(id);}
 setDetail(detail:number):void{
  const next=Math.min(VERGE_LEVELS.length-1,Math.max(0,Math.round(detail)));if(next===this.detail)return;this.detail=next;this.state.vergeReachM=VERGE_LEVELS[next]!.reachM;for(const t of this.tiles.values())this.clear(t);this.at=null;
  if(VERGE_LEVELS[next]!.reachM>0&&!this.sheets.length){
   const sheet=(url:string,name:string)=>{const t=new Texture(url,this.scene,false,false,Texture.TRILINEAR_SAMPLINGMODE);t.name=name;t.anisotropicFilteringLevel=4;t.wrapU=t.wrapV=Texture.CLAMP_ADDRESSMODE;this.sheets.push(t);return t;};
   this.state.vergeColour=sheet(GROUND_FILES['tufts-colour'].url,'tufts-colour');this.state.vergeShape=sheet(GROUND_FILES['tufts-shape'].url,'tufts-shape');
  }
 }
 setLook(look:SceneryLook):void{if(look===this.look)return;this.look=look;for(const t of this.tiles.values())this.clear(t);this.at=null;}
 /** Grows what came near and drops what fell behind; at most a few stretches a frame. `x`,`z`: the camera in the route's frame. */
 update(x:number,z:number):void{
  const {reachM}=VERGE_LEVELS[this.detail]!;if(!reachM)return;if(this.at&&Math.hypot(x-this.at.x,z-this.at.z)<4)return;
  let budget=3;const near=(reachM+32)**2,far=(reachM+66)**2;let waiting=false;
  for(const t of this.tiles.values()){
   const n=t.centres.length/2;
   for(let i=0;i<n;i++){
    const dx=t.centres[i*2]!-x,dz=t.centres[i*2+1]!-z,d=dx*dx+dz*dz,have=t.chunks.has(i);
    if(d<near&&!have){if(budget>0){budget--;t.chunks.set(i,this.grow(t,i));}else waiting=true;}
    else if(d>far&&have){t.chunks.get(i)?.dispose();t.chunks.delete(i);}
   }
  }
  if(!waiting)this.at={x,z};
 }
 private grow(t:Strips,index:number):Mesh|null{
  const chunks=t.centres.length/2/VERGE_STRIPS,strip=Math.floor(index/chunks),first=(index%chunks)*CHUNK_ROWS,{points:p,rows}=t,level=VERGE_LEVELS[this.detail]!,mix=vergeMix(t.straw,this.look),total=mix.reduce((a,m)=>a+m[1],0),spring=this.look==='spring',fall=this.look==='autumn';
  const out:number[]=[];let seed=hash(index,strip,Math.round(p[0]||1));const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;let h=seed;h=Math.imul(h^(h>>>15),2246822519);return ((h^(h>>>13))>>>0)/4294967296;};
  for(let r=first;r<Math.min(rows-1,first+CHUNK_ROWS);r++)for(let c=0;c<VERGE_COLUMNS-1;c++){
   const a=((strip*rows+r)*VERGE_COLUMNS+c)*3,b=a+3,d=a+VERGE_COLUMNS*3,e=d+3;if([a,b,d,e].some(i=>Number.isNaN(p[i]!)))continue;
   const area=Math.hypot(p[b]!-p[a]!,p[b+2]!-p[a+2]!)*Math.hypot(p[d]!-p[a]!,p[d+2]!-p[a+2]!),lane=strip===2?2:c,want=area*level.perM2*SPREAD[lane]!,n=Math.floor(want)+(rand()<want%1?1:0);
   for(let k=0;k<n;k++){
    const u=rand(),v=rand(),at=(o:number)=>(p[a+o]!*(1-u)+p[b+o]!*u)*(1-v)+(p[d+o]!*(1-u)+p[e+o]!*u)*v;
    let pick=rand()*total,tile=0;for(const [i,w] of mix){if((pick-=w)<0){tile=i;break;}}
    const size=(.85+.55*rand())*(.8+.25*lane),tall=TALL[lane]!*(tile===TILE.clover?.75:1)*(.7+.55*rand());out.push(at(0),at(1),at(2),size,tall*size*.95,tile,rand(),rand());
   }
  }
  const n=out.length/8;if(!n)return null;
  const x0=out[0]!,y0=out[1]!,z0=out[2]!,position=new Float32Array(n*12),sizeOf=new Float32Array(n*16),dress=new Float32Array(n*16),tone=new Float32Array(n*16),indices=n*4<65536?new Uint16Array(n*6):new Uint32Array(n*6),min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<n;i++){
   const [x,y,z,w,h,tile,own,warm]=out.slice(i*8,i*8+8) as [number,number,number,number,number,number,number,number],px=x-x0,py=y-y0-.03,pz=z-z0;
   for(let c=0;c<4;c++){const j=i*4+c;position.set([px,py,pz],j*3);sizeOf.set([w,h,(own<.5?-1:1)*(tile+1),c+Math.min(.99,own)],j*4);dress.set(spring?[.6,.78,.2,.35]:fall?[.62,.56,.22,.4]:[.52,.6,.2,.12],j*4);tone.set([.5*(tile===TILE.straw||tile===TILE.stalks?.6:tile===TILE.mixed?.8:.95)*(.8+.4*own),.35+.3*warm,.55,Math.min(1,Math.max(0,(y+t.ground.seaOffsetM)/4000))],j*4);}
   indices.set([i*4,i*4+1,i*4+2,i*4,i*4+2,i*4+3],i*6);[px,py,pz].forEach((q,k)=>{min[k]=Math.min(min[k]!,q-1);max[k]=Math.max(max[k]!,q+1.4);});
  }
  const mesh=new Mesh('verge-grass',this.scene),engine=this.scene.getEngine();mesh.parent=this.parent;mesh.position.set(x0,y0,z0);mesh.material=this.material;mesh.isPickable=false;mesh.receiveShadows=true;mesh.setVerticesData(VertexBuffer.PositionKind,position,false,3);
  for(const [kind,data] of [['treeSize',sizeOf],['treeLook',dress],['treeTone',tone]] as const)mesh.setVerticesBuffer(new VertexBuffer(engine,data,kind,false,false,4));
  mesh.setIndices(indices);mesh.setBoundingInfo(new BoundingInfo(Vector3.FromArray(min),Vector3.FromArray(max)));this.built+=n;mesh.onDisposeObservable.addOnce(()=>{this.built-=n;});return mesh;
 }
 dispose():void{for(const id of [...this.tiles.keys()])this.removeTile(id);for(const t of this.sheets)t.dispose();this.material.dispose();}
}
