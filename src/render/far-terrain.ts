import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {DynamicTexture} from '@babylonjs/core/Materials/Textures/dynamicTexture';
import {Texture} from '@babylonjs/core/Materials/Textures/texture';
import type {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import type {Scene} from '@babylonjs/core/scene';
import {FAR_TERRAIN_TILES} from './generated/far-terrain';
import type {WorldRoute} from '../world/route';

/** One coarse real elevation tile of the land beyond the streamed corridor. */
export interface FarGrid {west:number;south:number;dLon:number;dLat:number;columns:number;rows:number;heights:Int16Array}
export type FarTileInfo=(typeof FAR_TERRAIN_TILES.tiles)[number];
type Frame=WorldRoute['frame'];

/**
 * Detailed terrain reaches about 520 m either side of the centreline on the Hope drive and up
 * to 5 km in the mountain sections to Banff (their builder's far columns). The depth-only copy
 * of the far land (which lets a far ridge hide the road behind it) is dropped well below ground
 * within this distance of the road, so the coarse grid never hides anything the corridor draws.
 */
export const FAR_OCCLUDER_CLEAR_M=600;
const WIDE_CORRIDOR=/^hwy1-(kamloops-salmon-arm|salmon-arm-revelstoke|revelstoke-golden|golden-banff)/;
export function occluderClearM(routeId:string):number{return WIDE_CORRIDOR.test(routeId)?5300:FAR_OCCLUDER_CLEAR_M;}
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
   return {west:info.west,south:info.south,columns:info.columns,rows:info.rows,dLon:FAR_TERRAIN_TILES.dLon,dLat:FAR_TERRAIN_TILES.dLat,heights:new Int16Array(buf)};}catch{return null;}
 })();tileLoads.set(info.url,p);}
 return p;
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

/** Nearest route point (distance and road height) through a coarse spatial hash. */
function roadIndex(route:Pick<WorldRoute,'sample'|'length'>){
 const cell=1000,map=new Map<string,number[]>(),pts:number[]=[];
 for(let c=0;c<=route.length;c+=60){const s=route.sample(Math.min(c,route.length));const i=pts.length/3;pts.push(s.x,s.y,s.z);const k=`${Math.floor(s.x/cell)},${Math.floor(s.z/cell)}`;let a=map.get(k);if(!a)map.set(k,a=[]);a.push(i);}
 return (x:number,z:number)=>{let best=Infinity,y=0;const cx=Math.floor(x/cell),cz=Math.floor(z/cell);
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)for(const p of map.get(`${cx+i},${cz+j}`)??[]){const d=Math.hypot(pts[p*3]!-x,pts[p*3+2]!-z);if(d<best){best=d;y=pts[p*3+1]!;}}
  return {distance:best,roadY:y};};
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

export type FarSeason='spring'|'summer'|'autumn'|'winter';
const smooth=(e0:number,e1:number,x:number)=>{const t=Math.min(1,Math.max(0,(x-e0)/(e1-e0)));return t*t*(3-2*t);};
/**
 * Climate along Highway 1 by longitude: the wet coast (to Hope and the lower canyon), the dry
 * interior (Lytton, Cache Creek, Kamloops), the interior wet belt (Shuswap, Monashees,
 * Selkirks) and the Rockies (east of Golden).
 */
export function farClimate(lon:number){
 const dry=smooth(-121.75,-121.35,lon)*(1-smooth(-119.7,-119.2,lon)),rockies=smooth(-117.1,-116.8,lon),wet=Math.max(0,1-dry-rockies)*smooth(-120,-119.4,lon),coast=Math.max(0,1-dry-rockies-wet);
 return {coast,dry,wet,rockies};
}
/**
 * Ground colour (linear RGB) from height above sea level, slope (1 - normal.y), a stable
 * variation and longitude: sea and lakes, valley fields, rainforest on the coast, grass and
 * open pine in the dry interior, rock above the tree line and on cliffs (paler limestone in the
 * Rockies), and snow on high ground (lower in winter, higher inland). Tuned on photos of the
 * Sea-to-Sky, the Fraser Valley, the Thompson near Kamloops, Rogers Pass and Lake Louise.
 */
