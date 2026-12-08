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
 const triangle=(a:number,b:number,c:number,hint:Vector3)=>{const pa=Vector3.FromArray(positions,a*3),pb=Vector3.FromArray(positions,b*3),pc=Vector3.FromArray(positions,c*3);if(Vector3.Dot(Vector3.Cross(pc.subtract(pa),pb.subtract(pa)),hint)<0)indices.push(a,c,b);else indices.push(a,b,c);};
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
export function bodySurface(def:VehicleDefinition,design:CarDesign,detailed:boolean):SurfaceData{
 const subdivisions=detailed?80:38,radius=wheelArchRadius(def),cabBack=design.cabinBack*def.lengthM,cabFront=design.cabinFront*def.lengthM;
 const zs=[...new Set([...Array.from({length:subdivisions+1},(_,i)=>(i/subdivisions-.5)*def.lengthM),cabBack,cabFront,...axlePositions(def).flatMap(axle=>Array.from({length:21},(_,i)=>axle+Math.cos(i/20*Math.PI)*radius))])].filter(z=>Math.abs(z)<=def.lengthM*.5+1e-9).sort((a,b)=>a-b);
 // Leave room for the entire steered tyre envelope, including its rounded sidewall.
 const tyreHalf=.31*.5*1.035,steeredEnvelope=tyreHalf*Math.cos(def.maxSteerRad)+def.wheelRadiusM*Math.sin(def.maxSteerRad);
 const positions:number[]=[],indices:number[]=[],uvs:number[]=[],floorHalf=Math.min(def.widthM*.32,def.trackM*.5-steeredEnvelope-.035),stride=18,rings:number[][][]=[];
 for(const z of zs){const width=bodyWidthAt(def,design,z),deck=deckAt(def,design,z),opening=archHeightAt(def,z),shoulder=Math.max(deck+.055,opening+.06),fender=Math.max(deck+.035,opening+.075),inner=Math.min(floorHalf,width*.84);
  // The inner arch roof must also clear the raised fender skin. Keeping a low
  // deck interpolation here made a self-intersecting shell at full bump.
  const shoulderX=Math.max(width*.75,inner+(width-inner)*.45),innerTop=Math.max(deck+.025,opening+.045),shoulderTop=Math.max(deck+(fender-deck)*.72,opening+.065),crownX=Math.min(width*.28,inner*.5);
  const ring=[[0,deck],[-crownX,deck+.012],[-inner,innerTop],[-shoulderX,shoulderTop],[-width*.93,fender],[-width,shoulder],[-width*.998,opening],[-inner,opening],[-inner,.17],[0,.17],[inner,.17],[inner,opening],[width*.998,opening],[width,shoulder],[width*.93,fender],[shoulderX,shoulderTop],[inner,innerTop],[crownX,deck+.012]];rings.push(ring);
  for(let j=0;j<stride;j++){positions.push(ring[j]![0]!,ring[j]![1]!-def.cogHeightM,z);uvs.push(j/stride,z/def.lengthM+.5);}
 }
 for(let row=0;row<zs.length-1;row++)for(let j=0;j<stride;j++){if(zs[row]!>=cabBack-1e-8&&zs[row+1]!<=cabFront+1e-8&&(j<2||j>=16))continue;const a=row*stride+j,b=row*stride+(j+1)%stride,c=a+stride,d=b+stride;indices.push(a,b,c,b,d,c);}
 for(const end of [0,zs.length-1]){const cap=triangulateContour(rings[end]!);for(let i=0;i<cap.length;i+=3){const a=end*stride+cap[i]!,b=end*stride+cap[i+1]!,c=end*stride+cap[i+2]!;if(end)indices.push(a,b,c);else indices.push(a,c,b);}}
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

