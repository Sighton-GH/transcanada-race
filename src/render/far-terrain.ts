import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {DynamicTexture} from '@babylonjs/core/Materials/Textures/dynamicTexture';
import {Texture} from '@babylonjs/core/Materials/Textures/texture';
import type {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import type {Scene} from '@babylonjs/core/scene';
import {FAR_TERRAIN_TILES} from './generated/far-terrain';
import {farOffset,type FarTileInfo} from './far-tiles';
import {eastClimate,eastGroundColour} from './far-climate';
import type {WorldRoute} from '../world/route';
import {sectionChainage} from '../world/route-sections';
import type {SceneryLook} from './scenery-look';

/** One coarse real elevation tile of the land beyond the streamed corridor. */
export interface FarGrid {west:number;south:number;dLon:number;dLat:number;columns:number;rows:number;heights:Int16Array;/** 1 where the sample lies on a lake, a river or the sea (tiles beyond Banff). */water?:Uint8Array}
export type {FarTileInfo};
type Frame=WorldRoute['frame'];

/**
 * Detailed terrain reaches about 520 m either side of the centreline on the Hope drive, up to
 * 5 km in the mountain sections to Scott Lake (their builder's far columns) and 820 m on the road
 * east of them. The depth-only copy
 * of the far land (which lets a far ridge hide the road behind it) is dropped well below ground
 * within this distance of the road, so the coarse grid never hides anything the corridor draws.
 */
export const FAR_OCCLUDER_CLEAR_M=600;
const WIDE_CORRIDOR=/^hwy1-(kamloops-salmon-arm|salmon-arm-revelstoke|revelstoke-golden|golden-banff|banff-kananaskis)/;
const FIRST_SECTIONS=/^hwy1-(hope-cache-creek|cache-creek-kamloops)/;
/** Far tiles are built long before the sections near them load, so this goes by the section's id, not its package (tests compare them). */
export function occluderClearM(routeId:string):number{return WIDE_CORRIDOR.test(routeId)?5300:!routeId.startsWith('hwy1-')||FIRST_SECTIONS.test(routeId)?FAR_OCCLUDER_CLEAR_M:900;}
/** The grid lines drawn at a step: every `step`-th sample and always the last one, which the next tile starts on. */
export function sampleLine(count:number,step:number):number[]{
 const at:number[]=[];for(let i=0;i<count-1;i+=step)at.push(i);at.push(count-1);return at;
}
/** Far tiles are drawn within this distance of the camera (the haze hides what lies beyond). */
export const FAR_REACH_KM=110;
/** Milliseconds of far-terrain building allowed per frame. */
export const FAR_BUILD_BUDGET_MS=3;
/** A larger slice until the nearest few tiles stand (the first frames, usually behind the loading screen). */
export const FAR_FIRST_BUILD_BUDGET_MS=24;

const tileLoads=new Map<string,Promise<FarGrid|null>>();
/** Load one packaged tile once (null when it cannot be fetched, for example in unit tests). */
export function loadFarTile(info:FarTileInfo,fetcher:typeof fetch=fetch):Promise<FarGrid|null>{
 let p=tileLoads.get(info.url);
 if(!p){p=(async()=>{
  try{const res=await fetcher(info.url);if(!res.ok)return null;const buf=await res.arrayBuffer();if(buf.byteLength!==info.bytes)return null;
   return decodeFarTile(info,new Int16Array(buf));}catch{return null;}
 })();tileLoads.set(info.url,p);}
 return p;
}
/** A tile's samples as heights and, beyond the road to Banff, a water mask (samples on water carry FAR_TERRAIN_TILES.waterFlag). */
export function decodeFarTile(info:FarTileInfo,samples:Int16Array):FarGrid{
 const grid:FarGrid={west:info.west,south:info.south,columns:info.columns,rows:info.rows,dLon:FAR_TERRAIN_TILES.dLon,dLat:FAR_TERRAIN_TILES.dLat,heights:samples},flag=FAR_TERRAIN_TILES.waterFlag;
 for(let i=0;i<samples.length;i++)if(samples[i]!>=flag/2){samples[i]!-=flag;(grid.water??=new Uint8Array(samples.length))[i]=1;}
 return grid;
}
/** Distance in km from a point to a tile's box. */
export function tileDistanceKm(info:{west:number;south:number},lat:number,lon:number):number{
 const n=info.south+FAR_TERRAIN_TILES.tileLat,e=info.west+FAR_TERRAIN_TILES.tileLon,clat=Math.min(n,Math.max(info.south,lat)),clon=Math.min(e,Math.max(info.west,lon));
 return Math.hypot((lat-clat)*111.2,(lon-clon)*111.2*Math.cos(lat*Math.PI/180));
}
/** Packaged tiles within `reachKm` of a place, nearest first. */
export function tilesNear(lat:number,lon:number,reachKm=FAR_REACH_KM):FarTileInfo[]{
 return FAR_TERRAIN_TILES.tiles.map(t=>({t,d:tileDistanceKm(t,lat,lon)})).filter(x=>x.d<=reachKm).sort((a,b)=>a.d-b.d).map(x=>x.t);
}

/** Height above sea level at a latitude and longitude (bilinear), or null outside the grid. */
export function farHeightAt(grid:FarGrid,lat:number,lon:number):number|null{
 const fx=(lon-grid.west)/grid.dLon,fy=(lat-grid.south)/grid.dLat;
 if(fx<0||fy<0||fx>grid.columns-1||fy>grid.rows-1)return null;
 const x=Math.min(grid.columns-2,Math.floor(fx)),y=Math.min(grid.rows-2,Math.floor(fy)),u=fx-x,v=fy-y,h=grid.heights,c=grid.columns;
 return h[y*c+x]!*(1-u)*(1-v)+h[y*c+x+1]!*u*(1-v)+h[(y+1)*c+x]!*(1-u)*v+h[(y+1)*c+x+1]!*u*v;
}
function heightIn(grids:readonly FarGrid[],lat:number,lon:number):number|null{for(const g of grids){const h=farHeightAt(g,lat,lon);if(h!==null)return h;}return null;}

/**
 * Offset from sea-level heights to the route's ellipsoidal heights (the geoid, about -17 m
 * around Vancouver), measured against the route itself so the far land lines up with it.
 */
export function heightOffset(grids:FarGrid|readonly FarGrid[],route:Pick<WorldRoute,'sample'|'length'|'frame'>):number{
 const list=Array.isArray(grids)?grids:[grids as FarGrid],diffs:number[]=[];
 for(let c=50;c<route.length;c+=Math.max(250,route.length/400)){
  const s=route.sample(c),g=route.frame.toGlobal({x:s.x,y:s.y,z:s.z}),h=heightIn(list,g.lat,g.lon);
  if(h!==null&&h>2)diffs.push(g.height-h);
 }
 if(!diffs.length)return -17;
 diffs.sort((a,b)=>a-b);return Math.max(-45,Math.min(15,diffs[Math.floor(diffs.length/2)]!));
}

/** The road the one offset west of Banff is measured on: Horseshoe Bay to Banff, sampled as when the road ended there
 * (to the last digit: the sampling step follows from it, and the far land there keeps its exact numbers). */
export const MEASURED_ROAD_M=943_931.9501598917;

/** Tiles from here on east (those the road to Banff does not use) are stored from a place of their own. */
const OWN_ANCHOR_LON=-115.5;
/** Points of the road this far apart tell which stretch of it passes a tile (a whole number of nearRoadIndex's steps). */
const OUTLINE_M=1920;
/** Grid points this close to the road shape the coarse ground directly over it (a cell is about 435 x 445 m). */
const ROAD_CELL_M=700;
/** The coarse ground is kept at least this far below the road where it passes over it. */
const BELOW_ROAD_M=14;
export interface NearRoad {
 /** Inside the width the detailed corridor draws: the depth-only copy must stay out of the way. */
 corridor:boolean;
 /** Highest the coarse ground may stand here (Infinity away from the road). */
 cap:number;
}
/**
 * How a place lies to the road, through a coarse spatial hash. The corridor's width is looked up
 * section by section: a joined race route has its own id, and its mountain sections draw far
 * wider land than its coastal ones.
 */
export function nearRoadIndex(route:Pick<WorldRoute,'id'|'sample'|'length'>,near:(chainage:number)=>boolean=()=>true):(x:number,z:number)=>NearRoad{
 const cell=5400,spacing=120,map=new Map<string,number[]>();
 for(let c=0;c<route.length+spacing;c+=spacing){
  if(!near(c)){c=(Math.floor(c/OUTLINE_M)+1)*OUTLINE_M-spacing;continue;}
  const at=Math.min(c,route.length),s=route.sample(at),clear=Math.max(ROAD_CELL_M,occluderClearM(sectionChainage(route.id,at).routeId)),k=`${Math.floor(s.x/cell)},${Math.floor(s.z/cell)}`;
  let a=map.get(k);if(!a)map.set(k,a=[]);a.push(s.x,s.z,clear*clear,s.y);
 }
 return (x,z)=>{const cx=Math.floor(x/cell),cz=Math.floor(z/cell);let corridor=false,cap=Infinity;
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){const a=map.get(`${cx+i},${cz+j}`);if(!a)continue;
   for(let p=0;p<a.length;p+=4){const dx=a[p]!-x,dz=a[p+1]!-z,d=dx*dx+dz*dz;if(d<a[p+2]!)corridor=true;if(d<ROAD_CELL_M*ROAD_CELL_M)cap=Math.min(cap,a[p+3]!-BELOW_ROAD_M);}}
  return {corridor,cap};};
}

