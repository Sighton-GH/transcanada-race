import type {LandThings, LandThingPart} from './land-things';
import type {Vec3} from './geodesy';
import type {Fall} from './tree-fall';

/** Offsets into the final tile buffer. These survive section-frame rotations
 * and worker transfer, unlike a second set of world-space positions. */
export interface PostRange {start:number;end:number;lamp?:number;board?:boolean;/** A wooden pole, by its name in the line plan (line-plan.ts). */pole?:string}
export const redrawPosts=new WeakMap<LandThingPart,()=>void>();
export const postBends=new WeakMap<object,(fall?:Fall)=>void>();
export function roadsidePosts(things:LandThings,anchor:Readonly<Vec3>){
  for(const part of things.parts){if(part.small||part.fine)continue;live.set(part,anchor);for(const hit of hits)stamp(part,anchor,hit);}
  return things.parts.flatMap(part=>(part.posts??[]).map(({start,end,lamp,board,pole})=>{
    const a=part.positions;
    // Opposite bottom corners of a board box, after all tile transforms.
    const other=board?start+24:start;
    const x=(a[start]!+a[other]!)/2,y=(a[start+1]!+a[other+1]!)/2+(board?.6:.25),z=(a[start+2]!+a[other+2]!)/2;
    let height=0;
    for(let j=start+1;j<end;j+=3)height=Math.max(height,a[j]!-y);
    let original:Float32Array|undefined, normals:Int8Array|undefined;
    const head=lamp===undefined?undefined:things.lamps.slice(lamp,lamp+3);
    const bend=(fall?:Fall)=>{
      original??=a.slice(start,end);
      const c=Math.cos(fall?.angle??0),s=Math.sin(fall?.angle??0);
      const dx=fall?.dx??0,dz=fall?.dz??0;
      // Turned about its foot as one stiff body. Moving each point only by its height would press a pole flat as it lies down.
      const move=(to:Float32Array,j:number,from:Float32Array,i:number)=>{
        const h=from[i+1]!-y,along=(from[i]!-x)*dx+(from[i+2]!-z)*dz,shift=along*(c-1)+h*s;
        to[j]=from[i]!+shift*dx;
        to[j+1]=y+h*c-along*s;
        to[j+2]=from[i+2]!+shift*dz;
      };
      for(let j=start;j<end;j+=3)move(a,j,original,j-start);
      // Its sides turn to the light with it, and the direction of a line, which the shader widens on the screen.
      if(fall){
        normals??=part.normals.slice(start/3*4,end/3*4);
        for(let k=0;k<normals.length;k+=4){
          const u=normals[k]!,v=normals[k+1]!,w=normals[k+2]!,along=u*dx+w*dz,shift=along*(c-1)+v*s,to=start/3*4+k;
          part.normals[to]=Math.round(u+shift*dx);
          part.normals[to+1]=Math.round(v*c-along*s);
          part.normals[to+2]=Math.round(w+shift*dz);
        }
      }else if(normals){
        part.normals.set(normals,start/3*4);
        normals=undefined;
      }
      if(head&&lamp!==undefined)move(things.lamps,lamp,head,0);
      redrawPosts.get(part)?.();
      if(pole)wiresFollow(pole,fall);
      if(!fall)original=undefined;
    };
    const post={board,x:x+anchor.x,y:y+anchor.y,z:z+anchor.z,radiusM:pole?.17:head?.12:board?.085:.055,heightM:Math.min(6,height),fullHeightM:height,speciesIndex:0};
    postBends.set(post,bend);
    return post;
  }));
}

/** One wire in a part's vertices, with the names of the poles it hangs between ('' for what stands fast) and how high up them. */
export interface WireRange {readonly from:string;readonly to:string;readonly fromUp:number;readonly toUp:number;readonly start:number;readonly end:number}
const fallenPoles=new Map<string,Fall>();
const wiresOf=new Map<string,Set<()=>void>>();
/** A new drive or repaired surroundings must also forget poles whose
 * tile is unloaded; their remaining neighbour's wire can still be drawn. */
