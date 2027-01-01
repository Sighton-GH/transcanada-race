import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import type {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture';
import type {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import type {Scene} from '@babylonjs/core/scene';
import {FAR_TERRAIN_TILES} from './generated/far-terrain';
import {sha256,type WorldRoute} from '../world/route';
import {readBoundedBytes} from '../world/bounded-bytes';
import {stallLimited} from '../world/steady-fetch';
import {sectionChainage} from '../world/route-sections';
import {farClimate} from '../world/land-cover';
import {canUnpackMountains,mountainColumn,mountainRow,mountainTileAt,MountainTiles} from '../world/mountain-tiles';
import {localVerticalAt} from '../world/race-vertical';
import {HILL_WIDE_FROM_M} from '../world/ground-cover';
import type {SceneryLook} from './scenery-look';
import {createLandMaterial,createLandNoise,LAND_COVER,LAND_FAR,LAND_PLACE,LandState} from './land-shader';
import {FAR_TREES,HillForest} from './hill-forest';
import {Mountains} from './mountains';

/** One coarse real elevation tile of the land beyond the streamed corridor. */
export interface FarGrid {west:number;south:number;dLon:number;dLat:number;columns:number;rows:number;heights:Int16Array}
/** A tile manifest record, rather than the union of literal values in one generated edition. */
export interface FarTileInfo {readonly west:number;readonly south:number;readonly columns:number;readonly rows:number;readonly url:string;readonly sha256:string;readonly bytes:number;readonly maxHeightM:number}
type Frame=WorldRoute['frame'];

/**
 * Detailed terrain reaches about 520 m either side of the centreline on the Hope drive and up
 * to 5 km in the mountain sections to Banff (their builder's far columns). The depth-only copy
 * of the far land (which lets a far ridge hide the road behind it) is dropped well below ground
 * within this distance of the road, so the coarse grid never hides anything the corridor draws.
 */
export const FAR_OCCLUDER_CLEAR_M=600;
/** The same for the mountains, which take over from the streamed ground HILL_WIDE_FROM_M from the road (ground-cover.ts). */
const MOUNTAIN_CLEAR_M=HILL_WIDE_FROM_M+150;
const WIDE_CORRIDOR=/^hwy1-(kamloops-salmon-arm|salmon-arm-revelstoke|revelstoke-golden|golden-banff)/;
export function occluderClearM(routeId:string):number{return WIDE_CORRIDOR.test(routeId)?5300:FAR_OCCLUDER_CLEAR_M;}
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

/** A far tile that failed is asked for again after this, then after twice as long each time up to the most. */
export const FAR_RETRY_MS=15_000;const FAR_RETRY_MOST_MS=120_000;
const tileLoads=new Map<string,Promise<FarGrid|null>>();
/** Load one packaged tile once (null when it cannot be fetched, for example in unit tests). */
export function loadFarTile(info:FarTileInfo,fetcher:typeof fetch=fetch):Promise<FarGrid|null>{
 let p=tileLoads.get(info.url);
 if(!p){p=(async()=>{
  // A failed one is not remembered: a dropped connection repairs itself while the car drives on.
  const failed=()=>{tileLoads.delete(info.url);return null;};
  try{const res=await stallLimited(fetcher)(info.url);if(!res.ok||!res.body)return failed();
   const bytes=await readBoundedBytes(res.body,info.bytes);if(await sha256(bytes.buffer)!==info.sha256)return failed();
   return {west:info.west,south:info.south,columns:info.columns,rows:info.rows,dLon:FAR_TERRAIN_TILES.dLon,dLat:FAR_TERRAIN_TILES.dLat,heights:new Int16Array(bytes.buffer)};}catch{return failed();}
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
export function nearRoadIndex(route:Pick<WorldRoute,'id'|'sample'|'length'>):(x:number,z:number)=>NearRoad{
 const cell=5400,spacing=120,map=new Map<string,number[]>();
 for(let c=0;c<route.length+spacing;c+=spacing){
  const at=Math.min(c,route.length),s=route.sample(at),clear=Math.max(ROAD_CELL_M,occluderClearM(sectionChainage(route.id,at).routeId)),k=`${Math.floor(s.x/cell)},${Math.floor(s.z/cell)}`;
  let a=map.get(k);if(!a)map.set(k,a=[]);a.push(s.x,s.z,clear*clear,s.y);
 }
 return (x,z)=>{const cx=Math.floor(x/cell),cz=Math.floor(z/cell);let corridor=false,cap=Infinity;
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){const a=map.get(`${cx+i},${cz+j}`);if(!a)continue;
   for(let p=0;p<a.length;p+=4){const dx=a[p]!-x,dz=a[p+1]!-z,d=dx*dx+dz*dz;if(d<a[p+2]!)corridor=true;if(d<ROAD_CELL_M*ROAD_CELL_M)cap=Math.min(cap,a[p+3]!-BELOW_ROAD_M);}}
  return {corridor,cap};};
}

export type FarSeason=SceneryLook;
export {farClimate};

interface BuiltTile {url:string;mesh:Mesh;occluder:Mesh}
/**
 * Far terrain: real elevations along the whole drive (Howe Sound, the North Shore, Garibaldi,
 * Cheam, Mount Baker, the Thompson hills, the Monashees, the Selkirks, the Rockies), drawn
 * beyond the streamed corridor. Tiles within FAR_REACH_KM of the camera are fetched and built
 * one per frame in the route frame; tiles left behind are dropped.
 */
export class FarTerrain {
 readonly root:Mesh;/** Null for a tile the mountains cover whole. */private tiles=new Map<string,BuiltTile|null>();readonly material:StandardMaterial;readonly occluderMaterial:StandardMaterial;private readonly detail:RawTexture;readonly state=new LandState();readonly mountains:Mountains|null;/** Rows of trees on the nearest mountains; the graphics level sets how many. */readonly forest:HillForest;
 private builtFrame:Frame|null=null;private builtStep=0;private disposed=false;private enabled=true;
 private wanted:FarTileInfo[]=[];private loaded=new Map<string,FarGrid|null>();/** When a tile that could not be had is asked for again, and after how long the next time. */private readonly retry=new Map<string,{atMs:number;afterMs:number}>();private lastPick:{x:number;z:number}|null=null;
 private job:Generator<void,void,void>|null=null;private offset:number|null=null;private road:((x:number,z:number)=>NearRoad)|null=null;
 constructor(private readonly scene:Scene,parent:TransformNode,private readonly route:WorldRoute,readonly farLayerMask:number,readonly nearLayerMask:number,private readonly fetcher:typeof fetch=(input,init)=>fetch(input,init)){
  this.root=new Mesh('far-terrain',scene);this.root.parent=parent;this.root.isPickable=false;
  this.detail=createLandNoise(scene);this.material=createLandMaterial(scene,'far-terrain-ground',this.state,this.detail);
  // Within the near view the far land also writes depth (no colour), so a ridge hides the road behind it.
  const o=new StandardMaterial('far-terrain-occluder',scene);o.disableColorWrite=true;o.disableLighting=true;o.zOffset=2;this.occluderMaterial=o;
  this.forest=new HillForest(scene,this.state,{...FAR_TREES,layerMask:farLayerMask});
  this.mountains=canUnpackMountains()?new Mountains(scene,this.root,route,new MountainTiles(fetcher),this.material,o,farLayerMask,nearLayerMask,MOUNTAIN_CLEAR_M,FAR_REACH_KM*1000,this.forest):null;
 }
 get ready(){return (this.mountains?.ready??true)&&this.tiles.size>0&&this.wanted.every(t=>this.tiles.has(t.url)||this.loaded.get(t.url)===null);}
 /** The coloured tiles standing now; `revision` changes whenever the set does. */
 get meshes():Mesh[]{return [...this.tiles.values()].flatMap(t=>t?[t.mesh]:[]).concat(this.mountains?.meshes??[],this.forest.meshes);}
 private ownRevision=0;
 get revision(){return this.ownRevision+(this.mountains?.revision??0)+this.forest.revision;}
 get tileCount(){return this.tiles.size;}
 /** Height above the sea of the land there, or null where no tile is loaded. */
 heightAt(lat:number,lon:number):number|null{for(const g of this.loaded.values()){const h=g&&farHeightAt(g,lat,lon);if(h!==null)return h;}return null;}
 get vertexCount(){let n=0;for(const t of this.tiles.values())n+=t?.mesh.getTotalVertices()??0;return n;}
 /**
  * Keep the tiles around `focus` (route-frame metres) built. step 0 hides the far land. Call
  * every frame: at most one tile is built per call, and tiles load in the background.
  */
 update(step:number,season:FarSeason,focus:{x:number;z:number}={x:0,z:0},fallen=0){
  if(this.disposed)return;
  if(step<=0){if(this.enabled)this.setEnabled(false);return;}
  if(!this.enabled)this.setEnabled(true);
  this.state.look=season;this.state.fallen=fallen;this.state.setRoot(this.root.parent?(this.root.parent as TransformNode).position:this.root.position);
  const at=this.route.sample(0);this.state.up=localVerticalAt(this.route.frame,{x:focus.x,y:at.y,z:focus.z}).up;
  if(this.builtFrame!==this.route.frame||this.builtStep!==step){
   this.clear();if(this.builtFrame!==this.route.frame){this.offset=null;this.road=null;this.lastPick=null;}
   this.builtFrame=this.route.frame;this.builtStep=step;
  }
  if(!this.lastPick||Math.hypot(focus.x-this.lastPick.x,focus.z-this.lastPick.z)>4000){
   this.lastPick={x:focus.x,z:focus.z};const g=this.route.frame.toGlobal({x:focus.x,y:0,z:focus.z});
   this.wanted=tilesNear(g.lat,g.lon);const keep=new Set<string>(tilesNear(g.lat,g.lon,FAR_REACH_KM+25).map(t=>t.url));
   for(const [url,t] of this.tiles)if(!keep.has(url)){t?.mesh.dispose();t?.occluder.dispose();this.tiles.delete(url);this.ownRevision++;}
   for(const t of this.wanted)if(!this.loaded.has(t.url))this.load(t);
  }
  if(this.retry.size){const now=performance.now();for(const t of this.wanted){const again=this.retry.get(t.url);if(again&&now>=again.atMs){again.atMs=Infinity;this.load(t);}}}
  // Build within a small time slice per frame, so crossing into new country never stalls a frame.
  const start=performance.now();
  const budget=this.tiles.size<4||!this.mountains?.meshes.length?FAR_FIRST_BUILD_BUDGET_MS:FAR_BUILD_BUDGET_MS;
  this.mountains?.update(step,focus,budget);this.forest.update();
  while(performance.now()-start<budget){
   if(!this.job){const next=this.wanted.find(t=>!this.tiles.has(t.url)&&this.loaded.get(t.url));if(!next)break;this.job=this.buildTile(next,this.loaded.get(next.url)!,this.mountains?Math.max(2,step):step);}
   if(this.job.next().done)this.job=null;
  }
 }
 private load(t:FarTileInfo):void{void loadFarTile(t,this.fetcher).then(grid=>{
  this.loaded.set(t.url,grid);
  if(grid){this.retry.delete(t.url);return;}
  const afterMs=Math.min(FAR_RETRY_MOST_MS,(this.retry.get(t.url)?.afterMs??FAR_RETRY_MS/2)*2);this.retry.set(t.url,{atMs:performance.now()+afterMs,afterMs});
 });}
 private setEnabled(on:boolean){this.enabled=on;this.mountains?.setEnabled(on);this.forest.setEnabled(on);for(const t of this.tiles.values()){t?.mesh.setEnabled(on);t?.occluder.setEnabled(on);}}
 private clear(){this.job=null;for(const t of this.tiles.values()){t?.mesh.dispose();t?.occluder.dispose();}this.tiles.clear();this.ownRevision++;}
 private *buildTile(info:FarTileInfo,grid:FarGrid,step:number):Generator<void,void,void>{
  const frame=this.route.frame;
  if(this.offset===null)this.offset=heightOffset([...this.loaded.values()].filter((g):g is FarGrid=>!!g),this.route);
  this.road??=nearRoadIndex(this.route);
  const offset=this.offset,road=this.road;
  const columns=grid.columns,rows=grid.rows,count=columns*rows,columnAt=sampleLine(columns,step),rowAt=sampleLine(rows,step);
  const pos=new Float32Array(count*3),lons=new Float32Array(columns),corridor=new Uint8Array(count),caps=new Float32Array(count).fill(Infinity);
  for(let r=0;r<rows;r++){
   const lat=grid.south+r*grid.dLat;
   for(let c=0;c<columns;c++){
    const i=r*columns+c,lon=grid.west+c*grid.dLon,p=frame.toLocal({lat,lon,height:grid.heights[i]!+offset}),near=road(p.x,p.z);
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
  // On that line in all three directions: far along the route up is not the frame's y axis, so a sample moved only
  // in y stood metres beside the line, and the sky showed through the crack.
  const placeOf=(c:number,r:number):[number,number,number]=>{
   const i=r*columns+c,c0=columnAt[columnLine[c]!]!,r0=rowAt[rowLine[r]!]!;let from=i,to=i,t=0;
   if(r===r0&&c!==c0){const c1=columnAt[columnLine[c]!+1]!;from=r*columns+c0;to=r*columns+c1;t=(c-c0)/(c1-c0);}
   else if(c===c0&&r!==r0){const r1=rowAt[rowLine[r]!+1]!;from=r0*columns+c;to=r1*columns+c;t=(r-r0)/(r1-r0);}
   const along=(k:number)=>t?pos[from*3+k]!*(1-t)+pos[to*3+k]!*t:pos[i*3+k]!;
   return [along(0),Math.min(along(1),caps[i]!),along(2)];
  };
  const positions:number[]=[],sunk:number[]=[],normals:number[]=[],place:number[]=[],cover:number[]=[],indices:number[]=[],ids=new Int32Array(count).fill(-1);
  const vertex=(c:number,r:number)=>{
   const i=r*columns+c;if(ids[i]!>=0)return ids[i]!;
   const [x,y,z]=placeOf(c,r),n=normal(c,r),id=positions.length/3;ids[i]=id;
   positions.push(x,y,z);sunk.push(x,corridor[i]?y-600:y,z);normals.push(n[0]!,n[1]!,n[2]!);
   const climate=farClimate(lons[c]!,grid.south+r*grid.dLat),height=grid.heights[i]!;place.push(Math.max(0,height),climate.dry,climate.wet,climate.rockies);cover.push(height<=0?-1:0,height<=0?1:0,0,LAND_FAR);return id;
  };
  const quad=(c0:number,r0:number,c1:number,r1:number)=>{const a=vertex(c0,r0),b=vertex(c1,r0),d=vertex(c0,r1),e=vertex(c1,r1);indices.push(a,b,d,b,e,d);};
  // The mountain tiles draw their own ground: what they cover whole is left out here.
  const inMountains=(lat:number,lon:number)=>!!mountainTileAt(Math.floor(mountainColumn(lon)/256),Math.floor(mountainRow(lat)/256));
  const covered=(c0:number,r0:number,c1:number,r1:number)=>!!this.mountains&&[r0,r1].every(r=>[c0,c1].every(c=>inMountains(grid.south+r*grid.dLat,grid.west+c*grid.dLon)));
  for(let j=0;j<rowAt.length-1;j++){
   for(let k=0;k<columnAt.length-1;k++){
    const c0=columnAt[k]!,c1=columnAt[k+1]!,r0=rowAt[j]!,r1=rowAt[j+1]!;if(covered(c0,r0,c1,r1))continue;let byRoad=false;
    for(let r=r0;r<=r1&&!byRoad;r++)for(let c=c0;c<=c1;c++)if(caps[r*columns+c]!<Infinity){byRoad=true;break;}
    if(byRoad)for(let r=r0;r<r1;r++)for(let c=c0;c<c1;c++)quad(c,r,c+1,r+1);else quad(c0,r0,c1,r1);
   }
   if(j%4===3)yield;
  }
  if(this.builtFrame!==frame||this.disposed)return;
  if(!indices.length){this.tiles.set(info.url,null);return;}
  const name=`far-terrain-${info.south}-${info.west}`,data=new VertexData();data.positions=positions;data.normals=normals;data.indices=indices;
  const mesh=new Mesh(name,this.scene);data.applyToMesh(mesh,false);mesh.setVerticesData(LAND_PLACE,place,false,4);mesh.setVerticesData(LAND_COVER,cover,false,4);mesh.parent=this.root;mesh.material=this.material;mesh.isPickable=false;mesh.layerMask=this.farLayerMask;mesh.receiveShadows=false;
  const occluder=new Mesh(`${name}-depth`,this.scene),od=new VertexData();od.positions=sunk;od.indices=indices;od.applyToMesh(occluder,false);
  occluder.parent=this.root;occluder.material=this.occluderMaterial;occluder.metadata={farOccluder:true};occluder.layerMask=this.nearLayerMask;occluder.isPickable=false;
  this.tiles.set(info.url,{url:info.url,mesh,occluder});this.ownRevision++;
 }
 dispose(){this.disposed=true;this.clear();this.mountains?.clear();this.forest.dispose();this.root.dispose();this.material.dispose();this.occluderMaterial.dispose();this.detail.dispose();}
}
