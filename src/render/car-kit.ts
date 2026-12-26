import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {Scene} from '@babylonjs/core/scene';
import {gridSurface,type SurfaceData} from './car-surfaces';
import {SkinFinder,type Side} from './car-body';
import {lettering} from './line-letters';
import {visualIndices} from './mesh-geometry';

export type Place=readonly [number,number];
export const smoothNormals=(data:SurfaceData)=>{const normals:number[]=[];VertexData.ComputeNormals(data.positions,data.indices,normals);return normals;};
/** Rounded box: the edges catch the light as a real part's do. */
export function softBox(width:number,height:number,depth:number,round:number,steps=2):SurfaceData&{normals:number[]}{
 const half=[width/2,height/2,depth/2],r=Math.min(round,...half),positions:number[]=[],normals:number[]=[],uvs:number[]=[],indices:number[]=[];
 // Stops across a face: round, flat, round.
 const stops=(h:number)=>{const flat=h-r,out:number[]=[];for(let i=0;i<=steps;i++)out.push(-flat-r*Math.cos(i/steps*Math.PI/2));for(let i=0;i<=steps;i++)out.push(flat+r*Math.sin(i/steps*Math.PI/2));return out;};
 for(let axis=0;axis<3;axis++)for(const side of [-1,1]){
  const u=(axis+1)%3,v=(axis+2)%3,us=stops(half[u]!),vs=stops(half[v]!),start=positions.length/3;
  for(const a of us)for(const b of vs){
   const p=[0,0,0];p[axis]=side*half[axis]!;p[u]=a;p[v]=b;
   const core=p.map((x,k)=>Math.max(-half[k]!+r,Math.min(half[k]!-r,x))),d=p.map((x,k)=>x-core[k]!),length=Math.hypot(...d)||1,n=d.map(x=>x/length);
   positions.push(...core.map((c,k)=>c+n[k]!*r));normals.push(...n);uvs.push(0,0);
  }
  for(let i=0;i<us.length-1;i++)for(let j=0;j<vs.length-1;j++){const a=start+i*vs.length+j,b=a+1,c=a+vs.length,d=c+1;if(side>0)indices.push(a,c,b,b,c,d);else indices.push(a,b,c,b,d,c);}
 }
 return{positions,normals,uvs,indices:visualIndices(indices)};
}
/** Puts together the parts of one car: metres, heights from the ground. */
export class CarKit{
 readonly meshes:Mesh[]=[];readonly materials:PBRMaterial[]=[];private finder:SkinFinder|null=null;
 constructor(readonly scene:Scene,readonly root:TransformNode,readonly cog:number,/** 0 plain, 1 near, 2 fine. */readonly grade:0|1|2){}
 material(name:string,color:string,metallic=0,roughness=.5):PBRMaterial{const m=new PBRMaterial(name+'-'+this.root.uniqueId,this.scene);m.albedoColor=Color3.FromHexString(color);m.metallic=metallic;m.roughness=roughness;this.materials.push(m);return m;}
 /** From now on seams, lamps and letters are laid on this skin. */
 onSkin(data:SurfaceData):void{this.finder=new SkinFinder(data.positions,data.indices);}
 add(mesh:Mesh,m:PBRMaterial,parent:TransformNode=this.root):Mesh{mesh.material=m;mesh.parent=parent;mesh.receiveShadows=true;this.meshes.push(mesh);return mesh;}
 surface(name:string,data:SurfaceData&{normals?:number[]},m:PBRMaterial,parent:TransformNode=this.root,updatable=false):Mesh{
  const mesh=new Mesh(name,this.scene),vertex=new VertexData();vertex.positions=data.positions;vertex.indices=data.indices;vertex.uvs=data.uvs;vertex.normals=data.normals??smoothNormals(data);vertex.applyToMesh(mesh,updatable);return this.add(mesh,m,parent);
 }
 grid(name:string,m:PBRMaterial,rows:number,columns:number,point:(u:number,v:number)=>Vector3,outward:(u:number,v:number)=>Vector3,parent:TransformNode=this.root):Mesh{return this.surface(name,gridSurface(rows,columns,point,outward),m,parent);}
 local(x:number,y:number,z:number):Vector3{return new Vector3(x,y-this.cog,z);}
 /** A plain or rounded box, its corners finer when they are over 4 cm; `relative` leaves out the height of the centre of gravity, for parts on nodes of their own. */
 box(name:string,size:readonly [number,number,number],at:readonly [number,number,number],m:PBRMaterial,o:{parent?:TransformNode;relative?:boolean;round?:number;turn?:readonly [number,number,number]}={}):Mesh{
  const mesh=o.round&&this.grade>0?this.surface(name,softBox(...size,o.round,this.grade===2&&o.round>.04?2:1),m,o.parent):this.add(MeshBuilder.CreateBox(name,{width:size[0],height:size[1],depth:size[2]},this.scene),m,o.parent);
  mesh.position.set(at[0],at[1]-(o.relative||o.parent?0:this.cog),at[2]);if(o.turn)mesh.rotation.set(...o.turn);return mesh;
 }
 oval(name:string,size:readonly [number,number,number],at:readonly [number,number,number],m:PBRMaterial,o:{parent?:TransformNode;turn?:readonly [number,number,number];segments?:number}={}):Mesh{
  const mesh=this.add(MeshBuilder.CreateSphere(name,{diameter:1,segments:o.segments??[3,4,7][this.grade]!},this.scene),m,o.parent);mesh.scaling.set(...size);mesh.position.set(at[0],at[1]-(o.parent?0:this.cog),at[2]);if(o.turn)mesh.rotation.set(...o.turn);return mesh;
 }
 tube(name:string,path:Vector3[],radius:number,m:PBRMaterial,parent:TransformNode=this.root,sides=[4,5,8][this.grade]!):Mesh{return this.add(MeshBuilder.CreateTube(name,{path,radius,tessellation:sides,cap:Mesh.CAP_ALL},this.scene),m,parent);}
 cylinder(name:string,diameter:number,height:number,at:readonly [number,number,number],m:PBRMaterial,o:{parent?:TransformNode;turn?:readonly [number,number,number];sides?:number;top?:number}={}):Mesh{
  const mesh=this.add(MeshBuilder.CreateCylinder(name,{diameterBottom:diameter,diameterTop:o.top??diameter,height,tessellation:o.sides??[8,12,20][this.grade]!},this.scene),m,o.parent);mesh.position.set(at[0],at[1]-(o.parent?0:this.cog),at[2]);if(o.turn)mesh.rotation.set(...o.turn);return mesh;
 }
 /** A place on the skin seen from one side, `lift` metres off it, or nothing beside the car. */
 on(side:Side,a:number,b:number,lift=0):Vector3|null{
  const hit=this.finder!.find(side,a,side==='top'?b:b-this.cog);if(!hit)return null;const {position:p,normal:n}=hit;return new Vector3(p[0]+n[0]*lift,p[1]+n[1]*lift,p[2]+n[2]*lift);
 }
 /** Lays a sheet on the skin: `at` gives the place for u (first way) and v (second way); parts that would hang beside the car are left out. */
 patch(name:string,m:PBRMaterial,side:Side,columns:number,rows:number,at:(u:number,v:number)=>Place,lift=.003):Mesh|null{
  const positions:number[]=[],uvs:number[]=[],indices:number[]=[],found:boolean[]=[],n=columns+1;
  for(let r=0;r<=rows;r++)for(let c=0;c<=columns;c++){const [a,b]=at(c/columns,r/rows),p=this.on(side,a,b,lift);found.push(!!p);positions.push(p?.x??0,p?.y??0,p?.z??0);uvs.push(c/columns,r/rows);}
  const out=side==='front'?[0,0,1]:side==='rear'?[0,0,-1]:side==='top'?[0,1,0]:side==='right'?[1,0,0]:[-1,0,0];
  const face=(a:number,b:number,c:number)=>{if(!found[a]||!found[b]||!found[c])return;const v=(i:number)=>new Vector3(positions[i*3]!,positions[i*3+1]!,positions[i*3+2]!),A=v(a),normal=Vector3.Cross(v(c).subtract(A),v(b).subtract(A));if(normal.lengthSquared()<1e-16)return;if(normal.x*out[0]!+normal.y*out[1]!+normal.z*out[2]!<0)indices.push(a,c,b);else indices.push(a,b,c);};
  for(let r=0;r<rows;r++)for(let c=0;c<columns;c++){const a=r*n+c;face(a,a+1,a+n);face(a+1,a+n+1,a+n);}
  if(!indices.length)return null;
  // Only the corners that are used: one beside the car would pull the part's box to the middle.
  const used=new Map<number,number>(),p:number[]=[],t:number[]=[],order=indices.map(i=>{let k=used.get(i);if(k===undefined){k=used.size;used.set(i,k);p.push(positions[i*3]!,positions[i*3+1]!,positions[i*3+2]!);t.push(uvs[i*2]!,uvs[i*2+1]!);}return k;});
  return this.surface(name,{positions:p,uvs:t,indices:order},m);
 }
 /** Four corners (in the order of a walk round), filled; edges may bulge. */
 panel(name:string,m:PBRMaterial,side:Side,corners:readonly [Place,Place,Place,Place],lift=.003,columns=[3,6,12][this.grade]!,rows=[1,2,4][this.grade]!):Mesh|null{
  const [a,b,c,d]=corners;return this.patch(name,m,side,columns,rows,(u,v)=>{const x=(k:0|1)=>(a[k]*(1-u)+b[k]*u)*(1-v)+(d[k]*(1-u)+c[k]*u)*v;return[x(0),x(1)];},lift);
 }
 /** An oval or rounded-rectangle opening: `power` 2 is an ellipse, more is squarer. */
 opening(name:string,m:PBRMaterial,side:Side,centre:Place,width:number,height:number,power=4,lift=.004):Mesh|null{
  return this.patch(name,m,side,[8,14,24][this.grade]!,[2,2,4][this.grade]!,(u,v)=>{const x=2*u-1,half=height/2*(Math.max(0,1-Math.abs(x)**power))**(1/power);return[centre[0]+x*width/2,centre[1]+(2*v-1)*half];},lift);
 }
 /** A line along the skin as a round strip: lamp blades, rims. */
 wire(name:string,m:PBRMaterial,side:Side,path:readonly Place[],radius:number,lift=.006,steps=path.length>4?1:[2,4,7][this.grade]!):Mesh|null{
  const points:Vector3[]=[];for(let i=0;i<path.length-1;i++)for(let k=i?1:0;k<=steps;k++){const t=k/steps,a=path[i]!,b=path[i+1]!,p=this.on(side,a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,lift);if(p&&(!points.length||Vector3.DistanceSquared(points.at(-1)!,p)>1e-8))points.push(p);}
  return points.length>1?this.tube(name,points,radius,m,this.root,[3,3,5][this.grade]!):null;
 }
 /** A flat strip along a path on the skin: seams and pinstripes. */
 seam(name:string,m:PBRMaterial,side:Side,path:readonly Place[],width:number,lift=.0036,steps=[2,4,8][this.grade]!):void{
  for(let i=0;i<path.length-1;i++){const a=path[i]!,b=path[i+1]!,length=Math.hypot(b[0]-a[0],b[1]-a[1])||1,nx=-(b[1]-a[1])/length*width/2,ny=(b[0]-a[0])/length*width/2;this.patch(name,m,side,steps,1,(u,v)=>[a[0]+(b[0]-a[0])*u+nx*(2*v-1),a[1]+(b[1]-a[1])*u+ny*(2*v-1)],lift);}
 }
 /** Where a number plate stands at each end, by its lowest and highest corners in the car's own frame. */
 readonly plates=new Map<'front'|'rear',{from:Vector3;to:Vector3}>();
 /** A number plate: a flat panel that stands just off the skin behind it, with its letters. */
 numberPlate(side:'front'|'rear',word:string,centre:Place,m:{plate:PBRMaterial;ink:PBRMaterial;frame:PBRMaterial},width=.31,height=.085):void{
  const sign=side==='front'?1:-1;let z=-Infinity;for(const x of [-1,-.5,0,.5,1])for(const y of [-1,1]){const p=this.on(side,centre[0]+x*width/2,centre[1]+y*height/2);if(p)z=Math.max(z,p.z*sign);}if(!Number.isFinite(z))return;
  this.plates.set(side,{from:this.local(centre[0]-width/2,centre[1]-height/2,sign*z),to:this.local(centre[0]+width/2,centre[1]+height/2,sign*(z+.017))});
  this.box('plate-frame',[width+.014,height+.014,.012],[centre[0],centre[1],sign*(z+.0065)],m.frame);this.box('number-plate',[width,height,.004],[centre[0],centre[1],sign*(z+.014)],m.plate);
  this.plateLetters(side,word,[centre[0],centre[1],sign*(z+.017)],width,height,m.ink);
 }
 /** The letters of a plate that stands at a place of its own. */
 plateLetters(side:'front'|'rear',word:string,at:readonly [number,number,number],width:number,height:number,ink:PBRMaterial):void{
  if(this.grade===0)return;
  const sign=side==='front'?1:-1,{quads,width:wide}=lettering(word,height*.56,.17),flip=-sign,k=Math.min(1,width*.9/wide),positions:number[]=[],uvs:number[]=[],indices:number[]=[];
  for(const quad of quads){const start=positions.length/3;for(const [x,y] of quad){positions.push(at[0]+flip*(x-wide/2)*k,at[1]-this.cog+y-height*.28,at[2]);uvs.push(0,0);}const [a,b,c]=quad as [Place,Place,Place],turn=((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))*flip*sign<0;indices.push(...(turn?[0,1,2,0,2,3]:[0,2,1,0,3,2]).map(i=>start+i));}
  if(indices.length)this.surface('plate-letters',{positions,uvs,indices},ink);
 }
 /** A word on the skin, its middle at `centre`; seen from that side it reads the right way round. */
 word(name:string,m:PBRMaterial,side:Side,word:string,centre:Place,height:number,lift=.004,weight=.16):void{
  const {quads,width}=lettering(word,height,weight),positions:number[]=[],uvs:number[]=[],indices:number[]=[],out=side==='front'?[0,0,1]:side==='rear'?[0,0,-1]:side==='top'?[0,1,0]:side==='right'?[1,0,0]:[-1,0,0];
  // From the front and the right side of the car, its x and z run against the reading direction.
  const flip=side==='front'?-1:side==='rear'?1:side==='right'?1:side==='left'?-1:1;
  for(const quad of quads){
   const p=quad.map(([x,y])=>this.on(side,centre[0]+flip*(x-width/2),centre[1]+y-height/2,lift));if(p.some(q=>!q))continue;
   const start=positions.length/3;for(const q of p){positions.push(q!.x,q!.y,q!.z);uvs.push(0,0);}
   const n=Vector3.Cross(p[2]!.subtract(p[0]!),p[1]!.subtract(p[0]!)),ok=n.x*out[0]!+n.y*out[1]!+n.z*out[2]!>0;indices.push(...(ok?[0,1,2,0,2,3]:[0,2,1,0,3,2]).map(i=>start+i));
  }
  if(indices.length)this.surface(name,{positions,uvs,indices},m);
 }
}