export function standWiresAgain(){
  const redraw=new Set<()=>void>();
  for(const pole of fallenPoles.keys())for(const hang of wiresOf.get(pole)??[])redraw.add(hang);
  fallenPoles.clear();
  for(const hang of redraw)hang();
}
function wiresFollow(pole:string,fall?:Fall){
  if(fall)fallenPoles.set(pole,fall);else fallenPoles.delete(pole);
  for(const hang of wiresOf.get(pole)??[])hang();
}
/** Lets the wires of a tile go with the poles that hold them, also with those of the tiles beside it. Returns what ends that. */
export function hangWires(things:LandThings):()=>void{
  const ends:(()=>void)[]=[];
  for(const part of things.parts)for(const wire of part.wires??[]){
    const hang=wireHanger(part,wire);
    for(const pole of new Set([wire.from,wire.to]))if(pole){
      let set=wiresOf.get(pole);if(!set)wiresOf.set(pole,set=new Set());
      set.add(hang);
      ends.push(()=>{set.delete(hang);if(!set.size&&wiresOf.get(pole)===set)wiresOf.delete(pole);});
    }
    if(fallenPoles.has(wire.from)||fallenPoles.has(wire.to))hang();
  }
  return ()=>{for(const end of ends)end();};
}
function wireHanger(part:LandThingPart,{from,to,fromUp,toUp,start,end}:WireRange){
  let original:Float32Array|undefined,normals:Int8Array|undefined;
  const {positions:a}=part,n=(end-start)/12;
  return ()=>{
    const p=fallenPoles.get(from),q=fallenPoles.get(to);
    if(!p&&!q){
      if(!original)return;
      a.set(original,start);part.normals.set(normals!,start/3*4);original=normals=undefined;
      redrawPosts.get(part)?.();return;
    }
    original??=a.slice(start,end);normals??=part.normals.slice(start/3*4,end/3*4);
    const o=original,last=o.length-3;
    const held=(i:number,up:number,f?:Fall)=>{
      const c=Math.cos(f?.angle??0),s=Math.sin(f?.angle??0);
      return [o[i]!+up*s*(f?.dx??0),o[i+1]!+up*(c-1),o[i+2]!+up*s*(f?.dz??0)] as const;
    };
    const A=held(0,fromUp,p),B=held(last,toUp,q),footA=o[1]!-fromUp,footB=o[last+1]!-toUp;
    // A wire keeps its length: what a pole comes nearer hangs down between them, as far as the ground.
    const wide=Math.hypot(o[last]!-o[0]!,o[last+1]!-o[1]!,o[last+2]!-o[2]!);
    const now=Math.hypot(B[0]-A[0],B[1]-A[1],B[2]-A[2]);
    const slack=now<wide?Math.sqrt(.375*now*(wide-now)):0;
    const at=(k:number)=>{
      const t=k/n,i=k?(k-1)*12+6:0;
      const sag=o[1]!+(o[last+1]!-o[1]!)*t-o[i+1]!;
      const y=A[1]+(B[1]-A[1])*t-sag-4*slack*t*(1-t);
      // Never through the ground between the two feet, nor above where it hung.
      return [A[0]+(B[0]-A[0])*t,k&&k<n?Math.max(y,Math.min(o[i+1]!,footA+(footB-footA)*t+.06)):y,A[2]+(B[2]-A[2])*t] as const;
    };
    let v=at(0);
    for(let k=0;k<n;k++){
      const w=at(k+1),j=start+k*12,d=[w[0]-v[0],w[1]-v[1],w[2]-v[2]],scale=127/(Math.hypot(d[0]!,d[1]!,d[2]!)||1);
      a.set(v,j);a.set(v,j+3);a.set(w,j+6);a.set(w,j+9);
      for(let c=0;c<4;c++)for(let e=0;e<3;e++)part.normals[(j/3+c)*4+e]=Math.round(d[e]!*scale);
      v=w;
    }
    redrawPosts.get(part)?.();
  };
}