/** The road's outline (x, z every OUTLINE_M), read once: the whole road is 5,844 km, a tile sees about 100 of them. */
export function roadOutline(route:Pick<WorldRoute,'sample'|'length'>):Float64Array{
 const n=Math.ceil(route.length/OUTLINE_M)+2,at=new Float64Array(n*2);
 for(let i=0;i<n;i++){const s=route.sample(Math.min(i*OUTLINE_M,route.length));at[i*2]=s.x;at[i*2+1]=s.z;}
 return at;
}
/** Whether the stretch of road holding a chainage comes within `reachM` of a place. */
export function roadStretchNear(outline:Float64Array,x:number,z:number,reachM:number):(chainage:number)=>boolean{
 const last=outline.length/2-1,within=(i:number)=>Math.hypot(outline[i*2]!-x,outline[i*2+1]!-z)<=reachM+OUTLINE_M;
 return chainage=>{const i=Math.min(last,Math.floor(chainage/OUTLINE_M));return within(i)||within(Math.min(last,i+1));};
}

/** Hash noise in 0..1 for colour variation, stable per place. */
function noise(x:number,z:number):number{
 const h=(a:number,b:number)=>{const s=Math.sin(a*127.1+b*311.7)*43758.5453;return s-Math.floor(s);};
 const ix=Math.floor(x),iz=Math.floor(z),fx=x-ix,fz=z-iz,u=fx*fx*(3-2*fx),v=fz*fz*(3-2*fz);
 return (h(ix,iz)*(1-u)+h(ix+1,iz)*u)*(1-v)+(h(ix,iz+1)*(1-u)+h(ix+1,iz+1)*u)*v;
}

