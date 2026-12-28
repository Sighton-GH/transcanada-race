import {cutWall} from '../world/wall-cut';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import {canCutAgain,bindWall,hole} from '../world/roadside-damage';
import type {LandThingPart} from '../world/land-things';
const expanded=new WeakMap<Mesh,{positions:Float32Array;normals:Int8Array}>();
export function postBuffers(mesh:Mesh,part:LandThingPart){
 const buffers=expanded.get(mesh);
 if(!buffers)return part;
 buffers.positions.set(part.positions);
 buffers.normals.set(part.normals);
 return buffers;
}
export function wallScars(parent:Mesh,part:LandThingPart){
 if(part.small||part.fine)return;
 let wallPositions=part.positions,indices0:Uint16Array|Uint32Array=part.indices;
 let colours=part.colours,normals0=part.normals,coords=part.coords;
 const patches:{x:number;y:number;z:number;nx:number;nz:number;open?:boolean;mark?:Mesh}[]=[];
 const upload=()=>{
  const engine=parent.getScene().getEngine();
  parent.setVerticesData('position',wallPositions,!!part.posts);
  parent.setVerticesBuffer(new VertexBuffer(engine,normals0,'normal',{updatable:!!part.posts,size:4,normalized:true,type:VertexBuffer.BYTE}));
  parent.setVerticesBuffer(new VertexBuffer(engine,colours,'thingColour',{size:4,normalized:true,type:VertexBuffer.UNSIGNED_BYTE}));
  parent.setVerticesData('thingCoords',coords,false,4);
  parent.setIndices(indices0,wallPositions.length/3);
 };
 const release=bindWall(part,blow=>{
  if(!blow){
   for(const patch of patches)patch.mark?.dispose();
   patches.length=0;wallPositions=part.positions;indices0=part.indices;colours=part.colours;normals0=part.normals;coords=part.coords;expanded.delete(parent);upload();
   return;
  }
  const {x,y,z,nx,nz,depth:d,material}=blow;
  const cut=hole(d,material),open=!!cut.open;
  for(let i=patches.length-1;i>=0;i--){
    const prior=patches[i];
    if(prior.nx*nx+prior.nz*nz<.9||Math.hypot(prior.x-x,prior.y-y,prior.z-z)>=.6)continue;
    if(!canCutAgain(prior,open))return;
    prior.mark?.dispose();
    break;
  }
  const patch={x,y,z,nx,nz,open,mark:undefined as Mesh|undefined};
  patches.push(patch);
  {
   const result=cutWall(wallPositions,indices0,{x:0,y:0,z:0},{x,y,z,nx,nz,...cut},[normals0,colours,coords],
     part.posts?.length?i=>part.posts!.some(post=>i*3>=post.start&&i*3<post.end):undefined);
   if(result){
    const first=wallPositions.length;
    wallPositions=result.points;indices0=result.faces;normals0=Int8Array.from(result.extra[0]);colours=Uint8Array.from(result.extra[1]);coords=result.extra[2];
    for(let i=first;i<wallPositions.length;i+=3){
      if((wallPositions[i]-x)*nx+(wallPositions[i+2]-z)*nz<-.04){
        const j=i/3*4;
        for(let k=j;k<j+3;k++)colours[k]*=open?.06:.3;
      }
    }
    if(part.posts)expanded.set(parent,{positions:wallPositions,normals:normals0});
    upload();
    // Keep a separate fracture edge around the cut.
   }
  }
  const mesh=new Mesh('wall fracture',parent.getScene()),data=new VertexData();
  patch.mark=mesh;mesh.parent=parent;mesh.isPickable=false;
  const positions:number[]=[],indices:number[]=[],colors:number[]=[];
  const radius=.16+d*.86;
  function vertex(u:number,v:number,depth:number,shade:number){
   positions.push(x+nz*u+nx*depth,y+v,z-nx*u+nz*depth);
   colors.push(shade,shade*.86,shade*.73,1);
  }
  function strip(a:number,b:number,u:number,v:number,w:number,shade:number,out=.035,end=out){
   const l=Math.hypot(u-a,v-b)||1,dx=w*(v-b)/l,dy=w*(a-u)/l,i=positions.length/3;
   vertex(a-dx,b-dy,out,shade);vertex(a+dx,b+dy,out,shade*.68);
   vertex(u+dx,v+dy,end,shade);vertex(u-dx,v-dy,end,shade*.82);
   indices.push(i,i+1,i+2,i,i+2,i+3,i+2,i+1,i,i+3,i+2,i);
  }
  if(open||material==='glass'){
   const w=cut.width/2,h=cut.height/2;
   if(open){
    strip(-w,-h,w,-h,.012,.14,0,-cut.depth);
    const i=positions.length/3;
    vertex(-w,-h,0,.19);vertex(w,-h,0,.19);vertex(w,-h,-cut.depth,.04);vertex(-w,-h,-cut.depth,.04);
    indices.push(i,i+1,i+2,i,i+2,i+3,i+2,i+1,i,i+3,i+2,i);
    strip(-w,0,w,0,h,.034,-cut.depth+.015);
   }
   for(const side of [-1,1]){
    const a=w*side;
    for(let i=0;i<12;i++){
     const b=h*(i/6-1),lip=side*(.035+.12*Math.abs(Math.sin(i*31+x)));
     switch(material){
      case 'brick':
       strip(a+(i%2)*.11*side,b,a-lip,b,h/13,.45,.06);break;
      case 'wood':case 'shed':
       strip(a,b,a-lip*1.6,b+.07*Math.cos(i),.029,.52,.04,.18);
       strip(a,b+.04,a-lip,b+.09,.038,.79,-.025,-.08);
       if(i===0)strip(a,-h,a-.15*side,h,.046,.29,-.04,.1);break;
      case 'metal':
       strip(a,b,a-lip*1.4,b+.08,.075,.37,.03,.3*Math.sin(i));break;
      case 'glass':case 'stucco':{
       const r=.12+.19*Math.abs(Math.sin(i*9)),up=.22*Math.sin(i*7);
       strip(a,b,a+r*side,b+up,.008,.04);strip(a+r*side,b+up,a+side*(r+.11),b+up*.53,.004,.08);
       if(material==='glass')strip(a+.12*side,b,a+.16*side,b+h/6,.005,.76);
       else strip(a,b,a-lip,b+.14,.007,.21);
       break;
      }
      case 'concrete':
       strip(a,b,a-lip,b+.03,.043,.35);
       if(i%4===0)strip(a,b,a-lip*2,b-.12,.014,.18,.04,.13);break;
     }
    }
   }
  }else{
  vertex(0,0,.012,.035);
  for(let i=0;i<16;i++){
   const a=i*Math.PI/8,r=radius*(.8+.2*Math.sin(i*57));
   const u=r*Math.cos(a),v=r*Math.sin(a)*(material==='wood'?.38:.73);
   vertex(u,v,.025+d*.06,.22);
   vertex(u*1.14,v*1.14,.009,.09);
   vertex(u*1.5,v*1.5,.009,.025);
   const b=1+i*3,c=1+(i+1)%16*3;
   indices.push(0,b,c,b,b+1,c,c,b+1,c+1,b+1,b+2,c+1);
  }
  }
  data.positions=positions;data.indices=indices;data.colors=colors;
  const normals:number[]=[];VertexData.ComputeNormals(positions,indices,normals);data.normals=normals;
  data.applyToMesh(mesh);
 });
 parent.onDisposeObservable.addOnce(release);
}