import type {SignFrame} from './road-sign-meshes';

type Redraw=(start:number,end:number)=>void;
const listeners=new WeakMap<Float32Array,Set<Redraw>>();
export function watchSign(buffer:Float32Array,update:Redraw){
  let set=listeners.get(buffer);
  if(!set)listeners.set(buffer,set=new Set());
  set.add(update);
  return ()=>set.delete(update);
}

interface Support extends Vec3 {radiusM:number;heightM:number;fullHeightM:number;speciesIndex:number}
export const frameSupports=new WeakMap<object,Support[]>();

/** Each prism begins with its bottom quad. All supports share one hinge
 * and one immutable copy of the geometry, allocated only on first impact. */
export function signPosts(face:Float32Array,metal:Float32Array,frames:readonly SignFrame[],anchor:Readonly<Vec3>){
  return frames.flatMap(frame=>{
    let top=-Infinity;
    for(let i=frame.faceStart+1;i<frame.faceEnd;i+=3)top=Math.max(top,face[i]!);
    const posts=frame.feet.map(i=>{
      const x=(metal[i]!+metal[i+6]!)/2,y=metal[i+1]!+.6,z=(metal[i+2]!+metal[i+8]!)/2;
      return {x:x+anchor.x,y:y+anchor.y,z:z+anchor.z,radiusM:frame.radius,
        heightM:Math.min(6,top-y),fullHeightM:top-y,speciesIndex:0};
    });
    const pivot=posts[Math.floor(posts.length/2)]!;
    const rotate=(a:Float32Array,start:number,end:number)=>{
      let original:Float32Array|undefined;
      return (f?:Fall)=>{
        if(!f){
          if(!original)return;
          a.set(original,start);
          original=undefined;
        }else{
          original??=a.slice(start,end);
          const c=Math.cos(f.angle),s=Math.sin(f.angle);
          for(let j=0;j<original.length;j+=3){
            const x=original[j]!,y=original[j+1]!,z=original[j+2]!;
            const along=(x+anchor.x-pivot.x)*f.dx+(z+anchor.z-pivot.z)*f.dz;
            const h=y+anchor.y-pivot.y,shift=along*(c-1)+h*s;
            a[start+j]=x+shift*f.dx;
            a[start+j+1]=y+h*(c-1)-along*s;
            a[start+j+2]=z+shift*f.dz;
          }
        }
        for(const update of listeners.get(a)??[])update(start,end);
      };
    };
    const front=rotate(face,frame.faceStart,frame.faceEnd),back=rotate(metal,frame.metalStart,frame.metalEnd);
    const bend=(f?:Fall)=>{front(f);back(f);};
    for(const post of posts){frameSupports.set(post,posts);postBends.set(post,bend);}
    return posts;
  });
}