function paintCanopy(texture:DynamicTexture,size:number){
 const ctx=texture.getContext() as unknown as CanvasRenderingContext2D,img=ctx.createImageData(size,size),data=img.data;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  // Tileable: sample the noise on a torus of period `size`.
  const a=x/size*Math.PI*2,b=y/size*Math.PI*2,n=noise(Math.cos(a)*3+9,Math.sin(a)*3+Math.cos(b)*3)*0.6+noise(Math.sin(b)*7+2,Math.cos(a)*7)*0.4,i=(y*size+x)*4,v=Math.round(Math.min(1,0.68+n*0.55)*255);
  data[i]=v;data[i+1]=v;data[i+2]=Math.round(v*0.97);data[i+3]=255;
 }
 ctx.putImageData(img,0,0);texture.update(false);
}

export type FarSeason=SceneryLook;
const smooth=(e0:number,e1:number,x:number)=>{const t=Math.min(1,Math.max(0,(x-e0)/(e1-e0)));return t*t*(3-2*t);};
/**
 * Climate along Highway 1 by longitude: the wet coast (to Hope and the lower canyon), the dry
 * interior (Lytton, Cache Creek, Kamloops), the interior wet belt (Shuswap, Monashees,
 * Selkirks) and the Rockies (east of Golden). The land east of the Rockies has its own shares and
 * colours (far-climate.ts), which take over between 115 and 114.3 W.
 */
