import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import type {Scene} from '@babylonjs/core/scene';
import type {VehicleDefinition} from '../vehicles';
import {visualIndices} from './mesh-geometry';
import {archHeightAt,axlePositions,bodyWidthAt,deckAt,wheelArchRadius} from './car-design';
import type {CarDesign} from './car-design';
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
/** Cross-section shared by the actual body and details that must sit on its skin. */
function bodySection(def:VehicleDefinition,design:CarDesign,z:number):number[][]{
 const tyreHalf=.31*.5*1.035,steeredEnvelope=tyreHalf*Math.cos(def.maxSteerRad)+def.wheelRadiusM*Math.sin(def.maxSteerRad);
 const width=bodyWidthAt(def,design,z),deck=deckAt(def,design,z),opening=archHeightAt(def,z),shoulder=Math.max(deck+.035,opening+.04),fender=Math.max(deck+.025,opening+.045),inner=Math.min(def.widthM*.32,def.trackM*.5-steeredEnvelope-.035,width*.84);
 // Maintain the entire steering/bump envelope below a coherent painted shell.
 const shoulderX=Math.max(width*.75,inner+(width-inner)*.45),innerTop=Math.max(deck+.018,opening+.025),shoulderTop=Math.max(deck+(fender-deck)*.72,opening+.035),crownX=Math.min(width*.28,inner*.5);
 return[[0,deck],[-crownX,deck+.012],[-inner,innerTop],[-shoulderX,shoulderTop],[-width*.93,fender],[-width,shoulder],[-width*.998,opening],[-inner,opening],[-inner,.17],[0,.17],[inner,.17],[inner,opening],[width*.998,opening],[width,shoulder],[width*.93,fender],[shoulderX,shoulderTop],[inner,innerTop],[crownX,deck+.012]];
}
/** Ground-relative height of the actual upper loft section, in metres. */
export function bodyTopAt(def:VehicleDefinition,design:CarDesign,x:number,z:number):number{
 const ring=bodySection(def,design,z),top=[ring[0]!,ring[17]!,ring[16]!,ring[15]!,ring[14]!,ring[13]!],distance=Math.abs(x);
 for(let i=0;i<top.length-1;i++){const a=top[i]!,b=top[i+1]!;if(distance<=b[0]!)return a[1]!+(b[1]!-a[1]!)*Math.max(0,(distance-a[0]!)/(b[0]!-a[0]!));}
 return top.at(-1)![1]!;
}
/** Soft original nose/tail plan radius; the centre still reaches full length. */
export function bodyZAt(def:VehicleDefinition,design:CarDesign,x:number,z:number):number{
 const t=Math.max(0,Math.min(1,(Math.abs(z)/def.lengthM-.42)/.08)),blend=t*t*(3-2*t),ratio=Math.min(1,Math.abs(x)/bodyWidthAt(def,design,z));return z-Math.sign(z)*.105*ratio**4*blend;
}
export function bodySurface(def:VehicleDefinition,design:CarDesign,detailed:boolean):SurfaceData{
 const subdivisions=detailed?80:38,radius=wheelArchRadius(def),cabBack=design.cabinBack*def.lengthM,cabFront=design.cabinFront*def.lengthM;
 const zs=[...new Set([...Array.from({length:subdivisions+1},(_,i)=>(i/subdivisions-.5)*def.lengthM),cabBack,cabFront,...axlePositions(def).flatMap(axle=>Array.from({length:21},(_,i)=>axle+Math.cos(i/20*Math.PI)*radius))])].filter(z=>Math.abs(z)<=def.lengthM*.5+1e-9).sort((a,b)=>a-b);
 const positions:number[]=[],indices:number[]=[],uvs:number[]=[],stride=18,rings:number[][][]=[];
 for(const z of zs){const ring=bodySection(def,design,z);rings.push(ring);for(let j=0;j<stride;j++){positions.push(ring[j]![0]!,ring[j]![1]!-def.cogHeightM,bodyZAt(def,design,ring[j]![0]!,z));uvs.push(j/stride,z/def.lengthM+.5);}}
 for(let row=0;row<zs.length-1;row++)for(let j=0;j<stride;j++){if(zs[row]!>=cabBack-1e-8&&zs[row+1]!<=cabFront+1e-8&&(j<2||j>=16))continue;const a=row*stride+j,b=row*stride+(j+1)%stride,c=a+stride,d=b+stride;indices.push(a,b,c,b,d,c);}
 // Each end contour is x-monotone. Vertical strips follow its exact upper
 // and lower edges, and sample the curved depth without skinny fan triangles.
 for(const end of [0,zs.length-1]){const ring=rings[end]!,minX=Math.min(...ring.map(p=>p[0]!)),maxX=Math.max(...ring.map(p=>p[0]!)),divisions=Math.ceil((maxX-minX)/.035),xs=[...new Set([...ring.map(p=>p[0]!),...Array.from({length:divisions+1},(_,i)=>minX+(maxX-minX)*i/divisions)])].sort((a,b)=>a-b),vertices=new Map<string,number>();
  const capVertex=(x:number,y:number)=>{const key=x.toFixed(10)+':'+y.toFixed(10),existing=vertices.get(key);if(existing!==undefined)return existing;const index=positions.length/3;positions.push(x,y-def.cogHeightM,bodyZAt(def,design,x,zs[end]!));uvs.push(.5+x/def.widthM,end?1:0);vertices.set(key,index);return index;};
  const triangle=(a:number,b:number,c:number)=>{const ax=positions[a*3]!,ay=positions[a*3+1]!,cross=(positions[b*3]!-ax)*(positions[c*3+1]!-ay)-(positions[b*3+1]!-ay)*(positions[c*3]!-ax);if(cross<1e-15)return;if(end)indices.push(a,b,c);else indices.push(a,c,b);};
  for(let j=0;j<xs.length-1;j++){const left=xs[j]!,right=xs[j+1]!;if(right-left<1e-10)continue;const middle=(left+right)*.5,edges=ring.flatMap((a,i)=>{const b=ring[(i+1)%ring.length]!;if(middle<=Math.min(a[0]!,b[0]!)||middle>=Math.max(a[0]!,b[0]!))return[];return[(x:number)=>a[1]!+(b[1]!-a[1]!)*(x-a[0]!)/(b[0]!-a[0]!)];}).sort((a,b)=>a(middle)-b(middle));if(edges.length!==2)throw new Error('Body end contour is not vertically monotone');
   const lower=edges[0]!,upper=edges[1]!,a=capVertex(left,lower(left)),b=capVertex(right,lower(right)),c=capVertex(right,upper(right)),d=capVertex(left,upper(left));triangle(a,b,c);triangle(a,c,d);
  }
 }
 return{positions,indices:visualIndices(indices),uvs};
}
export function tyreSurface(radius:number,width:number,segments:number):SurfaceData{
 const half=width*.5,profile=[[-half*.86,.72],[-half,.78],[-half*1.035,.88],[-half*.96,.96],[-half*.72,1],[-half*.40,1],[-half*.34,.992],[-half*.26,1],[half*.26,1],[half*.34,.992],[half*.40,1],[half*.72,1],[half*.96,.96],[half*1.035,.88],[half,.78],[half*.86,.72]],positions:number[]=[],indices:number[]=[],uvs:number[]=[],stride=profile.length;
 for(let i=0;i<=segments;i++){const angle=i/segments*Math.PI*2;for(let j=0;j<stride;j++){positions.push(profile[j]![0]!,Math.cos(angle)*radius*profile[j]![1]!,Math.sin(angle)*radius*profile[j]![1]!);uvs.push(i/segments,j/(stride-1));}}
 for(let i=0;i<segments;i++)for(let j=0;j<stride;j++){const a=i*stride+j,b=i*stride+(j+1)%stride,c=a+stride,d=b+stride;indices.push(a,c,b,b,c,d);}return{positions,indices:visualIndices(indices),uvs};
}
export function annulusSurface(inner:number,outer:number,depth:number,segments:number):SurfaceData{
 const positions:number[]=[],indices:number[]=[],uvs:number[]=[],ring=[[depth*.5,inner],[depth*.5,outer],[-depth*.5,outer],[-depth*.5,inner]];
 for(let i=0;i<=segments;i++){const a=i/segments*2*Math.PI;for(let j=0;j<4;j++){positions.push(ring[j]![0]!,Math.cos(a)*ring[j]![1]!,Math.sin(a)*ring[j]![1]!);uvs.push(i/segments,j/3);}}
 for(let i=0;i<segments;i++)for(let j=0;j<4;j++){const a=i*4+j,b=i*4+(j+1)%4,c=a+4,d=b+4;indices.push(a,b,c,b,d,c);}return{positions,indices:visualIndices(indices),uvs};
}
export function spokeSurface(radius:number,angle:number,sweep:number,side:number):SurfaceData{
 const positions:number[]=[],indices:number[]=[],uvs:number[]=[],steps=5;
 for(let i=0;i<=steps;i++){const t=i/steps,r=radius*(.18+.59*t),a=angle+sweep*t*t,width=radius*(.13-.075*t),x=side*(.155-.035*Math.sin(Math.PI*t));for(const [dx,da]of[[-.012,-1],[.012,-1],[.012,1],[-.012,1]]){const theta=a+da!*width/(r*2);positions.push(x+dx!,Math.cos(theta)*r,Math.sin(theta)*r);uvs.push(t,(da!+1)/2);}}
 for(let i=0;i<steps;i++)for(let j=0;j<4;j++){const a=i*4+j,b=i*4+(j+1)%4,c=a+4,d=b+4;indices.push(a,b,c,b,d,c);}indices.push(0,2,1,0,3,2,steps*4,steps*4+1,steps*4+2,steps*4,steps*4+2,steps*4+3);return{positions,indices:visualIndices(indices),uvs};
}

