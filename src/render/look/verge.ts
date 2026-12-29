import {look as routeLook} from '../../world/styles/active'
import {Snowbanks} from './snowbanks';
import {BladeOrder} from './blade-order';
/**
 * The unmown grass beside the road: tufts, seed heads, weeds and flowers on upright cards, grown a stretch at a time
 * around the camera on the points verge-strips.ts laid out, and gone again behind it. Short by the gravel, tall further
 * out; green on the coast, straw from Lytton to Kamloops; with flowers in spring and summer, dead stalks in winter.
 * Around the camera the grass itself is blades with a shape of their own, in clumps (Medium and up): a card is flat, and shows it near by.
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
import {bladesAt,ForestPlugin,smoothEdges,type ForestState} from './forest-shaders';
import {BLADE_ROWS,VERGE_ROW_M,VERGE_COLUMNS,VERGE_STRIPS} from './verge-strips';
import {landRegion} from './surface-look';
import type {ForestGround} from './forest';
import {withinReach,type TreeBounds} from './tree-bounds';

/** By level of detail: tufts a square metre by the road, and how far off grass is drawn, metres. */
export const VERGE_LEVELS:readonly {readonly perM2:number;readonly reachM:number}[]=[{perM2:0,reachM:0},{perM2:0,reachM:0},{perM2:.7,reachM:32},{perM2:1.5,reachM:52},{perM2:2.8,reachM:78},{perM2:4.6,reachM:115}];
/** Rows of points in one stretch of grass (48 m), which is one draw. */
const CHUNK_ROWS=8;
/** Blades by level of detail: clumps a square metre by the road, and how far off they stand, metres. */
export const BLADE_LEVELS:readonly {readonly perM2:number;readonly reachM:number}[]=[{perM2:0,reachM:0},{perM2:0,reachM:0},{perM2:4.5,reachM:20},{perM2:9,reachM:34},{perM2:12,reachM:44},{perM2:15,reachM:58}];
/** Blades in a clump, and how wide a clump is, metres. */
const CLUMP_BLADES=15,CLUMP_M=.27;
/** From here on a blade is one triangle instead of three: no bend can be seen in it. */
const BLADE_PLAIN_M=11;
/** Share of the clumps at each point across, from the gravel outward, and how high the grass stands there, metres. It thins out and gets shorter up the slope, and nowhere ends. */
const BLADE_SPREAD=[1.1,1.1,.95,.68,.46,.34,.24,.16,.08,0] as const,BLADE_TALL=[.1,.16,.24,.36,.48,.51,.46,.38,.32,.29] as const;
/** The same for the tufts on cards. */
const SPREAD=[1.4,1.25,.9,.58,.38,.28,.2,.13,.07,0] as const,TALL=[.14,.21,.31,.46,.61,.7,.66,.58,.5,.42] as const;
/** Between the tall patches: the share of the grass that stands there all the same, and its height beside theirs. */
const SHORT_SHARE=.62,SHORT=.55;
/** The grass of a grass median, which is the same from edge to edge. */
const MEDIAN_POINT=2;
/** How much of its colour the grass takes from the land it stands on, at the gravel and out on the slope (land-ground.ts `colourAt`). */
const LIKE_LAND=[.3,.8] as const;
const likeLand=(out:number)=>LIKE_LAND[0]+(LIKE_LAND[1]-LIKE_LAND[0])*Math.min(1,out*1.6);
/** Weeds and flowers stand up from all sides from this level of detail, on so many cards. */
const PLANTS_FROM_DETAIL=3,PLANT_CARDS=3;
const TILE={green:0,mixed:1,straw:2,weeds:3,daisies:4,lupins:5,clover:6,stalks:7} as const;
/** Draw a whole stretch from one plant community. A median or a recently cut
 * verge has no flowering heads. Above the passes the growing season starts later. */