export type Surface='wood'|'stucco'|'brick'|'concrete'|'metal'|'glass'|'shed';
const compliance={wood:.8,stucco:.48,brick:.32,concrete:.065,metal:.53,glass:1.7,shed:1.2};
export function wallDepth(material:Surface,dv:number){
 return Math.min(1,Math.max(0,dv-1)*compliance[material]/16);
}
export interface Scar extends Vec3 {material?:Surface;nx:number;nz:number;dv:number}
/** One blow to draw, or null for a wall that is whole again. */
export interface Blow extends Vec3 {nx:number;nz:number;depth:number;material:Surface}
type Stamp=(blow:Blow|null)=>void;
const live=new Map<LandThingPart,Readonly<Vec3>>();
const painters=new WeakMap<LandThingPart,Stamp>();
const hits:Scar[]=[];
import {rubble,scatter} from './scene-rubble';
export function clearWalls(){rubble.length=0;openings.length=0;hits.length=0;live.clear()}
/** Every wall is whole again: a new drive, or one taken up from a save. */
export function mendWalls(){
 rubble.length=0;
 if(!hits.length&&!openings.length)return;
 openings.length=0;hits.length=0;
 for(const receive of receivers.keys())receive(null);
 for(const part of live.keys())painters.get(part)?.(null);
}
export function bindWall(part:LandThingPart,paint:Stamp){
 painters.set(part,paint);
 const anchor=live.get(part);
 if(anchor)for(const h of hits)stamp(part,anchor,h);
 return ()=>{painters.delete(part);live.delete(part)};
}
/** The drawn wall at a place, if the part has one there: how far off it is, its own way and what it is made of. */
function wallOf(part:LandThingPart,a:Readonly<Vec3>,h:Readonly<Vec3&{nx:number;nz:number}>){
 if(part.small||part.fine||!part.walls)return;
 const x=h.x-a.x,y=h.y-a.y,z=h.z-a.z,p=part.positions;
 // Match the contacted vertical face, including wide walls whose corners are far away.
 for(const wall of part.walls){
  const j=wall.start,k=j/3*4;
  const nx=part.normals[k]/127,nz=part.normals[k+2]/127;
  if(nx*h.nx+nz*h.nz<.86)continue;
  const d=(x-p[j])*nx+(z-p[j+2])*nz;
  if(Math.abs(d)>.45)continue;
  let lo=Infinity,hi=-Infinity,bottom=Infinity,top=-Infinity;
  for(let i=j;i<j+12;i+=3){
   const u=(p[i]-x)*nz-(p[i+2]-z)*nx;
   lo=Math.min(lo,u);hi=Math.max(hi,u);bottom=Math.min(bottom,p[i+1]);top=Math.max(top,p[i+1]);
  }
  if(lo>0||hi<0||y<bottom||y>top||top-bottom<2)continue;
  return {x:x-d*nx,y,z:z-d*nz,nx,nz,material:wall.material};
 }
}
function stamp(part:LandThingPart,a:Readonly<Vec3>,h:Scar){
 const wall=wallOf(part,a,h);
 if(!wall)return;
 const material=h.material??=wall.material;
 const open=breach({...h,nx:wall.nx,nz:wall.nz},material);
 // Solid on every graphics level, also where nothing draws it.
 painters.get(part)?.({...wall,material,depth:wallDepth(material,h.dv)});
 return open;
}
/** What a farther house or a shed is made of where something touches it. */
export function materialAt(h:Readonly<Vec3&{nx:number;nz:number}>):Surface|undefined{
 for(const [part,a] of live)if(Math.abs(a.x-h.x)<2500&&Math.abs(a.z-h.z)<2500){const wall=wallOf(part,a,h);if(wall)return wall.material;}
}
/** A blow on a wall: kept for every tile that shows this wall, now or later. The hole, if it made one. */
export function strikeWall(p:Vec3,n:Vec3,dv:number,material?:Surface):Opening|undefined{
 if(dv<1.5||Math.abs(n.y)>.45)return;
 const h:Scar={x:p.x,y:p.y,z:p.z,nx:n.x,nz:n.z,dv,...(material?{material}:{})};
 hits.push(h);
 if(dv>4)scatter(p,n,material??"concrete",dv);
 let open=material&&breach(h,material);
 for(const [part,a] of live)if(Math.abs(a.x-p.x)<2500&&Math.abs(a.z-p.z)<2500)open=stamp(part,a,h)??open;
 return open;
}

