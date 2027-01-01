/** Reflection height candidates near the camera. Streamed inland sheets supply
 * their own levels. Older and distant mapped ground uses the shore lookup. */
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import type {Vec3Like} from './sky-model';

/** Metres to the nearest shore at a place on the ground map (its coordinates and section): positive in the water; null where the map isn't painted yet. */
export interface ShoreLookup {readonly revision:number;shoreAt(x:number,z:number,section:number):number|null}
interface Ground {readonly mesh:Mesh;readonly coords:ArrayLike<number>;readonly positions:ArrayLike<number>;/** Place and height of water, three numbers a point, in the route's frame. */points:Float32Array;seen:number}
/** Corners at least this far from the shore stand for the water's level: nearer ones lie on the slope of the bank. */
const INSIDE_M=6;
/** Points kept for a piece of ground, and how far off water still counts, metres. */
const KEPT=48,REACH_M=1700;
// Bound the work of a single view update, even on a very large terrain partition.
const CORNERS_PER_FRAME=1024;
/** Looked for this often, seconds. */
const EVERY_S=.4;

export class WaterLevels {
 private readonly grounds=new Map<Mesh,Ground>();private lastS=-1;private level:number|null=null;
 private lastView:{eye:Vec3Like;ahead:Vec3Like;up:Vec3Like}|null=null;
 /** The sea: a point on it and its vertical, in the route's frame. */sea:{readonly at:Vec3Like;readonly up:Vec3Like}|null=null;
 constructor(private readonly shores:ShoreLookup){}
 addSheet(mesh:Mesh):void{
  const p=mesh.getVerticesData('position')!,o=mesh.position,points:number[]=[];
  for(let i=0;i<p.length;i+=3*Math.ceil(p.length/(3*KEPT)))points.push(p[i]!+o.x,p[i+1]!+o.y,p[i+2]!+o.z);
  this.grounds.set(mesh,{mesh,coords:[],positions:[],points:Float32Array.from(points),seen:Infinity});
  this.lastS=-1;
  mesh.onDisposeObservable.addOnce(()=>this.remove(mesh));
 }
 /** A piece of ground that carries land coordinates (three numbers a corner). */
 add(mesh:Mesh,coords:ArrayLike<number>,positions:ArrayLike<number>):void{this.grounds.set(mesh,{mesh,coords,positions,points:new Float32Array(0),seen:-1});mesh.onDisposeObservable.addOnce(()=>this.remove(mesh));}
 private remove(mesh:Mesh):void{if(this.grounds.get(mesh)?.points.length)this.lastS=-1;this.grounds.delete(mesh);}
 private pending:{ground:Ground;revision:number;cursor:number;found:number[]}|null=null;
 private read(g:Ground):void{
  const job=this.pending??={ground:g,revision:this.shores.revision,cursor:0,found:[]};
  const {coords,positions}=g,o=g.mesh.position,n=coords.length/3,{found}=job,sea=this.sea;
  const end=Math.min(n,job.cursor+CORNERS_PER_FRAME);
  for(let k=job.cursor;k<end;k++){
   const x=positions[k*3]!+o.x,y=positions[k*3+1]!+o.y,z=positions[k*3+2]!+o.z;
   if(sea){const level=sea.at.y-(sea.up.x*(x-sea.at.x)+sea.up.z*(z-sea.at.z))/sea.up.y;if(y<level-.4&&y>level-60&&Math.abs(x-sea.at.x)<12000&&Math.abs(z-sea.at.z)<12000){found.push(x,level,z);continue;}}
   const shore=this.shores.shoreAt(coords[k*3]!,coords[k*3+1]!,coords[k*3+2]!);if(shore!==null&&shore>INSIDE_M)found.push(x,y,z);
  }
  job.cursor=end;
  if(end<n)return;
  // Keep the last complete sample set visible while its replacement is read.
  this.pending=null;g.seen=job.revision;
  this.grounds.delete(g.mesh);this.grounds.set(g.mesh,g);
  const step=Math.max(1,Math.ceil(found.length/3/KEPT)),out:number[]=[];for(let i=0;i<found.length;i+=step*3)out.push(found[i]!,found[i+1]!,found[i+2]!);g.points=Float32Array.from(out);
 }
 private readonly heights:number[]=[];private readonly weights:number[]=[];
 /**
  * The level of the water seen from `eye` (route frame) looking along `ahead`: its height along `up`, or null where none is near. Water close by
  * counts most, and the middle of what is found is taken, so that one corner on a rapid or a weir does not move the whole picture.
  */
 look(eye:Vec3Like,ahead:Vec3Like,up:Vec3Like,timeS:number):number|null{
  // Finish the current mesh first. Rotate it behind the others so frequent
  // map changes do not keep the newest visible shore waiting forever.
  if(this.pending&&this.grounds.get(this.pending.ground.mesh)!==this.pending.ground)this.pending=null;
  if(this.pending)this.read(this.pending.ground);
  else for(const g of this.grounds.values())if(g.seen!==Infinity&&g.seen!==this.shores.revision){this.read(g);break;}
  const last=this.lastView,dot=(a:Vec3Like,b:Vec3Like)=>a.x*b.x+a.y*b.y+a.z*b.z;
  const moved=!last||Math.hypot(eye.x-last.eye.x,eye.y-last.eye.y,eye.z-last.eye.z)>50||dot(ahead,last.ahead)<.966||dot(up,last.up)<.996;
  if(!moved&&this.lastS>=0&&timeS>=this.lastS&&timeS-this.lastS<EVERY_S)return this.level;
  // The old lake's height cannot be blended into a new view after a
  // teleport or a sharp change of heading. Ordinary motion stays throttled.
  if(moved)this.level=null;
  const copy=(v:Vec3Like)=>({x:v.x,y:v.y,z:v.z});
  this.lastView={eye:copy(eye),ahead:copy(ahead),up:copy(up)};this.lastS=timeS;
  const {heights,weights}=this,top=eye.x*up.x+eye.y*up.y+eye.z*up.z;heights.length=weights.length=0;let total=0;
  for(const g of this.grounds.values()){if(!g.mesh.isEnabled())continue;const p=g.points;for(let i=0;i<p.length;i+=3){
   const x=p[i]!-eye.x,y=p[i+1]!-eye.y,z=p[i+2]!-eye.z,far=Math.hypot(x,y,z);if(far>REACH_M||x*ahead.x+y*ahead.y+z*ahead.z<far*.3)continue;
   const h=p[i]!*up.x+p[i+1]!*up.y+p[i+2]!*up.z;if(h>top-.6)continue;const w=(g.seen===Infinity?12:1)/(far+60);heights.push(h);weights.push(w);total+=w;}}
  if(heights.length<3)return this.level=null;
  const order=heights.map((_,i)=>i).sort((a,b)=>heights[a]!-heights[b]!);let sum=0,found=heights[order[0]!]!;for(const i of order){sum+=weights[i]!;found=heights[i]!;if(sum>=total/2)break;}
  // A small correction is walked, a different lake is gone to.
  return this.level=this.level!==null&&Math.abs(found-this.level)<3?this.level+(found-this.level)*.25:found;
 }
}
