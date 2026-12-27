import {FACE, type LandThings, type LandThingPart} from './land-things';
import type {Vec3} from './geodesy';
import type {Fall} from './tree-fall';

/** Offsets into the final tile buffer. These survive section-frame rotations
 * and worker transfer, unlike a second set of world-space positions. */
export interface PostRange {start:number;end:number;lamp?:number;board?:boolean}
export const redrawPosts=new WeakMap<LandThingPart,()=>void>();
export const postBends=new WeakMap<object,(fall?:Fall)=>void>();
export function roadsidePosts(things:LandThings,anchor:Readonly<Vec3>){
  if(trials.walls!=="now")for(const part of things.parts){if(part.small||part.fine)continue;live.set(part,anchor);for(const hit of hits)stamp(part,anchor,hit);}
  return things.parts.flatMap(part=>(part.posts??[]).map(({start,end,lamp,board})=>{
    const a=part.positions;
    // Opposite bottom corners of a board box, after all tile transforms.
    const other=board?start+24:start;
    const x=(a[start]!+a[other]!)/2,y=(a[start+1]!+a[other+1]!)/2+(board?.6:.25),z=(a[start+2]!+a[other+2]!)/2;
    let height=0;
    for(let j=start+1;j<end;j+=3)height=Math.max(height,a[j]!-y);
    let original:Float32Array|undefined, tangents:Int8Array|undefined;
    const head=lamp===undefined?undefined:things.lamps.slice(lamp,lamp+3);
    const bend=(fall?:Fall)=>{
      original??=a.slice(start,end);
      const c=Math.cos(fall?.angle??0),s=Math.sin(fall?.angle??0);
      const move=(to:Float32Array,j:number,from:Float32Array,i:number)=>{
        const h=from[i+1]!-y;
        to[j]=from[i]!+h*s*(fall?.dx??0);
        to[j+1]=y+h*c;
        to[j+2]=from[i+2]!+h*s*(fall?.dz??0);
      };
      for(let j=start;j<end;j+=3)move(a,j,original,j-start);
      // The line shader expands each endpoint pair along a screen-space
      // perpendicular. Its packed direction has to follow the bent pole.
      if(!board && fall){
        tangents??=part.normals.slice(start/3*4,end/3*4);
        for(let j=start;j+11<end;j+=12){
          const k=j/3*4;
          if(part.colours[k+3]!==FACE.line)continue;
          const dx=a[j+6]!-a[j]!,dy=a[j+7]!-a[j+1]!,dz=a[j+8]!-a[j+2]!;
          const scale=127/(Math.hypot(dx,dy,dz)||1);
          for(let i=k;i<k+16;i+=4){
            part.normals[i]=Math.round(dx*scale);
            part.normals[i+1]=Math.round(dy*scale);
            part.normals[i+2]=Math.round(dz*scale);
          }
        }
      }else if(tangents){
        part.normals.set(tangents,start/3*4);
        tangents=undefined;
      }
      if(head&&lamp!==undefined)move(things.lamps,lamp,head,0);
      redrawPosts.get(part)?.();
      if(!fall)original=undefined;
    };
    const post={board,x:x+anchor.x,y:y+anchor.y,z:z+anchor.z,radiusM:head?.12:board?.085:.055,heightM:Math.min(6,height),fullHeightM:height,speciesIndex:0};
    postBends.set(post,bend);
    return post;
  }));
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

import {trials} from '../trials/pack-2';
export type Surface='wood'|'stucco'|'brick'|'concrete'|'metal'|'glass'|'shed';
const compliance={wood:.8,stucco:.48,brick:.32,concrete:.065,metal:.53,glass:1.7,shed:1.2};
export function wallDepth(material:Surface,dv:number){
 return Math.min(1,Math.max(0,dv-1)*compliance[material]/16);
}
interface Scar extends Vec3 {material?:Surface;nx:number;nz:number;dv:number}
type Stamp=(x:number,y:number,z:number,nx:number,nz:number,d:number,kind:Surface)=>void;
const live=new Map<LandThingPart,Readonly<Vec3>>();
const painters=new WeakMap<LandThingPart,Stamp>();
const hits:Scar[]=[];
export function clearWalls(){openings.length=0;hits.length=0;live.clear()}
export function bindWall(part:LandThingPart,paint:Stamp){
 painters.set(part,paint);
 const anchor=live.get(part);
 if(anchor)for(const h of hits)stamp(part,anchor,h);
 return ()=>{painters.delete(part);live.delete(part)};
}
function stamp(part:LandThingPart,a:Readonly<Vec3>,h:Scar){
 const draw=painters.get(part);
 if(!draw||part.small||part.fine)return;
 const x=h.x-a.x,y=h.y-a.y,z=h.z-a.z,p=part.positions;
 // Match the contacted vertical face, including wide walls whose corners are far away.
 if(!part.walls)return;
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
  const material=h.material??=wall.material;
  breach({...h,nx,nz},material);
  draw(x-d*nx,y,z-d*nz,nx,nz,wallDepth(material,h.dv),material);
  break;
 }
}
export function strikeWall(p:Vec3,n:Vec3,dv:number,material?:Surface){
 if(trials.walls==='now'||dv<1.5||Math.abs(n.y)>.45)return;
 const h:Scar={...p,nx:n.x,nz:n.z,dv,material};
 hits.push(h);
 for(const [part,a] of live)if(Math.abs(a.x-p.x)<2500&&Math.abs(a.z-p.z)<2500)stamp(part,a,h);
}

import type {Opening} from './wall-cut';
const openings:Opening[]=[];
type Receiver=(o:Opening)=>void;
const receivers=new Map<Receiver,Readonly<Vec3>>();
function nearby(a:Readonly<Vec3>,b:Readonly<Vec3>){return Math.abs(a.x-b.x)<2800&&Math.abs(a.z-b.z)<2800}
export function onBreach(receive:Receiver,anchor:Readonly<Vec3>){
 receivers.set(receive,anchor);
 for(const o of openings)if(nearby(anchor,o))receive(o);
 return ()=>{receivers.delete(receive)};
}
export function canCutAgain(priorDepth:number,open:boolean){
 return priorDepth>0&&open;
}
export function breach(h:Scar,material:Surface){
 const depth=wallDepth(material,h.dv);
 if(depth<=0)return;
 const open=trials.walls==='b'&&depth>.24;
 // Keep the original cut in the history. Replaying the same sequence of
 // cuts on a fresh tile reproduces the edges of the enlarged opening.
 for(let i=openings.length-1;i>=0;i--){
  const o=openings[i];
  if(o.nx*h.nx+o.nz*h.nz<.9||Math.hypot(o.x-h.x,o.y-h.y,o.z-h.z)>=.6)continue;
  if(!canCutAgain(o.depth,open))return;
  break;
 }
 const old=material==="wood"?1.25:material==="brick"?.75:1;
 const hole={...h,width:open?1.4+depth:(.2+depth)*old,height:open?1.6+depth:(.16+depth*.65)/old,depth:open?0:.38*depth};
 openings.push(hole);
 for(const [receive,anchor] of receivers)if(nearby(anchor,h))receive(hole);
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
