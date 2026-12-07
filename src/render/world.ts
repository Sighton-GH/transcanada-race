import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {Vector3,Matrix,Quaternion} from '@babylonjs/core/Maths/math.vector';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {DynamicTexture} from '@babylonjs/core/Materials/Textures/dynamicTexture';
import type {Scene} from '@babylonjs/core/scene';
import type {WorldRoute} from '../world/route';
import type {TerrainGrid} from '../world/terrain';
import type {QualityProfile} from './quality';
export interface SurfaceMesh {positions:Float32Array;indices:Uint32Array;}
export interface WorldVisual {root:TransformNode;road:SurfaceMesh;terrain:SurfaceMesh;roadMesh:Mesh;water:Mesh;trees:Mesh[];setQuality:(profile:QualityProfile)=>number;update:(timeS:number,wetness:number,season:string)=>void;dispose:()=>void;}
function makeMesh(scene:Scene,name:string,positions:number[],indices:number[],uvs:number[],colors?:number[]):Mesh {
 const m=new Mesh(name,scene),d=new VertexData(),n:number[]=[];d.positions=positions;d.indices=indices;d.uvs=uvs;VertexData.ComputeNormals(positions,indices,n);d.normals=n;if(colors)d.colors=colors;d.applyToMesh(m);m.receiveShadows=true;return m;
}
function seedRandom(seed:number){return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};}
function texture(scene:Scene,name:string,base:[number,number,number],spread:number,size=256){const t=new DynamicTexture(name,{width:size,height:size},scene,true),ctx=t.getContext() as CanvasRenderingContext2D,im=ctx.createImageData(size,size),random=seedRandom(1845);for(let i=0;i<size*size;i++){const n=(random()-0.5)*spread;im.data[i*4]=base[0]+n;im.data[i*4+1]=base[1]+n;im.data[i*4+2]=base[2]+n;im.data[i*4+3]=255;}ctx.putImageData(im,0,0);t.update();t.uScale=24;t.vScale=24;t.anisotropicFilteringLevel=8;return t;}
export function buildWorld(scene:Scene,route:WorldRoute,terrainGrid:TerrainGrid,profile:QualityProfile):WorldVisual {
 const root=new TransformNode('source-geographic-world',scene),materials:(PBRMaterial|StandardMaterial)[]=[],textures:DynamicTexture[]=[],trees:Mesh[]=[];
 const asphalt=new PBRMaterial('asphalt',scene);asphalt.albedoColor=new Color3(0.4,0.42,0.43);asphalt.roughness=0.9;asphalt.metallic=0;asphalt.albedoTexture=texture(scene,'asphalt-grain',[115,118,121],34);(asphalt.albedoTexture as DynamicTexture).uScale=1;(asphalt.albedoTexture as DynamicTexture).vScale=1;materials.push(asphalt);textures.push(asphalt.albedoTexture as DynamicTexture);
 const ground=new PBRMaterial('coastal-earth',scene);ground.albedoColor=new Color3(0.56,0.62,0.44);ground.roughness=1;ground.metallic=0;ground.albedoTexture=texture(scene,'rock-and-grass',[116,126,99],70);materials.push(ground);textures.push(ground.albedoTexture as DynamicTexture);
 const shoulder=new PBRMaterial('gravel',scene);shoulder.albedoColor=new Color3(0.32,0.34,0.31);shoulder.roughness=1;shoulder.metallic=0;materials.push(shoulder);
 const white=new StandardMaterial('reflective-white',scene);white.diffuseColor=new Color3(0.83,0.85,0.8);white.emissiveColor=new Color3(0.04,0.04,0.035);white.specularColor=Color3.Black();materials.push(white);
 const yellow=new StandardMaterial('yellow-centreline',scene);yellow.diffuseColor=new Color3(0.91,0.66,0.16);yellow.specularColor=Color3.Black();materials.push(yellow);
 const samples=[];for(let s=0;s<route.length;s+=8)samples.push(route.sample(s));samples.push(route.sample(route.length));
 const rpos:number[]=[],ridx:number[]=[],ruv:number[]=[],spos:number[]=[],sidx:number[]=[],suv:number[]=[];
 for(let i=0;i<samples.length;i++){const p=samples[i]!,nx=Math.cos(p.heading),nz=-Math.sin(p.heading);for(const side of [-1,1]){rpos.push(p.x+nx*p.width/2*side,p.y+0.12,p.z+nz*p.width/2*side);ruv.push(side===-1?0:p.width/3,p.chainage/3);}
  // The embankment is a documented engineering reconstruction from the source DTM.
  for(const side of [-1,1]){const x=p.x+nx*(p.width/2+8)*side,z=p.z+nz*(p.width/2+8)*side;const outerY=p.structure==='bridge'?p.y-3:Math.min(p.y,terrainGrid.sampleHeight(x,z)??p.y);spos.push(x,outerY-0.12,z);suv.push(side===-1?0:1,p.chainage/4);}
  if(i>0){const a=(i-1)*2,b=a+1,c=i*2,d=c+1;ridx.push(a,c,b,b,c,d);sidx.push(a,c,b,b,c,d);}
 }
 const roadMesh=makeMesh(scene,'source-backed-road',rpos,ridx,ruv);roadMesh.parent=root;roadMesh.material=asphalt;
 const shoulders=makeMesh(scene,'road-shoulders',spos,sidx,suv);shoulders.parent=root;shoulders.material=shoulder;
 const terrainPos=[...terrainGrid.positions],tidx:number[]=[],tuv:number[]=[],colors:number[]=[];
 // Only near-route vertices are cut to keep the raster from piercing the source road surface.
 const spatial=new Map<string,typeof samples>();for(const p of samples){const key=`${Math.floor(p.x/160)},${Math.floor(p.z/160)}`;const bucket=spatial.get(key)??[];bucket.push(p);spatial.set(key,bucket);}
 for(let i=0;i<terrainPos.length;i+=3){const x=terrainPos[i]!,z=terrainPos[i+2]!,gx=Math.floor(x/160),gz=Math.floor(z/160);let nearest=Infinity,ry=terrainPos[i+1]!;
  for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++)for(const p of spatial.get(`${gx+dx},${gz+dz}`)??[]){const d=Math.hypot(x-p.x,z-p.z);if(d<nearest){nearest=d;ry=p.y;}}
  if(nearest<85){const a=Math.max(0,1-nearest/85);terrainPos[i+1]=Math.min(terrainPos[i+1]!,ry-0.6)*a+terrainPos[i+1]!*(1-a);}
  const h=terrainPos[i+1]!;const c=h>650?new Color3(0.50,0.52,0.48):h>270?new Color3(0.34,0.44,0.32):new Color3(0.41,0.48,0.31);colors.push(c.r,c.g,c.b,1);tuv.push(x/600,z/600);
 }
 for(let y=0;y<terrainGrid.rows-1;y++)for(let x=0;x<terrainGrid.columns-1;x++){const a=y*terrainGrid.columns+x,b=a+1,c=a+terrainGrid.columns,d=c+1;tidx.push(a,c,b,b,c,d);}
 const land=makeMesh(scene,'mrdem-terrain',terrainPos,tidx,tuv,colors);land.parent=root;land.material=ground;
 // Essential road markings have the same size and geometry on every quality preset.
 function ribbon(offset:(width:number)=>number,mat:StandardMaterial,dashed:boolean){const pos:number[]=[],idx:number[]=[],uv:number[]=[];for(let s=0;s<route.length;s+=dashed?12:8){const len=Math.min(dashed?4.5:8,route.length-s),a=route.sample(s),b=route.sample(s+len);const n=pos.length/3;for(const p of [a,b])for(const side of [-1,1]){const o=offset(p.width)+side*0.075;pos.push(p.x+Math.cos(p.heading)*o,p.y+0.135,p.z-Math.sin(p.heading)*o);uv.push(side,0);}idx.push(n,n+2,n+1,n+1,n+2,n+3);}const mesh=makeMesh(scene,'road-marking',pos,idx,uv);mesh.material=mat;mesh.parent=root;}
 ribbon(()=>-0.15,yellow,false);ribbon(()=>0.15,yellow,false);ribbon(w=>-w/2+0.3,white,false);ribbon(w=>w/2-0.3,white,false);if(samples.some(p=>p.width>11)){ribbon(w=>-w/4,white,true);ribbon(w=>w/4,white,true);}
 const wm=new PBRMaterial('moving-coastal-water',scene);wm.albedoColor=new Color3(0.09,0.24,0.29);wm.metallic=0.5;wm.roughness=0.19;wm.alpha=0.93;materials.push(wm);
 const water=MeshBuilder.CreateGround('Howe-Sound',{width:24000,height:24000,subdivisions:64,updatable:true},scene);water.position.set(0,terrainGrid.waterLevelLocal,0);water.parent=root;water.material=wm;water.receiveShadows=true;
 const waterPositions=water.getVerticesData('position')!,waterNormals=water.getVerticesData('normal')!;
 const ripple=new DynamicTexture('wind-driven-water-normal',{width:256,height:256},scene,true);textures.push(ripple);const rc=ripple.getContext() as CanvasRenderingContext2D,ri=rc.createImageData(256,256);
 for(let y=0;y<256;y++)for(let x=0;x<256;x++){const a=2*Math.PI*x/256,b=2*Math.PI*y/256,i=(y*256+x)*4;ri.data[i]=128+45*Math.cos(a*8+b*3)+18*Math.cos(a*21-b*5);ri.data[i+1]=128+38*Math.sin(b*11+a*2);ri.data[i+2]=240;ri.data[i+3]=255;}rc.putImageData(ri,0,0);ripple.update();ripple.uScale=500;ripple.vScale=500;wm.bumpTexture=ripple;
 const bark=new StandardMaterial('cedar-bark',scene);bark.diffuseColor=new Color3(0.23,0.20,0.15);bark.specularColor=Color3.Black();materials.push(bark);
 const leaves=new StandardMaterial('coastal-conifer-foliage',scene);leaves.diffuseColor=new Color3(0.34,0.49,0.31);leaves.specularColor=Color3.Black();leaves.backFaceCulling=false;materials.push(leaves);
 const leafTex=new DynamicTexture('original-procedural-cedar',{width:256,height:256},scene,true);textures.push(leafTex);leafTex.hasAlpha=true;const ctx=leafTex.getContext(),rand=seedRandom(481);ctx.clearRect(0,0,256,256);for(let i=0;i<2400;i++){const y=rand()*248,x=128+(rand()-.5)*(36+y*.65);const shade=35+Math.floor(rand()*45);ctx.strokeStyle=`rgba(${shade},${shade+20},${shade-7},.9)`;ctx.lineWidth=1.5+rand();ctx.beginPath();ctx.moveTo(128+(x-128)*0.64,y-10);ctx.lineTo(x,y);ctx.stroke();}leafTex.update();leaves.diffuseTexture=leafTex;leaves.useAlphaFromDiffuseTexture=true;leaves.transparencyMode=1;
 const foliage=MeshBuilder.CreatePlane('forest-foliage',{width:10,height:21},scene);foliage.material=leaves;foliage.parent=root;foliage.isPickable=false;foliage.alwaysSelectAsActiveMesh=true;
 const trunk=MeshBuilder.CreateCylinder('forest-trunks',{height:20,diameterTop:0.15,diameterBottom:0.6,tessellation:6},scene);trunk.material=bark;trunk.parent=root;trunk.isPickable=false;
 const leafMatrices:number[]=[],trunkMatrices:number[]=[],random=seedRandom(68211);
 // One deterministic population. Quality changes its visible prefix without changing collision geometry.
 for(let i=0;i<1800;i++){const s=random()*route.length,p=route.sample(s),side=random()<.5?-1:1,offset=p.width/2+12+random()**1.6*470;const x=p.x+Math.cos(p.heading)*offset*side,z=p.z-Math.sin(p.heading)*offset*side,y=terrainGrid.sampleHeight(x,z);if(y===undefined||y<terrainGrid.waterLevelLocal+2)continue;const size=.65+random()*.8;
  for(let k=0;k<3;k++){const mat=Matrix.Compose(new Vector3(size,size,size),Quaternion.FromEulerAngles(0,k*Math.PI/3+random()*.15,0),new Vector3(x,y+10.4*size,z));leafMatrices.push(...mat.asArray());}
  trunkMatrices.push(...Matrix.Compose(new Vector3(size,size,size),Quaternion.Identity(),new Vector3(x,y+10*size,z)).asArray());
 }
 if(leafMatrices.length)foliage.thinInstanceSetBuffer('matrix',new Float32Array(leafMatrices),16);if(trunkMatrices.length)trunk.thinInstanceSetBuffer('matrix',new Float32Array(trunkMatrices),16);trees.push(foliage,trunk);
 const setQuality=(next:QualityProfile)=>{const count=Math.min(next.trees,trunkMatrices.length/16);foliage.thinInstanceCount=count*3;trunk.thinInstanceCount=count;return count;};setQuality(profile);
 // Road signs are authored placement estimates, clearly separate from surveyed geometry.
 function sign(s:number,text:string){const p=route.sample(s),side=p.width/2+3;const post=MeshBuilder.CreateCylinder('sign-post',{height:3.5,diameter:0.09,tessellation:8},scene);post.position.set(p.x+Math.cos(p.heading)*side,p.y+1.75,p.z-Math.sin(p.heading)*side);post.parent=root;post.material=bark;
  const st=new DynamicTexture('highway-sign',{width:1024,height:512},scene,true);textures.push(st);const c=st.getContext();c.fillStyle='#155c46';c.fillRect(0,0,1024,512);c.strokeStyle='#e6ede5';c.lineWidth=12;c.strokeRect(15,15,994,482);c.fillStyle='#ffffff';c.font='bold 70px sans-serif';const parts=text.split('|');parts.forEach((line,i)=>c.fillText(line,65,135+i*110));st.update();const sm=new StandardMaterial('sign-text',scene);sm.diffuseTexture=st;sm.specularColor=Color3.Black();materials.push(sm);const board=MeshBuilder.CreatePlane('road-sign',{width:3.5,height:1.75},scene);board.position.copyFrom(post.position);board.position.y+=1;board.rotation.y=p.heading+Math.PI;board.material=sm;board.parent=root;}
 sign(Math.min(130,route.length*.05),'TRANS-CANADA|EAST  →|West Vancouver');
 // Fictional gameplay energy points; these are not surveyed Canadian facilities.
 const stationShell=new PBRMaterial('energy-station-shell',scene);stationShell.albedoColor=new Color3(.79,.82,.76);stationShell.metallic=.3;stationShell.roughness=.32;materials.push(stationShell);
 const stationTrim=new PBRMaterial('energy-station-trim',scene);stationTrim.albedoColor=new Color3(.04,.12,.13);stationTrim.metallic=.5;stationTrim.roughness=.25;materials.push(stationTrim);
 const stationLight=new StandardMaterial('energy-station-light',scene);stationLight.diffuseColor=new Color3(.28,.8,.68);stationLight.emissiveColor=new Color3(.21,.65,.51);materials.push(stationLight);
 for(const chainage of [0,2000,4000,6000].filter(s=>s<route.length)){
  const p=route.sample(chainage),node=new TransformNode('fictional-energy-point-'+chainage,scene);node.parent=root;node.position.set(p.x+Math.cos(p.heading)*(p.width/2+3),p.y,p.z-Math.sin(p.heading)*(p.width/2+3));node.rotation.y=p.heading;
  const base=MeshBuilder.CreateBox('station-base',{width:2.4,height:.16,depth:3.1},scene);base.parent=node;base.position.y=.06;base.material=shoulder;
  const shell=MeshBuilder.CreateBox('energy-pedestal',{width:.68,height:1.65,depth:.44},scene);shell.parent=node;shell.position.set(.4,.88,0);shell.material=stationShell;
  const top=MeshBuilder.CreateCylinder('pedestal-rounded-cap',{diameter:.68,height:.44,tessellation:24},scene);top.parent=node;top.rotation.x=Math.PI/2;top.position.set(.4,1.7,0);top.material=stationShell;
  const display=MeshBuilder.CreatePlane('energy-display',{width:.48,height:.53},scene);display.parent=node;display.position.set(.4,1.25,-.228);display.material=stationLight;
  const cable=MeshBuilder.CreateTube('station-abstract-energy-loop',{path:[new Vector3(.72,1.35,0),new Vector3(1,.9,0),new Vector3(1,.35,0),new Vector3(.76,.3,0),new Vector3(.68,.85,0)],radius:.025,tessellation:8},scene);cable.parent=node;cable.material=stationTrim;
  for(const z of [-1.1,1.1]){const bollard=MeshBuilder.CreateCylinder('energy-bollard',{height:.8,diameter:.12,tessellation:10},scene);bollard.parent=node;bollard.position.set(-.65,.4,z);bollard.material=stationLight;}
 }
 let lastWaterFrame=-1;
 return {root,road:{positions:new Float32Array(rpos),indices:new Uint32Array(ridx)},terrain:{positions:new Float32Array(terrainPos),indices:new Uint32Array(tidx)},roadMesh,water,trees,setQuality,update:(time,wetness,season)=>{
  const waterFrame=Math.floor(time*20);if(waterFrame!==lastWaterFrame){lastWaterFrame=waterFrame;for(let i=0;i<waterPositions.length;i+=3){const x=waterPositions[i]!,z=waterPositions[i+2]!,a=x*.012+z*.008-time*.65,b=x*.026-z*.011-time*.9;waterPositions[i+1]=Math.sin(a)*.22+Math.sin(b)*.09;const nx=-(Math.cos(a)*.00264+Math.cos(b)*.00234),nz=-(Math.cos(a)*.00176-Math.cos(b)*.00099),len=Math.hypot(nx,1,nz);waterNormals[i]=nx/len;waterNormals[i+1]=1/len;waterNormals[i+2]=nz/len;}water.updateVerticesData('position',waterPositions);water.updateVerticesData('normal',waterNormals);}
  ripple.uOffset=time*.002;ripple.vOffset=time*.0011;wm.roughness=.19+Math.sin(time*.35)*.015;asphalt.roughness=.9-wetness*.5;asphalt.albedoColor.set(.4-wetness*.1,.42-wetness*.1,.43-wetness*.1);ground.albedoColor=season==='winter'?new Color3(.88,.9,.9):season==='autumn'?new Color3(.64,.57,.36):new Color3(.56,.62,.44);
 },dispose:()=>{root.dispose(false);materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());}};
}