export function farGroundColour(heightM:number,slope:number,variation:number,season:FarSeason='summer',lon=-123):[number,number,number]{
 if(heightM<=1.5&&slope<0.02)return [0.018,0.04,0.052];
 const v=variation-0.5,k=farClimate(lon),lerp=(a:number[],b:number[],t:number)=>a.map((x,i)=>x+(b[i]!-x)*Math.min(1,Math.max(0,t))) as [number,number,number];
 const mix=(coast:number,dry:number,wet:number,rockies:number)=>coast*k.coast+dry*k.dry+wet*k.wet+rockies*k.rockies;
 const field:[number,number,number]=season==='winter'?[0.09,0.085,0.06]:season==='autumn'?[0.11,0.1,0.045]:lerp([0.07+v*0.03,0.1+v*0.03,0.035],[0.15+v*0.03,0.125+v*0.02,0.07],k.dry);
 const forest:[number,number,number]=v>0.36?[0.07,0.08,0.042]:[0.032+v*0.014,0.055+v*0.018,0.034+v*0.008];
 // The dry interior: bunchgrass and sage on the benches, open ponderosa and Douglas-fir above.
 const dryLand=lerp([0.15+v*0.03,0.125+v*0.02,0.07],[0.05,0.06,0.035],smooth(700,1300,heightM)+v*0.4);
 const rock:[number,number,number]=lerp([0.11+v*0.03,0.105+v*0.025,0.095+v*0.02],[0.24+v*0.03,0.23+v*0.03,0.22+v*0.03],k.rockies);
 const snow:[number,number,number]=[0.78,0.8,0.84];
 // Valley floors are farmland and towns; slopes are forest (grass and open pine in the dry belt).
 let c=lerp(field,forest,Math.max((heightM-mix(90,400,450,1300))/180,slope/0.06));
 c=lerp(c,dryLand,k.dry*(1-smooth(1400,1800,heightM)));
 const treeLine=mix(1450,2000,1950,2200)+v*300,snowLine=(season==='winter'?mix(450,700,600,900):season==='spring'?mix(1300,1700,1500,1800):mix(1950,2500,2300,2450)+(season==='autumn'?-50:0))+v*350;
 c=lerp(c,rock,Math.max((heightM-treeLine)/250,(slope-0.34)/0.18));
 const snowHold=1-Math.min(1,Math.max(0,(slope-0.5)/0.25));
 c=lerp(c,snow,(heightM-snowLine)/220*snowHold);
 return c;
}

interface BuiltTile {url:string;mesh:Mesh;occluder:Mesh}
/**
 * Far terrain: real elevations along the whole drive (Howe Sound, the North Shore, Garibaldi,
 * Cheam, Mount Baker, the Thompson hills, the Monashees, the Selkirks, the Rockies), drawn
 * beyond the streamed corridor. Tiles within FAR_REACH_KM of the camera are fetched and built
 * one per frame in the route frame; tiles left behind are dropped.
 */
