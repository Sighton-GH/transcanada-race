import type {Vec3} from '../vehicles';
export interface WallPiece {positions:ArrayLike<number>; indices:ArrayLike<number>;anchor:Readonly<Vec3>}
/** Join in route coordinates. Search adjacent buckets too so a rounding
 * boundary cannot split the same edge in two independently anchored tiles. */
export function weldWalls(pieces:Iterable<WallPiece>,origin:Readonly<Vec3>){
 const ids=new Map<string,number[]>(),points:number[]=[],faces:number[]=[];
 const seen=new Map<string,number>();
 const epsilon=.003;
 function vertex(x:number,y:number,z:number){
  const a=Math.floor(x/epsilon),b=Math.floor(y/epsilon),c=Math.floor(z/epsilon);
  x-=origin.x;y-=origin.y;z-=origin.z;
  for(let i=a-1;i<=a+1;i++)for(let j=b-1;j<=b+1;j++)for(let k=c-1;k<=c+1;k++){
   const bucket=ids.get(i+'/'+j+'/'+k);
   if(bucket)for(const id of bucket)
    if((points[id*3]-x)**2+(points[id*3+1]-y)**2+(points[id*3+2]-z)**2<=epsilon**2)return id;
  }
  const id=points.length/3,key=a+'/'+b+'/'+c;
  const bucket=ids.get(key);
  if(bucket)bucket.push(id);else ids.set(key,[id]);
  points.push(x,y,z);return id;
 }
 for(const {positions:p,indices,anchor} of pieces){
  const cache=new Map<number,number>();
  function get(i:number){
   const j=indices[i]*3,old=cache.get(j);
   if(old!==undefined)return old;
   const id=vertex(p[j]+anchor.x,p[j+1]+anchor.y,p[j+2]+anchor.z);
   cache.set(j,id);return id;
  }
  for(let i=0;i<indices.length;i+=3){
   const a=get(i),b=get(i+1),c=get(i+2);
   if(a===b||a===c||b===c)continue;
   const lo=Math.min(a,b,c),hi=Math.max(a,b,c),key=lo+'/'+(a+b+c-lo-hi)+'/'+hi;
   if(seen.has(key))continue;
   seen.set(key,faces.length);faces.push(a,b,c);
  }
 }
 return {points:Float32Array.from(points),faces:Uint32Array.from(faces)};
}
