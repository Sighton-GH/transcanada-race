import {FACE, type LandThings, type LandThingPart} from './land-things';
import type {Vec3} from './geodesy';
import type {Fall} from './tree-fall';

/** Offsets into the final tile buffer. These survive section-frame rotations
 * and worker transfer, unlike a second set of world-space positions. */
export interface PostRange {start:number;end:number;lamp?:number;board?:boolean}
export const redrawPosts=new WeakMap<LandThingPart,()=>void>();
export const postBends=new WeakMap<object,(fall?:Fall)=>void>();
export function roadsidePosts(things:LandThings,anchor:Readonly<Vec3>){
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

/** Sign panels and their metal backing are separate batches on the same tile. */
export const signTiles=new WeakMap<object,Readonly<Vec3>>();
type Dent=(x:number,y:number,z:number,dx:number,dz:number)=>void;
const panels=new WeakMap<object,Set<Dent>>();
export function onSignHit(anchor:object,dent:Dent){
  let list=panels.get(anchor);if(!list)panels.set(anchor,list=new Set());
  list.add(dent);return ()=>list.delete(dent);
}
export function bendSign(collider:object,at:Vec3,velocity:Vec3){
  const base=signTiles.get(collider);if(!base)return;
  const scale=Math.min(.035,.7/Math.max(1,Math.hypot(velocity.x,velocity.z)));
  for(const dent of panels.get(base)??[])dent(at.x-base.x,at.y-base.y,at.z-base.z,velocity.x*scale,velocity.z*scale);
}
