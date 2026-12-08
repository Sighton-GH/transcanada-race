import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {DynamicTexture} from '@babylonjs/core/Materials/Textures/dynamicTexture';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {Material} from '@babylonjs/core/Materials/material';
import {Color3} from '@babylonjs/core/Maths/math.color';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import type {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import type {Scene} from '@babylonjs/core/scene';

type Rgb=readonly [number,number,number];
interface FoliagePalette {readonly shadow:Rgb;readonly deep:Rgb;readonly mid:Rgb;readonly lit:Rgb;readonly olive:Rgb;readonly bark:Rgb;readonly barkLight:Rgb}
interface VariantSpec {readonly key:string;readonly label:string;readonly family:'cedar'|'fir';readonly seed:number;readonly width:number;readonly crownHalfWidth:number;readonly crownBottom:number;readonly tiers:number;readonly lean:number;readonly phase:number;readonly leftBias:number;readonly rightBias:number;readonly palette:FoliagePalette}
export interface CoastalTreeVariation {readonly variant:number;readonly widthScale:number}
export interface CoastalFoliageVisuals {
 readonly barkMaterial:StandardMaterial;
 readonly materials:readonly StandardMaterial[];
 readonly textures:readonly DynamicTexture[];
 readonly foliage:readonly Mesh[];
 readonly trunk:Mesh;
 readonly meshes:readonly Mesh[];
 readonly cardsPerTree:number;
 readonly variantCount:number;
}

const TEXTURE_SIZE=256,SUPERSAMPLE=2,CARD_HEIGHT=21;
const cedarPalette:FoliagePalette={shadow:[13,31,24],deep:[22,49,33],mid:[43,83,48],lit:[91,130,70],olive:[96,108,50],bark:[72,48,31],barkLight:[119,82,50]};
const firPalette:FoliagePalette={shadow:[10,28,27],deep:[18,45,39],mid:[35,76,59],lit:[75,117,83],olive:[74,95,55],bark:[65,45,32],barkLight:[108,78,52]};
const veteranPalette:FoliagePalette={shadow:[12,29,22],deep:[20,46,30],mid:[39,78,43],lit:[84,122,63],olive:[103,105,48],bark:[76,49,30],barkLight:[126,84,48]};
const VARIANTS:readonly VariantSpec[]=[
 {key:'western-red-cedar',label:'Western red cedar — drooping fans',family:'cedar',seed:48117,width:11.8,crownHalfWidth:.36,crownBottom:.735,tiers:15,lean:.012,phase:.7,leftBias:.95,rightBias:1.07,palette:cedarPalette},
 {key:'douglas-fir',label:'Douglas-fir — tiered whorls',family:'fir',seed:9197,width:9.7,crownHalfWidth:.325,crownBottom:.765,tiers:13,lean:-.006,phase:2.1,leftBias:1.03,rightBias:.94,palette:firPalette},
 {key:'veteran-red-cedar',label:'Veteran red cedar — broad asymmetric crown',family:'cedar',seed:61231,width:13,crownHalfWidth:.39,crownBottom:.705,tiers:17,lean:.022,phase:4.4,leftBias:.88,rightBias:1.13,palette:veteranPalette},
];

function seeded(seed:number){let state=seed>>>0;return()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};}
function clamp(value:number,low:number,high:number){return Math.min(high,Math.max(low,value));}
function mix(a:Rgb,b:Rgb,t:number):Rgb{return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];}
function css(color:Rgb,alpha=1){return `rgba(${Math.round(color[0])},${Math.round(color[1])},${Math.round(color[2])},${alpha})`;}
function shade(palette:FoliagePalette,light:number,depth:number,rand:()=>number):Rgb{
 const base=light<.5?mix(palette.shadow,palette.mid,light*2):mix(palette.mid,palette.lit,(light-.5)*2),toned=mix(base,palette.deep,depth);
 return rand()<.16?mix(toned,palette.olive,.32):toned;
}
function coordinateHash(x:number,z:number,salt:number){
 let h=Math.imul(Math.round(x*8),374761393)^Math.imul(Math.round(z*8),668265263)^salt;
 h=Math.imul(h^(h>>>13),1274126177);h^=h>>>16;return (h>>>0)/4294967296;
}
function centerlineAt(spec:VariantSpec,p:number){return .5+spec.lean*p+Math.sin(p*6.1+spec.phase)*.011;}
function widthAt(spec:VariantSpec,p:number){
 const grow=Math.pow(Math.max(0,p),spec.family==='fir'?.78:.62),middle=spec.family==='cedar'?1+.09*Math.sin(p*Math.PI):1,foot=1-Math.max(0,p-.86)*.55;
 return spec.crownHalfWidth*(.1+.9*grow)*middle*foot;
}
function quadraticPoint(x0:number,y0:number,cx:number,cy:number,x1:number,y1:number,t:number):[number,number]{
 const a=(1-t)*(1-t),b=2*(1-t)*t,c=t*t;return [a*x0+b*cx+c*x1,a*y0+b*cy+c*y1];
}
function paintLeader(ctx:CanvasRenderingContext2D,rand:()=>number,spec:VariantSpec){
 const palette=spec.palette,baseX=.5+spec.lean*.08;
 ctx.strokeStyle=css(mix(palette.bark,palette.deep,.42),.78);ctx.lineWidth=.0045;
 ctx.beginPath();ctx.moveTo(baseX,.027);ctx.quadraticCurveTo(baseX+(rand()-.5)*.006,.09,baseX+spec.lean*.08,.17);ctx.stroke();
 for(let i=0;i<13;i++){
  const q=i/12,y=.031+q*.145,half=.007+q*.026;
  for(const side of [-1,1]){
   if(rand()<.24)continue;
   const length=half*(.52+rand()*.78),x=baseX+spec.lean*q*.08+(rand()-.5)*.003,endX=x+side*length,endY=y+(spec.family==='cedar'?.008:.004)+rand()*.009;
   const color=shade(palette,clamp(.5+(1-q)*.22+(side<0?.09:-.02)+(rand()-.5)*.18,0,1),.1+rand()*.16,rand);
   ctx.strokeStyle=css(color,.86+rand()*.12);ctx.lineWidth=.0016+rand()*.0022;
   ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x+side*length*.42,y+.002,endX,endY);ctx.stroke();
  }
 }
}
function paintBranch(ctx:CanvasRenderingContext2D,rand:()=>number,spec:VariantSpec,center:number,y:number,side:number,length:number,droop:number,level:number){
 const palette=spec.palette,endX=center+side*length,endY=y+droop,controlX=center+side*length*.43,controlY=y+droop*(spec.family==='cedar'?.1:.28)-.004;
 ctx.strokeStyle=css(mix(palette.bark,palette.deep,.48),.72);ctx.lineWidth=.0032+length*.006;
 ctx.beginPath();ctx.moveTo(center,y);ctx.quadraticCurveTo(controlX,controlY,endX,endY);ctx.stroke();
 const steps=Math.max(6,Math.round(length*(spec.family==='cedar'?82:72)));
 for(let i=0;i<steps;i++){
  const t=.18+.82*i/(steps-1),[px,py]=quadraticPoint(center,y,controlX,controlY,endX,endY,t),sprays=spec.family==='cedar'?3:2;
  for(let j=0;j<sprays;j++){
   const outward=side*(.0045+rand()*.012)*(0.7+t),lateral=(rand()-.5)*(spec.family==='cedar'?.018:.011),down=(spec.family==='cedar'?.009+rand()*.026:.004+rand()*.012)*(.55+t);
   const light=clamp(.43+(1-level)*.16+(side<0?.1:-.02)+t*.11-down*4+(rand()-.5)*.2,0,1),depth=clamp(.08+(1-t)*.18+(spec.family==='fir'?.03:.01),0,.45);
   ctx.strokeStyle=css(shade(palette,light,depth,rand),.82+rand()*.16);ctx.lineWidth=(.0014+rand()*.0022)*(spec.family==='cedar'?1.14:1);
   ctx.beginPath();ctx.moveTo(px,py);ctx.quadraticCurveTo(px+outward*.42+lateral*.2,py+down*.3,px+outward+lateral,py+down);ctx.stroke();
  }
  if(spec.family==='cedar'&&t>.62&&i%3===0){
   for(let fan=0;fan<2;fan++){
    const spread=(fan===0?-1:1)*(.006+rand()*.012),fall=.018+rand()*.026,color=shade(palette,clamp(.34+t*.18+(side<0?.08:0)+(rand()-.5)*.16,0,1),.2,rand);
    ctx.strokeStyle=css(color,.76+rand()*.16);ctx.lineWidth=.0013+rand()*.0017;
    ctx.beginPath();ctx.moveTo(px,py);ctx.quadraticCurveTo(px+side*.006+spread*.25,py+fall*.35,px+side*(.009+rand()*.011)+spread,py+fall);ctx.stroke();
   }
  }
 }
}
function paintBranches(ctx:CanvasRenderingContext2D,rand:()=>number,spec:VariantSpec){
 for(let tier=0;tier<spec.tiers;tier++){
  const q=tier/(spec.tiers-1),y=.042+(spec.crownBottom-.042)*Math.pow(q,.9),half=widthAt(spec,q),center=centerlineAt(spec,q)+(rand()-.5)*.009;
  for(const side of [-1,1]){
   const count=spec.family==='cedar'&&q>.22&&rand()<.58?2:1;
   for(let branch=0;branch<count;branch++){
    if(rand()<(spec.family==='fir'?.07+q*.1:.1+q*.13))continue;
    const bias=side<0?spec.leftBias:spec.rightBias,length=half*bias*(.58+rand()*.58)*(count===2?.78+branch*.12:1);
    const branchY=y+(rand()-.5)*.011+branch*(spec.family==='cedar'?.012:.006),droop=(spec.family==='cedar'?.016+.043*q:.005+.017*q)*(.62+rand()*.72);
    paintBranch(ctx,rand,spec,center-side*rand()*.012,branchY,side,length,droop,q);
   }
  }
 }
}
function carveSkyGaps(ctx:CanvasRenderingContext2D,rand:()=>number,spec:VariantSpec){
 ctx.save();ctx.globalCompositeOperation='destination-out';ctx.lineCap='round';ctx.strokeStyle='rgba(0,0,0,1)';
 const count=spec.family==='fir'?7:8;
 for(let i=0;i<count;i++){
  const q=(i+1)/(count+1)+(rand()-.5)*.025,y=.042+(spec.crownBottom-.042)*q,half=widthAt(spec,q),center=centerlineAt(spec,q);
  for(const side of [-1,1]){
   if(rand()<.16)continue;
   const innerX=center+side*(.018+rand()*.026),outerX=center+side*half*(.72+rand()*.3),midX=(innerX+outerX)*.5+side*(rand()-.5)*.024,midY=y+(rand()-.5)*.012,endY=y+(rand()-.5)*.014;
   ctx.lineWidth=(spec.family==='fir'?.009:.011)+rand()*.006;
   ctx.beginPath();ctx.moveTo(innerX,y+(rand()-.5)*.008);ctx.quadraticCurveTo(midX,midY,outerX,endY);ctx.stroke();
  }
 }
 ctx.restore();
}
function paintTrunk(ctx:CanvasRenderingContext2D,spec:VariantSpec){
 const palette=spec.palette,topY=spec.crownBottom-.025,topX=.5+spec.lean*.65,bottomX=.5,topHalf=.0022,bottomHalf=.0052;
 ctx.fillStyle=css(palette.bark,.9);ctx.beginPath();ctx.moveTo(topX-topHalf,topY);ctx.lineTo(topX+topHalf,topY);ctx.lineTo(bottomX+bottomHalf,.998);ctx.lineTo(bottomX-bottomHalf,.998);ctx.closePath();ctx.fill();
 ctx.strokeStyle=css(palette.barkLight,.45);ctx.lineWidth=.0012;ctx.beginPath();ctx.moveTo(topX+.0008,topY+.015);ctx.quadraticCurveTo(bottomX+.0018,(topY+1)*.55,bottomX+.001,.985);ctx.stroke();
 ctx.strokeStyle=css(mix(palette.bark,palette.shadow,.45),.5);ctx.lineWidth=.001;ctx.beginPath();ctx.moveTo(topX-.0009,topY+.02);ctx.quadraticCurveTo(bottomX-.002,(topY+1)*.6,bottomX-.0014,.985);ctx.stroke();
}
function paintCoastalVariant(spec:VariantSpec){
 const size=TEXTURE_SIZE*SUPERSAMPLE,canvas=document.createElement('canvas');canvas.width=size;canvas.height=size;
 const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Canvas 2D is required for procedural coastal foliage.');
 const rand=seeded(spec.seed);ctx.clearRect(0,0,size,size);ctx.scale(size,size);ctx.lineCap='round';ctx.lineJoin='round';
 paintLeader(ctx,rand,spec);paintBranches(ctx,rand,spec);carveSkyGaps(ctx,rand,spec);paintTrunk(ctx,spec);return canvas;
}
function dynamicTextureFromPainted(scene:Scene,name:string,painted:HTMLCanvasElement){
 const texture=new DynamicTexture(name,{width:TEXTURE_SIZE,height:TEXTURE_SIZE},scene,true);texture.hasAlpha=true;texture.anisotropicFilteringLevel=4;texture.gammaSpace=true;
 const output=texture.getContext() as CanvasRenderingContext2D;output.clearRect(0,0,TEXTURE_SIZE,TEXTURE_SIZE);output.imageSmoothingEnabled=true;output.imageSmoothingQuality='high';output.drawImage(painted,0,0,TEXTURE_SIZE,TEXTURE_SIZE);texture.update();return texture;
}