export class FarTerrain {
 readonly root:Mesh;private tiles=new Map<string,BuiltTile>();readonly material:StandardMaterial;readonly occluderMaterial:StandardMaterial;private readonly detail:DynamicTexture;
 private builtFrame:Frame|null=null;private builtStep=0;private builtSeason:FarSeason|null=null;private disposed=false;private enabled=true;
 private wanted:FarTileInfo[]=[];private loaded=new Map<string,FarGrid|null>();private lastPick:{x:number;z:number}|null=null;
 private job:Generator<void,void,void>|null=null;private offset:number|null=null;private road:((x:number,z:number)=>{distance:number;roadY:number})|null=null;
 constructor(private readonly scene:Scene,parent:TransformNode,private readonly route:WorldRoute,readonly farLayerMask:number,readonly nearLayerMask:number,private readonly fetcher:typeof fetch=(input,init)=>fetch(input,init)){
  this.root=new Mesh('far-terrain',scene);this.root.parent=parent;this.root.isPickable=false;
  const m=new StandardMaterial('far-terrain-ground',scene);m.diffuseColor=Color3.White();m.specularColor=Color3.Black();m.ambientColor=new Color3(1,1,1);m.backFaceCulling=true;this.material=m;
  // Canopy mottling: stands of darker conifers, lighter deciduous and logged patches, ~1.5 km across.
  const detail=new DynamicTexture('far-terrain-canopy',{width:128,height:128},scene,true);paintCanopy(detail,128);detail.wrapU=detail.wrapV=Texture.WRAP_ADDRESSMODE;m.diffuseTexture=detail;this.detail=detail;
  // Within the near view the far land also writes depth (no colour), so a ridge hides the road behind it.
  const o=new StandardMaterial('far-terrain-occluder',scene);o.disableColorWrite=true;o.disableLighting=true;o.zOffset=2;this.occluderMaterial=o;
 }
 get ready(){return this.tiles.size>0&&this.wanted.every(t=>this.tiles.has(t.url)||this.loaded.get(t.url)===null);}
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
   this.clear();if(this.builtFrame!==this.route.frame){this.offset=null;this.road=null;this.lastPick=null;}
   this.builtFrame=this.route.frame;this.builtStep=step;this.builtSeason=season;
  }
  if(!this.lastPick||Math.hypot(focus.x-this.lastPick.x,focus.z-this.lastPick.z)>4000){
   this.lastPick={x:focus.x,z:focus.z};const g=this.route.frame.toGlobal({x:focus.x,y:0,z:focus.z});
   this.wanted=tilesNear(g.lat,g.lon);const keep=new Set<string>(tilesNear(g.lat,g.lon,FAR_REACH_KM+25).map(t=>t.url));
   for(const [url,t] of this.tiles)if(!keep.has(url)){t.mesh.dispose();t.occluder.dispose();this.tiles.delete(url);}
   for(const t of this.wanted)if(!this.loaded.has(t.url))void loadFarTile(t,this.fetcher).then(grid=>{this.loaded.set(t.url,grid);});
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
 private clear(){this.job=null;for(const t of this.tiles.values()){t.mesh.dispose();t.occluder.dispose();}this.tiles.clear();}
 private *buildTile(info:FarTileInfo,grid:FarGrid,step:number,season:FarSeason):Generator<void,void,void>{
  const frame=this.route.frame;
  if(this.offset===null)this.offset=heightOffset([...this.loaded.values()].filter((g):g is FarGrid=>!!g),this.route);
  this.road??=roadIndex(this.route);
  const offset=this.offset,road=this.road,clear=occluderClearM(this.route.id);
  const cols=Math.floor((grid.columns-1)/step)+1,rows=Math.floor((grid.rows-1)/step)+1;
  const pos=new Float32Array(cols*rows*3),hasl=new Float32Array(cols*rows),lons=new Float32Array(cols*rows),nearRoad=new Uint8Array(cols*rows);
  for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
   const gi=(r*step)*grid.columns+c*step,h=grid.heights[gi]!,lat=grid.south+r*step*grid.dLat,lon=grid.west+c*step*grid.dLon;
   const p=frame.toLocal({lat,lon,height:h+offset}),near=road(p.x,p.z),i=r*cols+c;
   // The coloured land stays at its real height: it is drawn behind everything near, so the
   // detailed corridor always covers it. Only the depth-only copy is lowered near the road.
   pos[i*3]=p.x;pos[i*3+1]=p.y-2;pos[i*3+2]=p.z;hasl[i]=h;lons[i]=lon;nearRoad[i]=near.distance<clear?1:0;
   if(c===cols-1&&r%12===11)yield;
  }
  const normal=(c:number,r:number)=>{
   const at=(cc:number,rr:number)=>{const i=Math.min(rows-1,Math.max(0,rr))*cols+Math.min(cols-1,Math.max(0,cc));return [pos[i*3]!,pos[i*3+1]!,pos[i*3+2]!];};
   const l=at(c-1,r),rr=at(c+1,r),d=at(c,r-1),u=at(c,r+1),ax=rr[0]!-l[0]!,ay=rr[1]!-l[1]!,az=rr[2]!-l[2]!,bx=u[0]!-d[0]!,by=u[1]!-d[1]!,bz=u[2]!-d[2]!;
   let nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx;const len=Math.hypot(nx,ny,nz)||1;nx/=len;ny/=len;nz/=len;if(ny<0){nx=-nx;ny=-ny;nz=-nz;}return [nx,ny,nz];
  };
  const positions:number[]=[],normals:number[]=[],colours:number[]=[],uvs:number[]=[],indices:number[]=[];
  for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
   const i=r*cols+c,n=normal(c,r);positions.push(pos[i*3]!,pos[i*3+1]!,pos[i*3+2]!);uvs.push(pos[i*3]!/1500,pos[i*3+2]!/1500);normals.push(n[0]!,n[1]!,n[2]!);
   const variation=noise(pos[i*3]!/900,pos[i*3+2]!/900)*0.65+noise(pos[i*3]!/170,pos[i*3+2]!/170)*0.35,col=farGroundColour(hasl[i]!,1-n[1]!,variation,season,lons[i]!);
   // Vertex colours are stored as display values (the standard material lights them as such).
   colours.push(Math.pow(col[0],1/2.2),Math.pow(col[1],1/2.2),Math.pow(col[2],1/2.2),1);
   if(c===cols-1&&r%16===15)yield;
  }
  yield;
  for(let r=0;r<rows-1;r++)for(let c=0;c<cols-1;c++){const a=r*cols+c,b=a+1,d=a+cols,e=d+1;indices.push(a,b,d,b,e,d);}
  if(this.builtFrame!==frame||this.disposed)return;
  const name=`far-terrain-${info.south}-${info.west}`,data=new VertexData();data.positions=positions;data.normals=normals;data.colors=colours;data.uvs=uvs;data.indices=indices;
  const mesh=new Mesh(name,this.scene);data.applyToMesh(mesh,false);mesh.parent=this.root;mesh.material=this.material;mesh.isPickable=false;mesh.layerMask=this.farLayerMask;mesh.hasVertexAlpha=false;mesh.receiveShadows=false;
  const sunk=positions.slice();for(let i=0;i<nearRoad.length;i++)if(nearRoad[i])sunk[i*3+1]=sunk[i*3+1]!-600;
  const occluder=new Mesh(`${name}-depth`,this.scene),od=new VertexData();od.positions=sunk;od.indices=indices;od.applyToMesh(occluder,false);
  occluder.parent=this.root;occluder.material=this.occluderMaterial;occluder.metadata={farOccluder:true};occluder.layerMask=this.nearLayerMask;occluder.isPickable=false;
  this.tiles.set(info.url,{url:info.url,mesh,occluder});
 }
 dispose(){this.disposed=true;this.clear();this.root.dispose();this.material.dispose();this.occluderMaterial.dispose();this.detail.dispose();}
}
