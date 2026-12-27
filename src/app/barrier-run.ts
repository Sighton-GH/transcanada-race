import type {Vec3} from '../vehicles';
export interface WallPiece {positions:ArrayLike<number>; indices:ArrayLike<number>;anchor:Readonly<Vec3>}
/** Snap in route coordinates before subtracting the floating origin. Indexed
 * triangles from adjacent tiles then share vertices and internal-edge normals. */
export function weldWalls(pieces:Iterable<WallPiece>,origin:Readonly<Vec3>){
 const ids=new Map<string,number>(),points:number[]=[],faces:number[]=[];
 for(const {positions:p,indices,anchor:a} of pieces){
  for(let i=0;i<indices.length;i++){
   const j=indices[i]*3;
   const x=Math.round((p[j]+a.x)*500),y=Math.round((p[j+1]+a.y)*500),z=Math.round((p[j+2]+a.z)*500);
   const key=x+'/'+y+'/'+z;
   let id=ids.get(key);
   if(id===undefined){
    id=points.length/3;ids.set(key,id);
    points.push(x/500-origin.x,y/500-origin.y,z/500-origin.z);
   }
   faces.push(id);
   if(i%3===2){
    const k=faces.length-3;
    if(faces[k]===faces[k+1]||faces[k]===id||faces[k+1]===id)faces.length=k;
   }
  }
 }
 return {points:Float32Array.from(points),faces:Uint32Array.from(faces)};
}
