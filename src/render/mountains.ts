/**
 * The mountains within about 32 km of the highway, drawn from the mountain tiles
 * (src/world/mountain-tiles.ts) in squares that hold the same number of triangles whatever their
 * size: fine ones near the camera, coarser ones further off. A square is replaced by its four finer
 * quarters only once they are all built, and each hangs a skirt from its edges, so nothing opens
 * between two sizes. Shading comes from land-shader.ts.
 */
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import type {Material} from '@babylonjs/core/Materials/material';
import type {Scene} from '@babylonjs/core/scene';
import type {WorldRoute} from '../world/route';
import {COVER_SHARES,MOUNTAIN_CELLS,MOUNTAIN_SAMPLES,MountainTiles,mountainColumn,mountainLat,mountainLon,mountainRow,mountainTileAt,type MountainTile} from '../world/mountain-tiles';
import {farClimate} from '../world/climate';
import type {HillForest} from './hill-forest';
import {LAND_COVER,LAND_FAR,LAND_PLACE} from './land-shader';

/** Cells along one side of every square. */
const SIDE=64;
/** Metres between two samples at these latitudes. */
const SAMPLE_M=97;
/** How near a square of each size must be to be cut into finer ones, by the profile's far step (1 finest). A size is 4 (a whole tile), 2 or 1 samples to a cell. */
const SPLIT_M:Readonly<Record<number,{to2:number;to1:number;whole:number}>>={1:{to2:15000,to1:5200,whole:42000},2:{to2:8000,to1:2200,whole:28000},3:{to2:3500,to1:-1,whole:15000}};
/** The land is held this far under a road it passes over, within `120 m x step + 60` of it. */
const UNDER_ROAD_M=7;
const RETRY_MS=15_000,RETRY_MOST_MS=120_000;

interface Square {readonly key:string;readonly tile:readonly [number,number];/** Samples to a cell: 8, 4, 2 or 1. */readonly step:number;/** First sample inside the tile. */readonly column:number;readonly row:number}
interface Built {mesh:Mesh;occluder:Mesh|null;/** Clears the trees on it. */trees:()=>void}
export interface NearLand {/** Metres to the nearest road, up to the reach asked for, and that road's height. */(x:number,z:number,reach:number):{distance:number;y:number}}

/** Nearest road points through a coarse spatial hash. */
export function roadFinder(route:Pick<WorldRoute,'sample'|'length'>,spacing=60,cell=1200):NearLand{
 const map=new Map<number,number[]>(),key=(i:number,j:number)=>i*100003+j;
 for(let c=0;c<=route.length;c+=spacing){const s=route.sample(c),k=key(Math.floor(s.x/cell),Math.floor(s.z/cell));let a=map.get(k);if(!a)map.set(k,a=[]);a.push(s.x,s.y,s.z);}
 return (x,z,reach)=>{
  let best=reach*reach,y=0;const x0=Math.floor((x-reach)/cell),x1=Math.floor((x+reach)/cell),z0=Math.floor((z-reach)/cell),z1=Math.floor((z+reach)/cell);
  for(let i=x0;i<=x1;i++)for(let j=z0;j<=z1;j++){const a=map.get(key(i,j));if(!a)continue;for(let p=0;p<a.length;p+=3){const dx=a[p]!-x,dz=a[p+2]!-z,d=dx*dx+dz*dz;if(d<best){best=d;y=a[p+1]!;}}}
  return {distance:Math.sqrt(best),y};
 };
}