import type {Opening} from './wall-cut';
const openings:Opening[]=[];
/** Told of each hole, and with null that all are gone. */
type Receiver=(o:Opening|null)=>void;
const receivers=new Map<Receiver,Readonly<Vec3>>();
function nearby(a:Readonly<Vec3>,b:Readonly<Vec3>){return Math.abs(a.x-b.x)<2800&&Math.abs(a.z-b.z)<2800}
export function onBreach(receive:Receiver,anchor:Readonly<Vec3>){
 receivers.set(receive,anchor);
 for(const o of openings)if(nearby(anchor,o))receive(o);
 return ()=>{receivers.delete(receive)};
}
/** How hard a wall is for the car: a stud wall or a shop window takes the blow over a metre and more, concrete not at all. */
const HARD:Record<Surface,number>={glass:.45,shed:.5,wood:.6,metal:.7,stucco:.75,brick:.9,concrete:1.1};
export const wallHardness=(material:Surface)=>HARD[material];
/** A place that gave way already doesn't give way again, but a dent can still break open. */
export function canCutAgain(prior:Readonly<{open?:boolean}>,open:boolean){return !prior.open&&open}
/** What a blow of this depth (wallDepth) does to a wall: a dent, or from a quarter on a hole as wide as the car and up to one and a half metres deep. */
export function hole(depth:number,material:Surface):Pick<Opening,'width'|'height'|'depth'|'open'>{
 const open=depth>.24,long=material==='wood'?1.25:material==='brick'?.75:1;
 return open?{width:.95+.75*depth,height:.8+.7*depth,depth:.3+1.2*depth,open}:{width:(.2+depth)*long,height:(.16+depth*.65)/long,depth:.38*depth,open};
}
/** Dents a wall or breaks it open, wherever it is loaded. The hole, if this blow made one. */
export function breach(h:Scar,material:Surface):Opening|undefined{
 const depth=wallDepth(material,h.dv);
 if(depth<=0)return;
 const next=hole(depth,material);
 // Keep the original cut in the history. Replaying the same sequence of
 // cuts on a fresh tile reproduces the edges of the enlarged opening.
 for(let i=openings.length-1;i>=0;i--){
  const o=openings[i];
  if(o.nx*h.nx+o.nz*h.nz<.9||Math.hypot(o.x-h.x,o.y-h.y,o.z-h.z)>=.6)continue;
  if(!canCutAgain(o,!!next.open))return;
  break;
 }
 const cut={...h,...next};
 openings.push(cut);
 for(const [receive,anchor] of receivers)if(nearby(anchor,h))receive(cut);
 return cut.open?cut:undefined;
}

import type {FacadeMesh} from './facade-mesh';
import {CLAD,OPENING} from './facade-layers';
export function facing(clad:number,opening:number):Surface{
 if(opening>=OPENING.shop&&opening<=OPENING.curtain)return 'glass';
 if(opening===OPENING.barnDoor)return 'shed';
 if(clad===CLAD.brick)return 'brick';
 if(clad===CLAD.concrete)return 'concrete';
 if(clad===CLAD.metal||clad===CLAD.seam)return 'metal';
 if(clad===CLAD.board||clad===CLAD.siding)return 'wood';
 return 'stucco';
}
export function cladding(parts:readonly FacadeMesh[],anchor:Readonly<Vec3>,point:Vec3,n:Vec3):Surface{
 const x=point.x-anchor.x,y=point.y-anchor.y,z=point.z-anchor.z;
 let best=.55,result:Surface='stucco';
 for(const part of parts){
  if(part.detail)continue;
  const p=part.positions;
  for(let i=0;i+11<p.length;i+=12){
   const j=i/3*4,nx=part.normals[j]/127,nz=part.normals[j+2]/127;
   if(Math.abs(nx*n.x+nz*n.z)<.84)continue;
   const d=Math.abs((x-p[i])*nx+(z-p[i+2])*nz);
   if(d>=best)continue;
   let l=Infinity,r=-Infinity,b=Infinity,t=-Infinity;
   for(let k=i;k<i+12;k+=3){
    const u=(p[k]-x)*nz-(p[k+2]-z)*nx;
    l=Math.min(l,u);r=Math.max(r,u);b=Math.min(b,p[k+1]);t=Math.max(t,p[k+1]);
   }
   if(l>0||r<0||b>y||t<y)continue;
   best=d;result=facing(part.codes[j],part.codes[j+1]);
  }
 }
 return result;
}
export const wallHistory=()=>hits.slice();