export function vergeBloom(lon:number,straw:number,look:SceneryLook,patch:number):number{
 if(look!=='spring'&&look!=='summer')return 0;
 if(straw>.8)return 0;
 const spring=look==='spring';
 const chance=routeLook?routeLook.bloom:lon < -122.7 ? .12 : lon < -121.25 ? .28 : lon < -119.75 ? .08 :
  lon < -118.75 ? .31 : lon < -117.12 ? (spring?.08:.23) : (spring?0:.16);
 return patch<chance?1:0;
}
/** Shares of the cards for a place and a season. `straw` is 0 (lush) to 1 (dry grassland). */
export function vergeMix(straw:number,look:SceneryLook,bloom=1):readonly (readonly [number,number])[]{
 const cold=look==='winter'||look==='christmas',fall=look==='autumn',spring=look==='spring',dry=Math.min(1,Math.max(0,straw+(cold?.45:fall?.15:spring?-.2:0))),wet=1-dry;
 return [[TILE.green,.9*wet*wet+.06*wet],[TILE.mixed,.2*wet*(.2+dry)+.02],[TILE.straw,.9*dry*dry*dry+.01],[TILE.weeds,cold?0:.012+.025*dry],[TILE.stalks,cold||fall?.05:spring?.002+.006*dry:.004+.012*dry],[TILE.clover,cold||fall?0:.05*wet*bloom],
  [TILE.daisies,cold||fall?0:.024*wet*bloom*(spring?1.5:1)],[TILE.lupins,cold||fall?0:.012*wet*bloom*(spring?2.2:.8)]];
}
/** One clump, a metre high and lying round its own middle: five points a blade, which the shader bends outward. The same for every clump; each is turned and sized.
 * The list of triangles holds first the blades as one triangle each, for further off, then as three. */
export function clumpShape():{position:Float32Array;blade:Float32Array;indices:Uint16Array}{
 const n=CLUMP_BLADES,position=new Float32Array(n*15),blade=new Float32Array(n*20),indices=new Uint16Array(n*12);
 for(let i=0;i<n;i++){
  const own=(i*.618034+.13)%1,round=i*2.39996,r=CLUMP_M*Math.sqrt((i+.5)/n),x=Math.cos(round)*r,z=Math.sin(round)*r,high=.62+.38*((i*.7548+.4)%1),way=round+(own-.5)*1.6,turn=((way/6.2832)+.25+(own-.5)*.3+2)%1;
  [[-1,0],[1,0],[-1,.52],[1,.52],[0,1]].forEach(([side,up],k)=>{const v=i*5+k;position.set([x,high*up!,z],v*3);blade.set([side!,up!,own,turn],v*4);});
  indices.set([0,1,4].map(k=>i*5+k),i*3);indices.set([0,1,3,0,3,2,2,3,4].map(k=>i*5+k),(n+i*3)*3);
 }
 return {position,blade,indices};
}
/** Colour of living grass in a season (display values) and the share of it that is straw. */
export function bladeColour(straw:number,look:SceneryLook):readonly [number,number,number,number]{
 const cold=look==='winter'||look==='christmas',dry=Math.min(1,Math.max(0,straw+(cold?.6:look==='autumn'?.25:look==='spring'?-.2:0))),c=look==='spring'?[.32,.5,.17]:look==='autumn'?[.42,.45,.18]:cold?[.38,.38,.21]:[.29,.44,.16];
 return [c[0]!,c[1]!,c[2]!,Math.min(.95,.05+.9*dry)];
}
/** The land's own colour at a place of the race (display values), null where the map is blank or not painted yet; `version` goes up as more of it is. */
export interface LandTint {colourAt(x:number,y:number,z:number):readonly [number,number,number]|null;readonly version:number}
/** What a stretch of grass was grown on: a point of it, and the land's colour there at the time. */
interface GrownOn {readonly spot:readonly [number,number,number];readonly tint:readonly [number,number,number]|null}
/** The colour of a tuft on a card: that of the blades, as much of it straw as its picture shows, and how much of the picture's own colour it replaces. */
export function tuftColour([r,g,b,straw]:readonly [number,number,number,number],dead:number):readonly [number,number,number,number]{
 const light=r*.3+g*.6+b*.1,share=Math.min(.9,straw*.7+dead*.35);return [r+(light*1.17-r)*share,g+(light*1.03-g)*share,b+(light*.72-b)*share,.8];
}
/** What a mesh of blades holds: its clumps and the ground they cover (from and to in x, then in z). */
interface Standing extends GrownOn {readonly clumps:number;readonly box:readonly [number,number,number,number]}
interface Strips {/** Stretches of blades, by number. */readonly blades:Map<number,Mesh|null>;readonly points:Float32Array;readonly rows:number;readonly ground:ForestGround;readonly straw:number;readonly centres:Float32Array;readonly bladeCentres:Float32Array;readonly bounds:TreeBounds;readonly chunks:Map<number,Mesh|null>}
/** Keep the same distance samples for the lifetime of the tile. Grass blades prefer the middle row by the
 * shoulder. Where that point is missing, take the first ground in the stretch, as for grass cards. */