export class Mountains {
 private readonly built=new Map<string,Built>();private job:{square:Square;run:Generator<void,void,void>}|null=null;private queue:Square[]=[];private shown=new Set<string>();
 private pick:{x:number;z:number;step:number}|null=null;private near:NearLand|null=null;private frame:WorldRoute['frame']|null=null;private offsets:Array<{x:number;z:number;value:number}>=[];private waiting=0;private enabled=true;private retryAt=Infinity;private retryDelay=RETRY_MS;
 /** Changes whenever the drawn set does. */
 revision=0;
 constructor(private readonly scene:Scene,private readonly parent:Mesh,private readonly route:WorldRoute,private readonly tiles:MountainTiles,private readonly material:Material,private readonly occluderMaterial:Material,private readonly farLayer:number,private readonly nearLayer:number,/** Within this many metres of the road the depth-only copy stands clear. */private readonly clearM:number,private readonly reachM:number,private readonly forest:HillForest|null=null){}
 get meshes():Mesh[]{return [...this.shown].map(k=>this.built.get(k)!.mesh);}
 get ready(){return !!this.pick&&!this.queue.length&&!this.job&&!this.waiting;}
 get triangleCount(){let n=0;for(const k of this.shown)n+=this.built.get(k)!.mesh.getTotalIndices()/3;return n;}
 /** Picks the squares for a place; builds within `budgetMs`. */
 update(step:number,focus:{x:number;z:number},budgetMs:number):void{
  if(this.frame!==this.route.frame){this.clear();this.near=null;this.frame=this.route.frame;}
  if(!this.pick||this.pick.step!==step||Math.hypot(focus.x-this.pick.x,focus.z-this.pick.z)>350){this.retryDelay=RETRY_MS;this.choose(step,focus);}
  else if(performance.now()>=this.retryAt){this.retryDelay=Math.min(RETRY_MOST_MS,this.retryDelay*2);this.choose(step,focus);}
  const start=performance.now();
  while(performance.now()-start<budgetMs){
   if(!this.job){const square=this.queue.shift();if(!square)break;if(this.built.has(square.key))continue;const tile=this.tiles.get(...square.tile);if(!tile)continue;this.job={square,run:this.build(square,tile)};}
   if(this.job.run.next().done){this.job=null;this.show();}
  }
 }
 setEnabled(on:boolean){if(on===this.enabled)return;this.enabled=on;for(const k of this.shown){const b=this.built.get(k)!;b.mesh.setEnabled(on);b.occluder?.setEnabled(on);this.forest?.show(k,on);}}
 private roots:Square[]=[];private wantedKeys=new Set<string>();
 private distance(square:Square,at:{column:number;row:number}):number{
  const size=SIDE*square.step,c0=square.tile[0]*256+square.column,r0=square.tile[1]*256+square.row;
  return Math.hypot(at.column-Math.min(c0+size,Math.max(c0,at.column)),at.row-Math.min(r0+size,Math.max(r0,at.row)))*SAMPLE_M;
 }
 private choose(step:number,focus:{x:number;z:number}):void{
  this.pick={x:focus.x,z:focus.z,step};this.waiting=0;this.retryAt=Infinity;
  const g=this.route.frame.toGlobal({x:focus.x,y:0,z:focus.z}),at={column:mountainColumn(g.lon),row:mountainRow(g.lat)},split=SPLIT_M[Math.min(3,Math.max(1,step))]!;
  const reach=Math.ceil(this.reachM/(256*SAMPLE_M)),tx=Math.floor(at.column/256),ty=Math.floor(at.row/256),wanted:Array<{square:Square;d:number}>=[];this.roots=[];
  for(let y=ty-reach;y<=ty+reach;y++)for(let x=tx-reach;x<=tx+reach;x++){
   const info=mountainTileAt(x,y);if(!info)continue;
   const whole=(s:number):Square=>({key:`${x}/${y}/${s}/0/0`,tile:[x,y],step:s,column:0,row:0}),d=this.distance(whole(4),at);if(d>this.reachM)continue;
   const cut=(square:Square)=>{const far=this.distance(square,at);wanted.push({square,d:far+square.step});if(square.step===4&&far<split.to2||square.step===2&&far<split.to1)for(const q of quarters(square))cut(q);};
   // Every tile has its coarsest square, so that something stands while finer ones are built.
   wanted.push({square:whole(8),d:d-1e5});this.roots.push(whole(8));if(d<split.whole)cut(whole(4));
   if(!this.tiles.get(x,y)){
    this.waiting++;const pick=this.pick;
    void this.tiles.load(info).then(t=>{
     if(this.pick!==pick)return;
     this.waiting--;if(t)this.queueUp(wanted);
     // The coarse land leaves out these mountain areas. A transient failure
     // must not leave the view blank until the player moves or changes quality.
     else this.retryAt=Math.min(this.retryAt,performance.now()+this.retryDelay);
    });
   }
  }
  this.wantedKeys=new Set(wanted.map(w=>w.square.key));this.queueUp(wanted);this.show();
 }
 private queueUp(wanted:ReadonlyArray<{square:Square;d:number}>):void{this.queue=[...wanted].sort((a,b)=>a.d-b.d).filter(w=>!this.built.has(w.square.key)&&w.square.key!==this.job?.square.key&&this.tiles.get(...w.square.tile)).map(w=>w.square);}
 /** Shows, of what is wanted and built, the finest that covers everything, and lets go of the rest. */
 private show():void{
  const shown=new Set<string>();
  const add=(square:Square):boolean=>{
   const finer=quarters(square).filter(q=>this.wantedKeys.has(q.key));
   if(finer.length){const before=[...shown];if(finer.every(add))return true;shown.clear();for(const k of before)shown.add(k);}
   if(!this.built.has(square.key))return false;shown.add(square.key);return true;
  };
  for(const root of this.roots)add(root);
  let changed=shown.size!==this.shown.size;for(const k of shown)if(!this.shown.has(k))changed=true;
  for(const [k,b] of this.built){
   if(!this.wantedKeys.has(k)&&!shown.has(k)){b.trees();this.forest?.show(k,true);b.mesh.dispose();b.occluder?.dispose();this.built.delete(k);continue;}
   const on=this.enabled&&shown.has(k);this.forest?.show(k,on);if(b.mesh.isEnabled(false)!==on){b.mesh.setEnabled(on);b.occluder?.setEnabled(on);}
  }
  if(changed){this.shown=shown;this.revision++;}
 }
 /** Heights above the sea to the route's own heights, measured on the road where it crosses the tile, or as at the nearest tile it does. */
 private offsetFor(tile:MountainTile,x:number,z:number):number{
  if(!this.offsets.length){
   const groups=new Map<string,number[][]>();
   for(let c=100;c<this.route.length;c+=250){const s=this.route.sample(c),g=this.route.frame.toGlobal({x:s.x,y:s.y,z:s.z}),col=mountainColumn(g.lon),row=mountainRow(g.lat),key=`${Math.floor(col/256)}/${Math.floor(row/256)}`;let a=groups.get(key);if(!a)groups.set(key,a=[]);a.push([s.x,s.z,g.height,col,row]);}
   this.crossings=groups;this.offsets.push({x:0,z:0,value:NaN});
  }
  const own=this.crossings.get(`${tile.x}/${tile.y}`);
  if(own){this.crossings.delete(`${tile.x}/${tile.y}`);const diffs=own.map(([, ,h,col,row])=>h!-heightIn(tile,col!-tile.x*256,row!-tile.y*256)).sort((a,b)=>a-b);if(own.length>=8)this.offsets.push({x:own[0]![0]!,z:own[0]![1]!,value:Math.max(-32,Math.min(-8,diffs[diffs.length>>1]!))});}
  let best=Infinity,value=-19;for(const o of this.offsets){if(Number.isNaN(o.value))continue;const d=(o.x-x)**2+(o.z-z)**2;if(d<best){best=d;value=o.value;}}return value;
 }
 private crossings=new Map<string,number[][]>();
 private *build(square:Square,tile:MountainTile):Generator<void,void,void>{
  const {frame}=this.route,{step}=square,n=square.step===8?SIDE/2:SIDE,w=n+1,c0=square.column,r0=square.row,near=this.near??=roadFinder(this.route);
  const middle=frame.toLocal({lat:mountainLat(tile.y*256+r0+n*step/2),lon:mountainLon(tile.x*256+c0+n*step/2),height:0}),offset=this.offsetFor(tile,middle.x,middle.z);
  const h=(c:number,r:number)=>tile.heights[Math.min(MOUNTAIN_CELLS,Math.max(0,r))*MOUNTAIN_SAMPLES+Math.min(MOUNTAIN_CELLS,Math.max(0,c))]!;
  const count=w*w,rim=4*n,positions=new Float32Array((count+rim)*3),normals=new Float32Array((count+rim)*3),place=new Float32Array((count+rim)*4),cover=new Float32Array((count+rim)*4),sunk=square.step<=4?new Float32Array((count+rim)*3):null;
  // The frame's axes at the middle: over one square (25 km) the vertical turns by a quarter of a degree.
  const eps=.001,lat0=mountainLat(tile.y*256+r0+n*step/2),lon0=mountainLon(tile.x*256+c0+n*step/2),dir=(p:{x:number;y:number;z:number})=>{const l=Math.hypot(p.x-middle.x,p.y-middle.y,p.z-middle.z);return [(p.x-middle.x)/l,(p.y-middle.y)/l,(p.z-middle.z)/l] as const;};
  const east=dir(frame.toLocal({lat:lat0,lon:lon0+eps,height:0})),north=dir(frame.toLocal({lat:lat0+eps,lon:lon0,height:0})),up=dir(frame.toLocal({lat:lat0,lon:lon0,height:100}));
  const sample=SAMPLE_M*Math.cos(lat0*Math.PI/180)/Math.cos(50.5*Math.PI/180),reach=120*step+60,clear=this.clearM;
  for(let r=0;r<w;r++){
   const lat=mountainLat(tile.y*256+r0+r*step);
   for(let c=0;c<w;c++){
    const i=r*w+c,sc=c0+c*step,sr=r0+r*step,height=h(sc,sr),lon=mountainLon(tile.x*256+sc),p=frame.toLocal({lat,lon,height:height+offset-1.5});
    const road=near(p.x,p.z,Math.max(reach,clear));let y=p.y;if(road.distance<reach)y=Math.min(y,road.y-UNDER_ROAD_M-Math.max(0,1-road.distance/reach)*6);
    positions[i*3]=p.x-middle.x;positions[i*3+1]=y-middle.y;positions[i*3+2]=p.z-middle.z;
    if(sunk){sunk[i*3]=p.x-middle.x;sunk[i*3+1]=(road.distance<clear?y-600:y)-middle.y;sunk[i*3+2]=p.z-middle.z;}
    const half=Math.max(1,step>>1),gx=(h(sc+half,sr)-h(sc-half,sr))/(sample*(Math.min(MOUNTAIN_CELLS,sc+half)-Math.max(0,sc-half))),gy=(h(sc,sr-half)-h(sc,sr+half))/(sample*(Math.min(MOUNTAIN_CELLS,sr+half)-Math.max(0,sr-half))),l=Math.hypot(gx,gy,1);
    for(let k=0;k<3;k++)normals[i*3+k]=(up[k]!-east[k]!*gx-north[k]!*gy)/l;
    const climate=farClimate(lon,lat);place[i*4]=height;place[i*4+1]=climate.dry;place[i*4+2]=climate.wet;place[i*4+3]=climate.rockies;
    let a=0,b=0,d=0,m=0;const span=step>2?step>>1:0;for(let y=-span;y<=span;y+=2)for(let x=-span;x<=span;x+=2){const s=COVER_SHARES[tile.cover[Math.min(MOUNTAIN_CELLS,Math.max(0,sr+y))*MOUNTAIN_SAMPLES+Math.min(MOUNTAIN_CELLS,Math.max(0,sc+x))]!]!;a+=s[0];b+=s[1];d+=s[2];m++;}
    cover[i*4]=a/m;cover[i*4+1]=b/m;cover[i*4+2]=d/m;cover[i*4+3]=road.distance<Math.max(reach,clear)?Math.max(200,road.distance):LAND_FAR;
   }
   if(r%8===7)yield;
  }
  const indices:number[]=[];
  for(let r=0;r<n;r++)for(let c=0;c<n;c++){
   const a=r*w+c,b=a+1,d=a+w,e=d+1;
   // The diagonal follows the ridge or gully rather than cutting across it.
   if(Math.abs(positions[a*3+1]!-positions[e*3+1]!)<Math.abs(positions[b*3+1]!-positions[d*3+1]!))indices.push(a,e,b,a,d,e);else indices.push(a,d,b,b,d,e);
  }
  // The skirt.
  const round:number[]=[];for(let c=0;c<n;c++)round.push(c);for(let r=0;r<n;r++)round.push(r*w+n);for(let c=n;c>0;c--)round.push(n*w+c);for(let r=n;r>0;r--)round.push(r*w);
  round.forEach((v,k)=>{const at=count+k;for(const list of sunk?[positions,sunk]:[positions]){list[at*3]=list[v*3]!;list[at*3+1]=list[v*3+1]!-45*step;list[at*3+2]=list[v*3+2]!;}for(let j=0;j<3;j++)normals[at*3+j]=normals[v*3+j]!;for(let j=0;j<4;j++){place[at*4+j]=place[v*4+j]!;cover[at*4+j]=cover[v*4+j]!;}});
  for(let k=0;k<rim;k++){const a=round[k]!,b=round[(k+1)%rim]!,d=count+k,e=count+(k+1)%rim;indices.push(a,b,d,b,e,d,a,d,b,b,d,e);}
  yield;
  if(this.frame!==frame)return;
  const make=(name:string,list:Float32Array)=>{const mesh=new Mesh(name,this.scene),data=new VertexData();data.positions=list;data.indices=indices;if(list===positions)data.normals=normals;data.applyToMesh(mesh,false);mesh.parent=this.parent;mesh.position.set(middle.x,middle.y,middle.z);mesh.isPickable=false;mesh.setEnabled(false);return mesh;};
  const mesh=make(`mountains-${square.key}`,positions);mesh.setVerticesData(LAND_PLACE,place,false,4);mesh.setVerticesData(LAND_COVER,cover,false,4);mesh.material=this.material;mesh.layerMask=this.farLayer;mesh.receiveShadows=false;
  let occluder:Mesh|null=null;if(sunk){occluder=make(`mountains-${square.key}-depth`,sunk);occluder.material=this.occluderMaterial;occluder.metadata={farOccluder:true};occluder.layerMask=this.nearLayer;}
  this.built.set(square.key,{mesh,occluder,trees:square.step===1&&this.forest?(this.forest.show(square.key,false),this.forest.add([{mesh}],square.key)):()=>{}});
 }
 clear():void{for(const [k,b] of this.built){b.trees();this.forest?.show(k,true);b.mesh.dispose();b.occluder?.dispose();}this.built.clear();this.shown.clear();this.queue=[];this.job=null;this.pick=null;this.waiting=0;this.retryAt=Infinity;this.retryDelay=RETRY_MS;this.offsets=[];this.crossings.clear();this.revision++;}
}
const quarters=(s:Square):Square[]=>{
 if(s.step===8)return [{key:`${s.tile[0]}/${s.tile[1]}/4/0/0`,tile:s.tile,step:4,column:0,row:0}];
 if(s.step===1)return [];
 const half=SIDE*s.step/2,step=s.step/2;return [0,1].flatMap(j=>[0,1].map(i=>{const column=s.column+i*half,row=s.row+j*half;return {key:`${s.tile[0]}/${s.tile[1]}/${step}/${column}/${row}`,tile:s.tile,step,column,row};}));
};
const heightIn=(tile:MountainTile,column:number,row:number):number=>{
 const c=Math.min(MOUNTAIN_CELLS-1,Math.max(0,Math.floor(column))),r=Math.min(MOUNTAIN_CELLS-1,Math.max(0,Math.floor(row))),u=column-c,v=row-r,h=tile.heights,i=r*MOUNTAIN_SAMPLES+c;
 return h[i]!*(1-u)*(1-v)+h[i+1]!*u*(1-v)+h[i+MOUNTAIN_SAMPLES]!*(1-u)*v+h[i+MOUNTAIN_SAMPLES+1]!*u*v;
};
