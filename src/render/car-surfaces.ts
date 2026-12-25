import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import type {Scene} from '@babylonjs/core/scene';
import {visualIndices} from './mesh-geometry';
export interface SurfaceData{positions:number[];indices:number[];uvs:number[];}
export function surfaceMesh(scene:Scene,name:string,data:SurfaceData,updatable=false):Mesh{const mesh=new Mesh(name,scene),vertex=new VertexData(),normals:number[]=[];vertex.positions=data.positions;vertex.indices=data.indices;vertex.uvs=data.uvs;VertexData.ComputeNormals(data.positions,data.indices,normals);vertex.normals=normals;vertex.applyToMesh(mesh,updatable);return mesh;}
export function joinSurfaces(surfaces:readonly SurfaceData[]):SurfaceData{const output:SurfaceData={positions:[],indices:[],uvs:[]};for(const data of surfaces){const offset=output.positions.length/3;output.positions.push(...data.positions);output.indices.push(...data.indices.map(index=>index+offset));output.uvs.push(...data.uvs);}return output;}
/** Orient each real surface cell using its explicit outward direction. */
export function gridSurface(rows:number,columns:number,point:(u:number,v:number)=>Vector3,outward:(u:number,v:number)=>Vector3):SurfaceData {
 const positions:number[]=[],indices:number[]=[],uvs:number[]=[];
 for(let r=0;r<=rows;r++)for(let c=0;c<=columns;c++){const u=c/columns,v=r/rows,p=point(u,v);positions.push(p.x,p.y,p.z);uvs.push(u,v);}
 const triangle=(a:number,b:number,c:number,hint:Vector3)=>{const pa=Vector3.FromArray(positions,a*3),pb=Vector3.FromArray(positions,b*3),pc=Vector3.FromArray(positions,c*3),normal=Vector3.Cross(pc.subtract(pa),pb.subtract(pa));if(normal.lengthSquared()<1e-18)return;if(Vector3.Dot(normal,hint)<0)indices.push(a,c,b);else indices.push(a,b,c);};
 for(let r=0;r<rows;r++)for(let c=0;c<columns;c++){const a=r*(columns+1)+c,b=a+1,d=a+columns+1,e=d+1,hint=outward((c+.5)/columns,(r+.5)/rows);triangle(a,b,d,hint);triangle(b,e,d,hint);}return{positions,indices,uvs};
}
/** Ear clipping respects the concave sill/cavity contour; a centroid fan does not. */
export function triangulateContour(points:readonly (readonly number[])[]):number[]{
 const cross=(a:readonly number[],b:readonly number[],c:readonly number[])=>((b[0]!-a[0]!)*(c[1]!-a[1]!)-(b[1]!-a[1]!)*(c[0]!-a[0]!));
 const area=points.reduce((sum,a,i)=>{const b=points[(i+1)%points.length]!;return sum+a[0]!*b[1]!-a[1]!*b[0]!;},0),remaining=points.map((_,i)=>i),triangles:number[]=[];if(area<0)remaining.reverse();
 let attempts=0;while(remaining.length>3){let clipped=false;for(let i=0;i<remaining.length;i++){const a=remaining[(i+remaining.length-1)%remaining.length]!,b=remaining[i]!,c=remaining[(i+1)%remaining.length]!,pa=points[a]!,pb=points[b]!,pc=points[c]!;if(cross(pa,pb,pc)<=1e-12)continue;
   if(remaining.some(index=>index!==a&&index!==b&&index!==c&&cross(pa,pb,points[index]!)>=-1e-12&&cross(pb,pc,points[index]!)>=-1e-12&&cross(pc,pa,points[index]!)>=-1e-12))continue;
   triangles.push(a,b,c);remaining.splice(i,1);clipped=true;break;}
  if(!clipped||++attempts>points.length*points.length)throw new Error('Invalid authored body contour');
 }triangles.push(...remaining);return triangles;
}
export function tyreSurface(radius:number,width:number,segments:number,grade:0|1|2=2):SurfaceData{
 const half=width*.5,side=(k:number)=>grade===2?[[k*half*.88,.745],[k*half*.985,.775],[k*half*1.035,.86],[k*half*1.0,.925],[k*half*.93,.972],[k*half*.66,1],[k*half*.41,1],[k*half*.38,.986],[k*half*.34,1]]:grade===1?[[k*half*.88,.745],[k*half*1.035,.86],[k*half*.95,.965],[k*half*.70,1]]:[[k*half*.9,.745],[k*half*1.03,.88],[k*half*.75,1]],profile=[...side(-1),...side(1).reverse()] as [number,number][],positions:number[]=[],indices:number[]=[],uvs:number[]=[],stride=profile.length;
 for(let i=0;i<=segments;i++){const angle=i/segments*Math.PI*2;for(let j=0;j<stride;j++){positions.push(profile[j]![0]!,Math.cos(angle)*radius*profile[j]![1]!,Math.sin(angle)*radius*profile[j]![1]!);uvs.push(i/segments,j/(stride-1));}}
 for(let i=0;i<segments;i++)for(let j=0;j<stride;j++){const a=i*stride+j,b=i*stride+(j+1)%stride,c=a+stride,d=b+stride;indices.push(a,c,b,b,c,d);}return{positions,indices:visualIndices(indices),uvs};
}
export function annulusSurface(inner:number,outer:number,depth:number,segments:number):SurfaceData{
 const positions:number[]=[],indices:number[]=[],uvs:number[]=[],ring=[[depth*.5,inner],[depth*.5,outer],[-depth*.5,outer],[-depth*.5,inner]];
 for(let i=0;i<=segments;i++){const a=i/segments*2*Math.PI;for(let j=0;j<4;j++){positions.push(ring[j]![0]!,Math.cos(a)*ring[j]![1]!,Math.sin(a)*ring[j]![1]!);uvs.push(i/segments,j/3);}}
 for(let i=0;i<segments;i++)for(let j=0;j<4;j++){const a=i*4+j,b=i*4+(j+1)%4,c=a+4,d=b+4;indices.push(a,b,c,b,d,c);}return{positions,indices:visualIndices(indices),uvs};
}
