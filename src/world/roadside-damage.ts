import type {LandThings, LandThingPart} from './land-things';
import type {Vec3} from './geodesy';
import type {Fall} from './tree-fall';

/** Offsets into the final tile buffer. These survive section-frame rotations
 * and worker transfer, unlike a second set of world-space positions. */
export interface PostRange {start:number;end:number;lamp?:number;board?:boolean;/** A wooden pole, by its name in the line plan (line-plan.ts). */pole?:string}
export const redrawPosts=new WeakMap<LandThingPart,()=>void>();
export const postBends=new WeakMap<object,(fall?:Fall)=>void>();
export function roadsidePosts(things:LandThings,anchor:Readonly<Vec3>){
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