function stripCentres(points:Float32Array,rows:number,step:number,bounds:TreeBounds):Float32Array{
 const n=Math.ceil((rows-1)/step),centres=new Float32Array(VERGE_STRIPS*n*2).fill(NaN);
 for(let s=0;s<VERGE_STRIPS;s++)for(let c=0;c<n;c++){
  const first=s*rows+c*step,last=s*rows+Math.min(rows-1,(c+1)*step);
  let at=step===BLADE_ROWS?(Math.min(last,first+BLADE_ROWS/2)*VERGE_COLUMNS+2)*3:-1;
  if(at<0||Number.isNaN(points[at]!)){
   const end=(last+1)*VERGE_COLUMNS*3;
   at=first*VERGE_COLUMNS*3;
   while(at<end&&Number.isNaN(points[at]!))at+=3;
   if(at===end)continue;
  }
  const x=points[at]!,z=points[at+2]!,i=(s*n+c)*2;
  centres[i]=x;centres[i+1]=z;
  bounds.left=Math.min(bounds.left,x);bounds.right=Math.max(bounds.right,x);
  bounds.bottom=Math.min(bounds.bottom,z);bounds.top=Math.max(bounds.top,z);
 }
 return centres;
}
function clearStretches(set:Map<number,Mesh|null>):void{
 for(const mesh of set.values())mesh?.dispose();
 set.clear();
}
/** A number of a list of points across, between two of them. */
const across=(list:readonly number[],from:number,to:number,u:number)=>list[from]!+(list[to]!-list[from]!)*u;
/** How well the grass grows here, .4 to 1.1: tall and thick in one place, thin in another, over some twenty metres. */
const patchAt=(x:number,z:number)=>.75+.35*Math.sin(x*.21+z*.13)*Math.sin(z*.17-x*.09);
const hash=(a:number,b:number,c:number)=>{let h=Math.imul(a|0,374761393)^Math.imul(b|0,668265263)^Math.imul(c|0,1274126177);h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0);};
/** The next number, 0 to 1, of a row that starts from what is in `state`. The state is kept in an array: a whole number this large in a variable is a new object each time, and grass grows all the way along a drive. */
function roll(state:Uint32Array):number{
 let h=state[0]=Math.imul(state[0]!,1664525)+1013904223;h=Math.imul(h^(h>>>15),2246822519);return ((h^(h>>>13))>>>0)/4294967296;
}
const SEED=new Uint32Array(1),rand=()=>roll(SEED);
/** A coordinate of a point inside the four corners a, b, d and e of a piece of verge. */
const inside=(p:Float32Array,a:number,b:number,d:number,e:number,u:number,v:number)=>(p[a]!*(1-u)+p[b]!*u)*(1-v)+(p[d]!*(1-u)+p[e]!*u)*v;
/** Stretches of blades to grow in one frame, by how far the camera went since the last. */
export const bladeBudget=(movedM:number):number=>Math.min(4,Math.max(2,Math.ceil(movedM*VERGE_STRIPS/(BLADE_ROWS*VERGE_ROW_M))));
/** How far along the way the camera goes stretches are grown early, metres: before they come within reach, never at once inside it. */
const LEAD_M=30;
/** Squared distance to the way the camera takes next, `x`,`z` from the camera and `dx`,`dz` its direction (nothing while it stands). */
export function stripDistance(x:number,z:number,dx:number,dz:number):number{
 const ahead=Math.min(LEAD_M,Math.max(0,x*dx+z*dz));
 return (x-dx*ahead)**2+(z-dz*ahead)**2;
}
export class Verge {
 readonly banks:Snowbanks;
 snowDepth=0;
 readonly material:StandardMaterial;readonly bladeMaterial:StandardMaterial;private bladesAt:{x:number;z:number}|null=null;private bladesBuilt=0;private readonly clump=clumpShape();private readonly tiles=new Map<string,Strips>();private detail=0;private look:SceneryLook='summer';private at:{x:number;z:number}|null=null;private readonly sheets:Texture[]=[];private built=0;
 constructor(private readonly scene:Scene,private readonly parent:TransformNode,private readonly state:ForestState){
  this.banks=new Snowbanks(parent);
  const plain=(name:string)=>{const m=new StandardMaterial(name,scene);m.diffuseColor=Color3.White();m.specularColor=Color3.Black();m.backFaceCulling=false;m.transparencyMode=Material.MATERIAL_OPAQUE;return m;};
  new ForestPlugin(this.material=plain('verge-grass'),'verge',state);smoothEdges(this.material,state);new ForestPlugin(this.bladeMaterial=plain('verge-blades'),'blade',state);
 }
 get count():number{return this.built;}
 /** The land under the grass, whose colour it takes: set by the world. */
 land:LandTint|null=null;private landSeen=-1;
 /** Grass to be grown again: before its land was painted, or for another season or level. It stands until what takes its place is there, so no verge is ever bare. */
 private readonly stale=new WeakSet<Mesh>();
 private invalidate(t:Strips):void{
  if(!VERGE_LEVELS[this.detail]!.reachM){this.clear(t);return;}
  for(const set of [t.chunks,t.blades])for(const [i,m] of set){if(m)this.stale.add(m);else set.delete(i);}
 }
 private replace(set:Map<number,Mesh|null>,i:number,made:Mesh|null):void{const previous=set.get(i);set.set(i,made);previous?.dispose();}
 private isStale(set:Map<number,Mesh|null>,i:number):boolean{const m=set.get(i);return !!m&&this.stale.has(m);}
 private followLand():void{
  const {land}=this;if(!land||land.version===this.landSeen)return;this.landSeen=land.version;
  for(const t of this.tiles.values())for(const set of [t.chunks,t.blades])for(const mesh of set.values()){
   if(!mesh)continue;const {spot,tint}=mesh.metadata as GrownOn,now=land.colourAt(...spot);if(now===tint||now&&tint&&now.every((c,k)=>Math.abs(c-tint[k]!)<.03))continue;
   this.stale.add(mesh);this.at=this.bladesAt=null;
  }
 }
 /** Colour of the grass at a place and how much of it is straw: the season's, and up the slope more and more that of the land it stands on. `out`: 0 at the gravel, 1 at the last point. */
 private tintAt(own:readonly [number,number,number,number],x:number,y:number,z:number,out:number):readonly [number,number,number,number]{
  const land=this.land?.colourAt(x,y,z);if(!land)return own;const t=likeLand(out);
  return [own[0]+(land[0]-own[0])*t,own[1]+(land[1]-own[1])*t,own[2]+(land[2]-own[2])*t,own[3]*(1-.7*t)];
 }
 /** Clumps of blades standing now. */
 get clumps():number{return this.bladesBuilt;}
 /** Triangles of grass blades in a picture that has them all in view. */
 get bladeTriangles():number{let n=0;for(const t of this.tiles.values())for(const m of t.blades.values())if(m?.isVisible)n+=m.thinInstanceCount*m.subMeshes[0]!.indexCount/3;return n;}
 addTile(id:string,points:Float32Array,ground:ForestGround,heightM:number):void{
  this.removeTile(id);const rows=points.length/(VERGE_STRIPS*VERGE_COLUMNS*3);if(!Number.isInteger(rows)||rows<2)return;
  const bounds={left:Infinity,right:-Infinity,bottom:Infinity,top:-Infinity};
  const centres=stripCentres(points,rows,CHUNK_ROWS,bounds),bladeCentres=stripCentres(points,rows,BLADE_ROWS,bounds);
  this.banks.invalidate();
  this.tiles.set(id,{points,rows,ground,straw:landRegion({lon:ground.lon,lat:ground.lat,heightM}).straw,centres,bladeCentres,bounds,chunks:new Map(),blades:new Map()});this.at=this.bladesAt=null;
 }
 private clear(t:Strips):void{clearStretches(t.chunks);clearStretches(t.blades);}
 removeTile(id:string):void{const t=this.tiles.get(id);if(!t)return;this.clear(t);this.tiles.delete(id);this.banks.invalidate();}
 setDetail(detail:number):void{
  const next=Math.min(VERGE_LEVELS.length-1,Math.max(0,Math.round(detail)));if(next===this.detail)return;this.detail=next;this.state.vergeReachM=VERGE_LEVELS[next]!.reachM;this.state.bladeReachM=BLADE_LEVELS[next]!.reachM;for(const t of this.tiles.values())this.invalidate(t);this.at=this.bladesAt=null;
  if(VERGE_LEVELS[next]!.reachM>0&&!this.sheets.length){
   const sheet=(url:string,name:string)=>{const t=new Texture(url,this.scene,false,false,Texture.TRILINEAR_SAMPLINGMODE);t.name=name;t.anisotropicFilteringLevel=4;t.wrapU=t.wrapV=Texture.CLAMP_ADDRESSMODE;this.sheets.push(t);return t;};
   this.state.vergeColour=sheet(GROUND_FILES['tufts-colour'].url,'tufts-colour');this.state.vergeShape=sheet(GROUND_FILES['tufts-shape'].url,'tufts-shape');
  }
 }
 setLook(look:SceneryLook):void{if(look===this.look)return;this.look=look;for(const t of this.tiles.values())this.invalidate(t);this.at=this.bladesAt=null;}
 /** Grows all that is within reach at once, for the loading screen: the first picture has its grass. */
 prime(x:number,z:number):void{for(let i=0;i<160&&!(this.at&&(this.bladesAt||!BLADE_LEVELS[this.detail]!.reachM));i++)this.update(x,z);}
 /** Grows what came near and drops what fell behind; at most a few stretches a frame. `x`,`z`: the camera in the route's frame. */
 update(x:number,z:number):void{
  if(this.snowDepth>.15||this.banks.mesh.isEnabled())this.banks.update(this.tiles.values(),x,z,this.snowDepth,this.detail);
  const {reachM}=VERGE_LEVELS[this.detail]!;if(!reachM)return;
  if(this.lastEye){
   const dx=x-this.lastEye.x,dz=z-this.lastEye.z,moved=Math.hypot(dx,dz);
   if(moved>.05){const k=moved>45?0:Math.min(1,moved*.45)/moved;this.leadX=k*dx;this.leadZ=k*dz;}
  }
  this.followLand();this.updateBlades(x,z);
  if(this.at&&Math.hypot(x-this.at.x,z-this.at.z)<4)return;
  const near=(reachM+32)**2,far=(reachM+66)**2,missing:{t:Strips;i:number;d:number}[]=[];
  for(const t of this.tiles.values()){
   if(!withinReach(t.bounds,x,z,reachM+66)){if(t.chunks.size)clearStretches(t.chunks);continue;}
   const n=t.centres.length/2;
   for(let i=0;i<n;i++){
    const dx=t.centres[i*2]!-x,dz=t.centres[i*2+1]!-z,d=dx*dx+dz*dz,have=t.chunks.has(i);
    if((!have||this.isStale(t.chunks,i))&&stripDistance(dx,dz,this.leadX,this.leadZ)<near)missing.push({t,i,d});
    else if(d>far&&have){t.chunks.get(i)?.dispose();t.chunks.delete(i);}
   }
  }
  // The nearest first, so both sides of the road fill in together.
  const grown=missing.sort((a,b)=>a.d-b.d).splice(0,3);for(const {t,i} of grown)this.replace(t.chunks,i,this.grow(t,i));
  if(!missing.length)this.at={x,z};else this.at=null;
 }
 /** The way the camera goes, as long as it goes fast enough: up to 1. */
 private leadX=0;private leadZ=0;
 private lastEye:{x:number;z:number}|null=null;
 private updateBlades(x:number,z:number):void{
  const {reachM}=BLADE_LEVELS[this.detail]!;if(!reachM)return;if(this.bladesAt&&Math.hypot(x-this.bladesAt.x,z-this.bladesAt.z)<2)return;
  const missing:{t:Strips;i:number;s:number;c:number;d:number}[]=[];
  for(const t of this.tiles.values()){
   if(!withinReach(t.bounds,x,z,reachM+34)){if(t.blades.size)clearStretches(t.blades);continue;}
   const centres=t.bladeCentres,n=centres.length/(2*VERGE_STRIPS);
   for(let i=0;i<centres.length/2;i++){
    const dx=centres[i*2]!-x,dz=centres[i*2+1]!-z,d=dx*dx+dz*dz;
    if(Number.isNaN(d))continue;
    const stood=t.blades.get(i);
    if(stood===undefined||this.isStale(t.blades,i)&&d<(reachM+17)**2){
     if(stripDistance(dx,dz,this.leadX*.5,this.leadZ*.5)<(reachM+17)**2)missing.push({t,i,s:Math.floor(i/n),c:i%n,d});
    }else if(d>(reachM+34)**2){stood?.dispose();t.blades.delete(i);}
    else if(stood)this.thinBlades(stood,x,z,reachM);
   }
  }
  // A 12 m advance can expose three more strips. Limit catch-up after teleports.
  const moved=this.lastEye?Math.hypot(x-this.lastEye.x,z-this.lastEye.z):0;
  if(this.lastEye){this.lastEye.x=x;this.lastEye.z=z;}else this.lastEye={x,z};
  const budget=bladeBudget(moved);
  missing.sort((a,b)=>a.d-b.d);
  for(let i=0;i<Math.min(missing.length,budget);i++){
   const first=missing[i]!,made=this.growBlades(first.t,first.s,first.c*BLADE_ROWS);
   this.replace(first.t.blades,first.i,made);if(made)this.thinBlades(made,x,z,reachM);
  }
  if(missing.length<=budget)this.bladesAt={x,z};else this.bladesAt=null;
 }
 /** How many of a stretch's clumps are drawn from here. A mesh with no copies would be drawn once by itself: it is hidden instead. */
 private thinBlades(have:Mesh,x:number,z:number,reachM:number):void{
  const {clumps,box}=have.metadata as Standing,off=Math.hypot(Math.max(box[0]-x,0,x-box[1]),Math.max(box[2]-z,0,z-box[3])),count=Math.ceil(clumps*bladesAt(off/reachM));have.isVisible=count>0;if(count){have.thinInstanceCount=count;const part=have.subMeshes[0]!,plain=off>BLADE_PLAIN_M;part.indexStart=plain?0:CLUMP_BLADES*3;part.indexCount=CLUMP_BLADES*(plain?3:9);}
 }
 private readonly bladeOrder=new BladeOrder();
 private growBlades(t:Strips,strip:number,first:number):Mesh|null{
  const {points:p,rows}=t,level=BLADE_LEVELS[this.detail]!,colour=bladeColour(t.straw,this.look),clumps=this.bladeOrder;
  clumps.length=0;
  SEED[0]=hash(first,strip+7,Math.round(p[((strip*rows+first)*VERGE_COLUMNS)*3]||1));
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(let r=first;r<Math.min(rows-1,first+BLADE_ROWS);r++)for(let c=0;c<VERGE_COLUMNS-1;c++){
   const a=((strip*rows+r)*VERGE_COLUMNS+c)*3,b=a+3,d=a+VERGE_COLUMNS*3,e=d+3;if(Number.isNaN(p[a]!+p[b]!+p[d]!+p[e]!))continue;
   const area=Math.hypot(p[b]!-p[a]!,p[b+2]!-p[a+2]!)*Math.hypot(p[d]!-p[a]!,p[d+2]!-p[a+2]!),lane=strip===2?MEDIAN_POINT:c,next=strip===2?MEDIAN_POINT:c+1,most=Math.max(BLADE_SPREAD[lane]!,BLADE_SPREAD[next]!),want=area*level.perM2*most,n=Math.floor(want)+(rand()<want%1?1:0);
   // The land's colour at the four corners: between them it changes evenly, so no clump looks it up for itself.
   const land=n?[a,b,d,e].map(i=>this.land?.colourAt(p[i]!,p[i+1]!,p[i+2]!)??null):[],[la,lb,ld,le]=land,painted=!!(la&&lb&&ld&&le);
   for(let k=0;k<n;k++){
    const u=rand(),v=rand();if(rand()*most>across(BLADE_SPREAD,lane,next,u))continue;
    const x=inside(p,a,b,d,e,u,v),y=inside(p,a+1,b+1,d+1,e+1,u,v)-.02,z=inside(p,a+2,b+2,d+2,e+2,u,v),own=rand(),turn=rand()*6.2832,wide=(.85+.5*rand())*(1+.12*Math.min(4,lane)),patch=patchAt(x,z),thin=patch<.55+.4*(lane-2)/VERGE_COLUMNS*rand()*1.6;
    // Out on the slope it stands tall in patches. Between them it is short and thinner, and not gone: bare ground with tufts on it looked like a lawn with things put on it.
    if(thin&&rand()>SHORT_SHARE)continue;const tall=across(BLADE_TALL,lane,next,u)*(strip===2?.55:1)*patch*(.65+.7*rand())*(thin?SHORT:1);
    const shade=.5*(.74+.26*rand()+.14*patch);let red=colour[0],green=colour[1],blue=colour[2],straw=colour[3];
    if(painted){
     const like=likeLand(strip===2?0:(c+u)/(VERGE_COLUMNS-1)),wa=(1-u)*(1-v),wb=u*(1-v),wd=(1-u)*v,we=u*v;
     red+=(la[0]*wa+lb[0]*wb+ld[0]*wd+le[0]*we-red)*like;green+=(la[1]*wa+lb[1]*wb+ld[1]*wd+le[1]*we-green)*like;blue+=(la[2]*wa+lb[2]*wb+ld[2]*wd+le[2]*we-blue)*like;straw*=1-.7*like;
    }
    clumps.add(own,Math.cos(turn)*wide,Math.sin(turn)*wide,tall,x,y,z,turn,shade,.38+.24*patch,red,green,blue,straw);
    min[0]=Math.min(min[0]!,x-.7);min[1]=Math.min(min[1]!,y-.7);min[2]=Math.min(min[2]!,z-.7);max[0]=Math.max(max[0]!,x+1);max[1]=Math.max(max[1]!,y+1);max[2]=Math.max(max[2]!,z+1);
   }
  }
  const n=clumps.length;if(!n)return null;
  // In the order in which they go with distance: see `bladesAt`.
  const order=clumps.sorted(),a=clumps.values,tints=clumps.tints,origin=order[0];
  const mesh=new Mesh('verge-blades',this.scene),engine=this.scene.getEngine(),x0=a[origin+4],y0=a[origin+5],z0=a[origin+6],matrix=new Float32Array(n*16),spot=new Float32Array(n*4),tone=new Float32Array(n*4),look=new Float32Array(n*4);
  for(let i=0;i<n;i++){
   const k=order[i],own=a[k],cos=a[k+1],sin=a[k+2],tall=a[k+3],x=a[k+4],y=a[k+5],z=a[k+6],turn=a[k+7],shade=a[k+8],patch=a[k+9],m=i*16,o=i*4;
   matrix[m]=matrix[m+10]=cos;matrix[m+2]=-sin;matrix[m+8]=sin;matrix[m+5]=tall;matrix[m+12]=x-x0;matrix[m+13]=y-y0;matrix[m+14]=z-z0;matrix[m+15]=1;
   spot[o]=own;spot[o+1]=tall;spot[o+2]=turn;tone[o]=shade;tone[o+1]=patch;tone[o+2]=.4;tone[o+3]=Math.min(1,Math.max(0,(y+t.ground.seaOffsetM)/4000));const tint=k/10*4;look[o]=tints[tint];look[o+1]=tints[tint+1];look[o+2]=tints[tint+2];look[o+3]=tints[tint+3];
  }
  mesh.parent=this.parent;mesh.position.set(x0,y0,z0);mesh.material=this.bladeMaterial;mesh.doNotSyncBoundingInfo=true;mesh.isPickable=false;mesh.receiveShadows=true;
  mesh.setVerticesData(VertexBuffer.PositionKind,this.clump.position,false,3);mesh.setVerticesBuffer(new VertexBuffer(engine,this.clump.blade,'bladeAt',false,false,4));mesh.setIndices(this.clump.indices);
  mesh.thinInstanceSetBuffer('matrix',matrix,16,true);mesh.thinInstanceSetBuffer('treeSpot',spot,4,true);mesh.thinInstanceSetBuffer('treeLook',look,4,true);mesh.thinInstanceSetBuffer('treeTone',tone,4,true);
  const bounds=new BoundingInfo(new Vector3(min[0]!-x0,min[1]!-y0,min[2]!-z0),new Vector3(max[0]!-x0,max[1]!-y0,max[2]!-z0),mesh.computeWorldMatrix(true));
  // The full clump envelope already includes wind and every density tier.
  // Transform that box when the parent rebases, without walking every instance.
  mesh.setBoundingInfo(bounds);
  mesh.onAfterWorldMatrixUpdateObservable.add(node=>bounds.update(node.getWorldMatrix()));
  mesh.metadata={clumps:n,box:[min[0]!,max[0]!,min[2]!,max[2]!],...this.grownOn(x0,y0,z0)} satisfies Standing;this.bladesBuilt+=n;mesh.onDisposeObservable.addOnce(()=>{this.bladesBuilt-=n;});return mesh;
 }
 private grownOn(x:number,y:number,z:number):GrownOn{return {spot:[x,y,z],tint:this.land?.colourAt(x,y,z)??null};}
 private grow(t:Strips,index:number):Mesh|null{
  const chunks=t.centres.length/2/VERGE_STRIPS,strip=Math.floor(index/chunks),first=(index%chunks)*CHUNK_ROWS,{points:p,rows}=t,level=VERGE_LEVELS[this.detail]!,patch=hash(index,strip+11,Math.round(p[0]||1))/4294967296;
  const bloom=strip===2?0:vergeBloom(t.ground.lon,t.straw,this.look,patch);
  const mix=vergeMix(t.straw,this.look,bloom),total=mix.reduce((a,m)=>a+m[1],0),spring=this.look==='spring',fall=this.look==='autumn';
  const out:number[]=[],solid=this.detail>=PLANTS_FROM_DETAIL,own=bladeColour(t.straw,this.look),STRIDE=10;SEED[0]=hash(index,strip,Math.round(p[0]||1));
  for(let r=first;r<Math.min(rows-1,first+CHUNK_ROWS);r++)for(let c=0;c<VERGE_COLUMNS-1;c++){
   const a=((strip*rows+r)*VERGE_COLUMNS+c)*3,b=a+3,d=a+VERGE_COLUMNS*3,e=d+3;if(Number.isNaN(p[a]!+p[b]!+p[d]!+p[e]!))continue;
   const area=Math.hypot(p[b]!-p[a]!,p[b+2]!-p[a+2]!)*Math.hypot(p[d]!-p[a]!,p[d+2]!-p[a+2]!),lane=strip===2?MEDIAN_POINT:c,next=strip===2?MEDIAN_POINT:c+1,most=Math.max(SPREAD[lane]!,SPREAD[next]!),want=area*level.perM2*most,n=Math.floor(want)+(rand()<want%1?1:0);
   for(let k=0;k<n;k++){
    const u=rand(),v=rand();if(rand()*most>across(SPREAD,lane,next,u))continue;
    let pick=rand()*total,tile=0;for(const [i,w] of mix){if((pick-=w)<0){tile=i;break;}}
    const size=(.85+.55*rand())*(.8+.25*Math.min(4,lane)),x=inside(p,a,b,d,e,u,v),y=inside(p,a+1,b+1,d+1,e+1,u,v),z=inside(p,a+2,b+2,d+2,e+2,u,v),far=strip===2?0:(c+u)/(VERGE_COLUMNS-1);let tall=across(TALL,lane,next,u)*(strip===2?.55:1)*(tile===TILE.clover?.75:1)*(.7+.55*rand());
    if(patchAt(x,z)<.5+.3*far){if(tile>TILE.straw||rand()>SHORT_SHARE)continue;tall*=SHORT;}
    // A weed or a flower is a plant with leaves and stalks all round: three cards through one another, which stay as one walks past. Grass turns its card to the eye.
    const own=rand(),warm=rand(),turn=rand()*Math.PI;for(let card=0;card<(tile>TILE.straw&&solid?PLANT_CARDS:1);card++)out.push(x,y,z,size,tall*size*.95,tile,(own+card*.37)%1,warm,tile>TILE.straw&&solid?2+(turn+card*Math.PI/PLANT_CARDS)%Math.PI:.55,far);
   }
  }
  const n=out.length/STRIDE;if(!n)return null;
  const x0=out[0]!,y0=out[1]!,z0=out[2]!,spot=new Float32Array(n*4),sizeOf=new Float32Array(n*4),dress=new Float32Array(n*4),tone=new Float32Array(n*4),min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<n;i++){
   const k=i*STRIDE,x=out[k]!,y=out[k+1]!,z=out[k+2]!,w=out[k+3]!,h=out[k+4]!,tile=out[k+5]!,number=out[k+6]!,warm=out[k+7]!,turn=out[k+8]!,px=x-x0,py=y-y0-.03,pz=z-z0;
   const grass=tile<=TILE.straw,colour=grass?tuftColour(this.tintAt(own,x,y,z,out[k+9]!),tile===TILE.green?0:tile===TILE.mixed?.45:.8):null;
   const shade=.5*(tile===TILE.stalks?.85:.95)*(.8+.4*number),altitude=Math.min(1,Math.max(0,(y+t.ground.seaOffsetM)/4000));
   const o=i*4;
   spot[o]=px;spot[o+1]=py;spot[o+2]=pz;spot[o+3]=1;
   sizeOf[o]=w;sizeOf[o+1]=h;sizeOf[o+2]=(number<.5?-1:1)*(tile+1);sizeOf[o+3]=Math.min(.99,number);
   if(colour){dress[o]=colour[0];dress[o+1]=colour[1];dress[o+2]=colour[2];dress[o+3]=colour[3];}
   else{dress[o]=spring?.6:fall?.62:.52;dress[o+1]=spring?.78:fall?.56:.6;dress[o+2]=fall?.22:.2;dress[o+3]=spring?.35:fall?.4:.12;}
   tone[o]=shade;tone[o+1]=.35+.3*warm;tone[o+2]=turn;tone[o+3]=altitude;
   min[0]=Math.min(min[0],px-1);min[1]=Math.min(min[1],py-1);min[2]=Math.min(min[2],pz-1);
   max[0]=Math.max(max[0],px+1.4);max[1]=Math.max(max[1],py+1.4);max[2]=Math.max(max[2],pz+1.4);
  }
  const mesh=new Mesh('verge-grass',this.scene),engine=this.scene.getEngine();mesh.parent=this.parent;mesh.position.set(x0,y0,z0);mesh.material=this.material;mesh.isPickable=false;mesh.receiveShadows=true;
  // The four corners share a tuft's foot, size and colour. Draw a single quad with one record per card.
  mesh.setVerticesData(VertexBuffer.PositionKind,Float32Array.of(0,0,0,1,0,0,2,0,0,3,0,0),false,3);
  for(const [kind,data] of [['treeSpot',spot],['treeSize',sizeOf],['treeLook',dress],['treeTone',tone]] as const)mesh.setVerticesBuffer(new VertexBuffer(engine,data,kind,false,false,4,true));
  mesh.setIndices(Uint16Array.of(0,1,2,0,2,3));mesh.overridenInstanceCount=n;
  mesh.setBoundingInfo(new BoundingInfo(Vector3.FromArray(min),Vector3.FromArray(max),mesh.computeWorldMatrix(true)));mesh.metadata=this.grownOn(x0,y0,z0);this.built+=n;mesh.onDisposeObservable.addOnce(()=>{this.built-=n;});return mesh;
 }
 dispose():void{this.banks.mesh.dispose();for(const id of [...this.tiles.keys()])this.removeTile(id);for(const t of this.sheets)t.dispose();this.material.dispose();this.bladeMaterial.dispose();}
}