export function coastalTreeVariation(x:number,z:number):CoastalTreeVariation{
 if(!Number.isFinite(x)||!Number.isFinite(z))throw new Error('Invalid coastal tree position');
 return {variant:Math.min(VARIANTS.length-1,Math.floor(coordinateHash(x,z,11)*VARIANTS.length)),widthScale:.88+coordinateHash(x,z,971)*.26};
}

export function createCoastalFoliage(scene:Scene,parent:TransformNode):CoastalFoliageVisuals{
 const materials:StandardMaterial[]=[],textures:DynamicTexture[]=[],foliage:Mesh[]=[];let trunk:Mesh|null=null;
 try{
  const barkMaterial=new StandardMaterial('cedar-bark',scene);barkMaterial.diffuseColor=new Color3(.31,.25,.19);barkMaterial.specularColor=Color3.Black();materials.push(barkMaterial);
  for(const spec of VARIANTS){
   const texture=dynamicTextureFromPainted(scene,`original-procedural-${spec.key}`,paintCoastalVariant(spec));textures.push(texture);
   const material=new StandardMaterial(`coastal-conifer-foliage-${spec.key}`,scene);material.diffuseColor=Color3.White();material.emissiveColor=new Color3(.018,.032,.021);material.specularColor=Color3.Black();material.backFaceCulling=false;material.diffuseTexture=texture;material.useAlphaFromDiffuseTexture=true;material.transparencyMode=Material.MATERIAL_ALPHATEST;material.alphaCutOff=.38;materials.push(material);
   const mesh=MeshBuilder.CreatePlane(`forest-foliage-${spec.key}`,{width:spec.width,height:CARD_HEIGHT},scene);mesh.material=material;mesh.parent=parent;mesh.isPickable=false;foliage.push(mesh);
  }
  trunk=MeshBuilder.CreateCylinder('forest-trunks',{height:20,diameterTop:.18,diameterBottom:.64,tessellation:7},scene);trunk.material=barkMaterial;trunk.parent=parent;trunk.isPickable=false;
  return {barkMaterial,materials,textures,foliage,trunk,meshes:[...foliage,trunk],cardsPerTree:3,variantCount:VARIANTS.length};
 }catch(error){
  trunk?.dispose();for(const mesh of foliage)mesh.dispose();for(const material of materials)material.dispose();for(const texture of textures)texture.dispose();throw error;
 }
}

export function coastalFoliageAtlasPreview():HTMLCanvasElement{
 const canvas=document.createElement('canvas');canvas.width=960;canvas.height=350;const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Canvas 2D is required for procedural coastal foliage.');
 ctx.fillStyle='#87a8b8';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#5d743f';ctx.fillRect(0,304,canvas.width,46);
 VARIANTS.forEach((spec,index)=>{
  const x=28+index*320,painted=paintCoastalVariant(spec);ctx.drawImage(painted,x,16,288,288);ctx.fillStyle='rgba(20,32,29,.82)';ctx.fillRect(x,310,288,28);ctx.fillStyle='#eef5ed';ctx.font='13px sans-serif';ctx.fillText(spec.label,x+9,328);
 });
 return canvas;
}