export function farClimate(lon:number){
 const dry=smooth(-121.75,-121.35,lon)*(1-smooth(-119.7,-119.2,lon)),rockies=smooth(-117.1,-116.8,lon),wet=Math.max(0,1-dry-rockies)*smooth(-120,-119.4,lon),coast=Math.max(0,1-dry-rockies-wet);
 return {coast,dry,wet,rockies};
}
/**
 * Ground colour (linear RGB) from height above sea level, slope (1 - normal.y), a stable
 * variation and longitude: sea and lakes, valley fields, rainforest on the coast, grass and
 * open pine in the dry interior, rock above the tree line and on cliffs (paler limestone in the
 * Rockies), and snow on high ground (lower in winter, higher inland; down to the sea at Christmas). Tuned on photos of the
 * Sea-to-Sky, the Fraser Valley, the Thompson near Kamloops, Rogers Pass and Lake Louise.
 */
export function farGroundColour(heightM:number,slope:number,variation:number,season:FarSeason='summer',lon=-123,water=false):[number,number,number]{
 if(water||heightM<=1.5&&slope<0.02)return [0.018,0.04,0.052];
 const {east}=eastClimate(lon);if(east>0){const land=eastGroundColour(heightM,slope,variation,season,lon);if(east>=1)return land;const west=westGroundColour(heightM,slope,variation,season,lon);return [0,1,2].map(i=>west[i]!+(land[i]!-west[i]!)*east) as [number,number,number];}
 return westGroundColour(heightM,slope,variation,season,lon);
}
function westGroundColour(heightM:number,slope:number,variation:number,season:FarSeason,lon:number):[number,number,number]{
 const v=variation-0.5,k=farClimate(lon),lerp=(a:number[],b:number[],t:number)=>a.map((x,i)=>x+(b[i]!-x)*Math.min(1,Math.max(0,t))) as [number,number,number];
 const mix=(coast:number,dry:number,wet:number,rockies:number)=>coast*k.coast+dry*k.dry+wet*k.wet+rockies*k.rockies;
 const field:[number,number,number]=season==='winter'||season==='christmas'?[0.09,0.085,0.06]:season==='autumn'?[0.11,0.1,0.045]:lerp([0.07+v*0.03,0.1+v*0.03,0.035],[0.15+v*0.03,0.125+v*0.02,0.07],k.dry);
 const forest:[number,number,number]=v>0.36?[0.07,0.08,0.042]:[0.032+v*0.014,0.055+v*0.018,0.034+v*0.008];
 // The dry interior: bunchgrass and sage on the benches, open ponderosa and Douglas-fir above.
 const dryLand=lerp([0.15+v*0.03,0.125+v*0.02,0.07],[0.05,0.06,0.035],smooth(700,1300,heightM)+v*0.4);
 const rock:[number,number,number]=lerp([0.11+v*0.03,0.105+v*0.025,0.095+v*0.02],[0.24+v*0.03,0.23+v*0.03,0.22+v*0.03],k.rockies);
 const snow:[number,number,number]=[0.78,0.8,0.84];
 // Valley floors are farmland and towns; slopes are forest (grass and open pine in the dry belt).
 let c=lerp(field,forest,Math.max((heightM-mix(90,400,450,1300))/180,slope/0.06));
 c=lerp(c,dryLand,k.dry*(1-smooth(1400,1800,heightM)));
 const treeLine=mix(1450,2000,1950,2200)+v*300,snowLine=(season==='winter'||season==='christmas'?mix(450,700,600,900):season==='spring'?mix(1300,1700,1500,1800):mix(1950,2500,2300,2450)+(season==='autumn'?-50:0))+v*350;
 c=lerp(c,rock,Math.max((heightM-treeLine)/250,(slope-0.34)/0.18));
 const snowHold=1-Math.min(1,Math.max(0,(slope-0.5)/0.25));
 // Christmas: open land is white from the shore up, and forest shows dark between the snow on its crowns.
 if(season==='christmas'){const forested=(1-smooth(treeLine-150,treeLine+100,heightM))*Math.min(1,Math.max((heightM-mix(90,400,450,1300))/180,slope/0.06,0))*(1-k.dry*0.6);c=lerp(c,snow,(0.94-(0.42+v*0.3)*forested)*snowHold);}
 c=lerp(c,snow,(heightM-snowLine)/220*snowHold);
 return c;
}

interface BuiltTile {url:string;mesh:Mesh;occluder:Mesh}
/**
 * Far terrain: real elevations along the whole drive (Howe Sound, the North Shore, Garibaldi,
 * Cheam, Mount Baker, the Thompson hills, the Monashees, the Selkirks, the Rockies, and the land
 * and great lakes from there to Prince Edward Island), drawn beyond the streamed corridor. Tiles
 * within FAR_REACH_KM of the camera are fetched and built one per frame in the route frame; tiles
 * left behind are dropped, and so are their heights.
 */
export class FarTerrain {
 readonly root:Mesh;private tiles=new Map<string,BuiltTile>();readonly material:StandardMaterial;readonly occluderMaterial:StandardMaterial;private readonly detail:DynamicTexture;
 private builtFrame:Frame|null=null;private builtStep=0;private builtSeason:FarSeason|null=null;private disposed=false;private enabled=true;
 private wanted:FarTileInfo[]=[];private loaded=new Map<string,FarGrid|null>();private lastPick:{x:number;z:number}|null=null;
 private job:Generator<void,void,void>|null=null;private offset:number|null=null;private outline:Float64Array|null=null;
 constructor(private readonly scene:Scene,parent:TransformNode,private readonly route:WorldRoute,readonly farLayerMask:number,readonly nearLayerMask:number,private readonly fetcher:typeof fetch=(input,init)=>fetch(input,init)){
  this.root=new Mesh('far-terrain',scene);this.root.parent=parent;this.root.isPickable=false;
  const m=new StandardMaterial('far-terrain-ground',scene);m.diffuseColor=Color3.White();m.specularColor=Color3.Black();m.ambientColor=new Color3(1,1,1);m.backFaceCulling=true;this.material=m;
  // Canopy mottling: stands of darker conifers, lighter deciduous and logged patches, ~1.5 km across.
  const detail=new DynamicTexture('far-terrain-canopy',{width:128,height:128},scene,true);paintCanopy(detail,128);detail.wrapU=detail.wrapV=Texture.WRAP_ADDRESSMODE;m.diffuseTexture=detail;this.detail=detail;
  // Within the near view the far land also writes depth (no colour), so a ridge hides the road behind it.
  const o=new StandardMaterial('far-terrain-occluder',scene);o.disableColorWrite=true;o.disableLighting=true;o.zOffset=2;this.occluderMaterial=o;
 }
 get ready(){return this.tiles.size>0&&this.wanted.every(t=>this.tiles.has(t.url)||this.loaded.get(t.url)===null);}
 /** The coloured tiles standing now; `revision` changes whenever the set does. */
 get meshes():Mesh[]{return [...this.tiles.values()].map(t=>t.mesh);}
 revision=0;
 get tileCount(){return this.tiles.size;}
 get vertexCount(){let n=0;for(const t of this.tiles.values())n+=t.mesh.getTotalVertices();return n;}
 /**
  * Keep the tiles around `focus` (route-frame metres) built. step 0 hides the far land. Call
  * every frame: at most one tile is built per call, and tiles load in the background.
  */
 update(step:number,season:FarSeason,focus:{x:number;z:number}={x:0,z:0}){
  if(this.disposed)return;
  if(step<=0){if(this.enabled)this.setEnabled(false);return;}
  if(!this.enabled)this.setEnabled(true);
  if(this.builtFrame!==this.route.frame||this.builtStep!==step||this.builtSeason!==season){
   this.clear();if(this.builtFrame!==this.route.frame){this.offset=null;this.outline=null;this.lastPick=null;}
   this.builtFrame=this.route.frame;this.builtStep=step;this.builtSeason=season;
  }
  if(!this.lastPick||Math.hypot(focus.x-this.lastPick.x,focus.z-this.lastPick.z)>4000){
   this.lastPick={x:focus.x,z:focus.z};const g=this.route.frame.toGlobal({x:focus.x,y:0,z:focus.z});
   this.wanted=tilesNear(g.lat,g.lon);const keep=new Set<string>(tilesNear(g.lat,g.lon,FAR_REACH_KM+25).map(t=>t.url));
   for(const [url,t] of this.tiles)if(!keep.has(url)){t.mesh.dispose();t.occluder.dispose();this.tiles.delete(url);this.revision++;}
   for(const url of this.loaded.keys())if(!keep.has(url)){this.loaded.delete(url);tileLoads.delete(url);}
   for(const t of this.wanted)if(!this.loaded.has(t.url))void loadFarTile(t,this.fetcher).then(grid=>{if(!this.disposed)this.loaded.set(t.url,grid);});
  }
  // Build within a small time slice per frame, so crossing into new country never stalls a frame.
  const start=performance.now();
  const budget=this.tiles.size<4?FAR_FIRST_BUILD_BUDGET_MS:FAR_BUILD_BUDGET_MS;
  while(performance.now()-start<budget){
   if(!this.job){const next=this.wanted.find(t=>!this.tiles.has(t.url)&&this.loaded.get(t.url));if(!next)break;this.job=this.buildTile(next,this.loaded.get(next.url)!,step,season);}
   if(this.job.next().done)this.job=null;
  }
 }
 private setEnabled(on:boolean){this.enabled=on;for(const t of this.tiles.values()){t.mesh.setEnabled(on);t.occluder.setEnabled(on);}}
 private clear(){this.job=null;for(const t of this.tiles.values()){t.mesh.dispose();t.occluder.dispose();}this.tiles.clear();this.revision++;}
 private *buildTile(info:FarTileInfo,grid:FarGrid,step:number,season:FarSeason):Generator<void,void,void>{
  const frame=this.route.frame;
  const measured=()=>this.offset??=heightOffset([...this.loaded.values()].filter((g):g is FarGrid=>!!g),{frame,length:Math.min(this.route.length,MEASURED_ROAD_M),sample:c=>this.route.sample(c)});
  // Only the road that passes this tile is read, and beyond Banff the tile's points are stored from a
  // place of its own: in the shared frame's metres they would be too large for the graphics card's numbers.
  const spanLat=(grid.rows-1)*grid.dLat,spanLon=(grid.columns-1)*grid.dLon,centre=frame.toLocal({lat:grid.south+spanLat/2,lon:grid.west+spanLon/2,height:0}),corner=frame.toLocal({lat:grid.south,lon:grid.west,height:0});
  const road=nearRoadIndex(this.route,roadStretchNear(this.outline??=roadOutline(this.route),centre.x,centre.z,Math.hypot(corner.x-centre.x,corner.z-centre.z)*1.05+5400));
  const own=grid.west>=OWN_ANCHOR_LON-1e-6,snap=(v:number)=>own?Math.round(v/256)*256:0,anchor={x:snap(centre.x),y:snap(centre.y),z:snap(centre.z)};
  const columns=grid.columns,rows=grid.rows,count=columns*rows,columnAt=sampleLine(columns,step),rowAt=sampleLine(rows,step);
  // The tiles west of Banff round their points before normals and colours are worked out, as they always did.
  const pos=own?new Float64Array(count*3):new Float32Array(count*3),lons=new Float32Array(columns),corridor=new Uint8Array(count),caps=new Float32Array(count).fill(Infinity);
  for(let r=0;r<rows;r++){
   const lat=grid.south+r*grid.dLat;
   for(let c=0;c<columns;c++){
    const i=r*columns+c,lon=grid.west+c*grid.dLon,p=frame.toLocal({lat,lon,height:grid.heights[i]!+farOffset(info.geoid,measured,c/(columns-1),r/(rows-1))}),near=road(p.x,p.z);
    pos[i*3]=p.x;pos[i*3+1]=p.y-2;pos[i*3+2]=p.z;lons[c]=lon;corridor[i]=near.corridor?1:0;caps[i]=near.cap;
   }
   if(r%4===3)yield;
  }
  const normal=(c:number,r:number)=>{
   const at=(cc:number,rr:number)=>(Math.min(rows-1,Math.max(0,rr))*columns+Math.min(columns-1,Math.max(0,cc)))*3;
   const l=at(c-step,r),e=at(c+step,r),d=at(c,r-step),u=at(c,r+step),ax=pos[e]!-pos[l]!,ay=pos[e+1]!-pos[l+1]!,az=pos[e+2]!-pos[l+2]!,bx=pos[u]!-pos[d]!,by=pos[u+1]!-pos[d+1]!,bz=pos[u+2]!-pos[d+2]!;
   let nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx;const len=Math.hypot(nx,ny,nz)||1;nx/=len;ny/=len;nz/=len;if(ny<0){nx=-nx;ny=-ny;nz=-nz;}return [nx,ny,nz];
  };
  // Around the road the grid is drawn at its full resolution and held below the pavement: a coarse
  // cell that spans a valley would otherwise pass over the road, and a car under it looks out
  // through the far land's open underside. Elsewhere every `step`-th sample is drawn. A sample on
  // the line between two drawn ones lies on that line, so full and coarse blocks meet without gaps.
  const onLine=(at:readonly number[],n:number)=>{const mark=new Int32Array(n);let k=0;for(let i=0;i<n;i++){if(k+1<at.length&&at[k+1]===i)k++;mark[i]=k;}return mark;};
  const columnLine=onLine(columnAt,columns),rowLine=onLine(rowAt,rows);
  const heightOf=(c:number,r:number)=>{
   const i=r*columns+c,c0=columnAt[columnLine[c]!]!,r0=rowAt[rowLine[r]!]!;let y=pos[i*3+1]!;
   if(r===r0&&c!==c0){const c1=columnAt[columnLine[c]!+1]!,t=(c-c0)/(c1-c0);y=pos[(r*columns+c0)*3+1]!*(1-t)+pos[(r*columns+c1)*3+1]!*t;}
   else if(c===c0&&r!==r0){const r1=rowAt[rowLine[r]!+1]!,t=(r-r0)/(r1-r0);y=pos[(r0*columns+c)*3+1]!*(1-t)+pos[(r1*columns+c)*3+1]!*t;}
   return Math.min(y,caps[i]!);
  };
  const positions:number[]=[],sunk:number[]=[],normals:number[]=[],colours:number[]=[],uvs:number[]=[],indices:number[]=[],ids=new Int32Array(count).fill(-1);
  const vertex=(c:number,r:number)=>{
   const i=r*columns+c;if(ids[i]!>=0)return ids[i]!;
   const x=pos[i*3]!,z=pos[i*3+2]!,y=heightOf(c,r),n=normal(c,r),id=positions.length/3;ids[i]=id;
   positions.push(x-anchor.x,y-anchor.y,z-anchor.z);sunk.push(x-anchor.x,(corridor[i]?y-600:y)-anchor.y,z-anchor.z);normals.push(n[0]!,n[1]!,n[2]!);uvs.push(x/1500-Math.round(anchor.x/1500),z/1500-Math.round(anchor.z/1500));
   const variation=noise(x/900,z/900)*0.65+noise(x/170,z/170)*0.35,col=farGroundColour(grid.heights[i]!,1-n[1]!,variation,season,lons[c]!,grid.water?.[i]===1);
   // Vertex colours are stored as display values (the standard material lights them as such).
   colours.push(Math.pow(col[0],1/2.2),Math.pow(col[1],1/2.2),Math.pow(col[2],1/2.2),1);return id;
  };
  const quad=(c0:number,r0:number,c1:number,r1:number)=>{const a=vertex(c0,r0),b=vertex(c1,r0),d=vertex(c0,r1),e=vertex(c1,r1);indices.push(a,b,d,b,e,d);};
  for(let j=0;j<rowAt.length-1;j++){
   for(let k=0;k<columnAt.length-1;k++){
    const c0=columnAt[k]!,c1=columnAt[k+1]!,r0=rowAt[j]!,r1=rowAt[j+1]!;let byRoad=false;
    for(let r=r0;r<=r1&&!byRoad;r++)for(let c=c0;c<=c1;c++)if(caps[r*columns+c]!<Infinity){byRoad=true;break;}
    if(byRoad)for(let r=r0;r<r1;r++)for(let c=c0;c<c1;c++)quad(c,r,c+1,r+1);else quad(c0,r0,c1,r1);
   }
   if(j%4===3)yield;
  }
  if(this.builtFrame!==frame||this.disposed)return;
  const name=`far-terrain-${info.south}-${info.west}`,data=new VertexData();data.positions=positions;data.normals=normals;data.colors=colours;data.uvs=uvs;data.indices=indices;
  const mesh=new Mesh(name,this.scene);data.applyToMesh(mesh,false);mesh.parent=this.root;mesh.material=this.material;mesh.isPickable=false;mesh.layerMask=this.farLayerMask;mesh.hasVertexAlpha=false;mesh.receiveShadows=false;mesh.position.set(anchor.x,anchor.y,anchor.z);
  const occluder=new Mesh(`${name}-depth`,this.scene),od=new VertexData();od.positions=sunk;od.indices=indices;od.applyToMesh(occluder,false);
  occluder.parent=this.root;occluder.material=this.occluderMaterial;occluder.metadata={farOccluder:true};occluder.layerMask=this.nearLayerMask;occluder.isPickable=false;occluder.position.copyFrom(mesh.position);
  this.tiles.set(info.url,{url:info.url,mesh,occluder});this.revision++;
 }
 dispose(){this.disposed=true;this.clear();this.root.dispose();this.material.dispose();this.occluderMaterial.dispose();this.detail.dispose();}
}
