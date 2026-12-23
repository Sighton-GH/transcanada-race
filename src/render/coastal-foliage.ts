import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {DynamicTexture} from '@babylonjs/core/Materials/Textures/dynamicTexture';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {Material} from '@babylonjs/core/Materials/material';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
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

const TEXTURE_SIZE=512,CARD_HEIGHT=21;
const cedarPalette:FoliagePalette={shadow:[13,31,24],deep:[22,49,33],mid:[43,83,48],lit:[91,130,70],olive:[96,108,50],bark:[72,48,31],barkLight:[119,82,50]};
const firPalette:FoliagePalette={shadow:[11,28,22],deep:[19,45,32],mid:[38,76,50],lit:[80,118,74],olive:[74,95,55],bark:[65,45,32],barkLight:[108,78,52]};
const veteranPalette:FoliagePalette={shadow:[12,29,22],deep:[20,46,30],mid:[39,78,43],lit:[84,122,63],olive:[103,105,48],bark:[76,49,30],barkLight:[126,84,48]};
const hemlockPalette:FoliagePalette={shadow:[10,27,21],deep:[18,43,31],mid:[36,72,49],lit:[76,112,74],olive:[70,88,58],bark:[70,50,38],barkLight:[112,84,62]};
const VARIANTS:readonly VariantSpec[]=[
 {key:'western-red-cedar',label:'Western red cedar — drooping fans',family:'cedar',seed:48117,width:11.8,crownHalfWidth:.36,crownBottom:.86,tiers:15,lean:.012,phase:.7,leftBias:.95,rightBias:1.07,palette:cedarPalette},
 {key:'douglas-fir',label:'Douglas-fir — tiered whorls',family:'fir',seed:9197,width:9.7,crownHalfWidth:.325,crownBottom:.82,tiers:13,lean:-.006,phase:2.1,leftBias:1.03,rightBias:.94,palette:firPalette},
 {key:'veteran-red-cedar',label:'Veteran red cedar — broad asymmetric crown',family:'cedar',seed:61231,width:13,crownHalfWidth:.39,crownBottom:.84,tiers:17,lean:.022,phase:4.4,leftBias:.88,rightBias:1.13,palette:veteranPalette},
 {key:'western-hemlock',label:'Western hemlock — narrow crown, nodding top',family:'cedar',seed:23417,width:9.2,crownHalfWidth:.3,crownBottom:.85,tiers:16,lean:.03,phase:1.3,leftBias:1,rightBias:.97,palette:hemlockPalette},
];
/** The three species the original coastal forest used, kept for coastalTreeVariation. */
const ORIGINAL_VARIANT_COUNT=3;

function seeded(seed:number){let state=seed>>>0;return()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};}
function clamp(value:number,low:number,high:number){return Math.min(high,Math.max(low,value));}
function mix(a:Rgb,b:Rgb,t:number):Rgb{return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];}
function css(color:Rgb,alpha=1){return `rgba(${Math.round(color[0])},${Math.round(color[1])},${Math.round(color[2])},${alpha})`;}
function shade(palette:FoliagePalette,light:number,depth:number,rand:()=>number):Rgb{
 const base=light<.5?mix(palette.shadow,palette.mid,light*2):mix(palette.mid,palette.lit,(light-.5)*2),toned=mix(base,palette.deep,depth);
 return rand()<.16?mix(toned,palette.olive,.32):toned;
}
/** 0..1, fixed by a place. `salt` gives independent draws there. */
export function coordinateHash(x:number,z:number,salt:number){
 let h=Math.imul(Math.round(x*8),374761393)^Math.imul(Math.round(z*8),668265263)^salt;
 h=Math.imul(h^(h>>>13),1274126177);h^=h>>>16;return (h>>>0)/4294967296;
}
function centerlineAt(spec:VariantSpec,p:number){return .5+spec.lean*p+Math.sin(p*6.1+spec.phase)*.011;}
function widthAt(spec:VariantSpec,p:number){
 const grow=Math.pow(Math.max(0,p),spec.family==='fir'?.78:.62),middle=spec.family==='cedar'?1+.09*Math.sin(p*Math.PI):1,foot=1-Math.max(0,p-.86)*.55;
 return spec.crownHalfWidth*(.1+.9*grow)*middle*foot;
}
/**
 * One bough: a drooping branch with sprays of needles hanging from it, dark below and lit along
 * its top. `u` (-1..1) is where it points around the tree as seen from the side: 1 straight out,
 * 0 toward the viewer, where it is foreshortened and hangs.
 */
function paintBough(ctx:CanvasRenderingContext2D,rand:()=>number,spec:VariantSpec,x:number,y:number,half:number,u:number,q:number){
 const palette=spec.palette,cedar=spec.family==='cedar',side=u<0?-1:1,reach=half*Math.abs(u)*(.8+.38*rand())*(side<0?spec.leftBias:spec.rightBias);
 const droop=(cedar?.018+.05*q:.008+.034*q)*(1.25-.45*Math.abs(u))*(.75+.5*rand()),hang=(cedar?.022+.03*q:.014+.022*q)*(.8+.4*rand());
 const steps=Math.max(7,Math.round(9+reach*85)),front=1-Math.abs(u);
 // Lit from the upper left, like the broadleaf crowns; boughs near the viewer are lighter than those at the back.
 const facing=clamp(.4+.2*front-.13*u+(1-q)*.12,0,1);
 for(const pass of [0,1]){
  for(let i=0;i<steps;i++){
   const t=(i+rand()*.6)/steps,px=x+side*reach*t,py=y+droop*t*t+(cedar?-.006*Math.sin(t*Math.PI):0),spread=(.35+.65*Math.sin(Math.PI*Math.min(1,.18+t*.8)));
   const sprays=pass?2:1;
   for(let j=0;j<sprays;j++){
    const lateral=(rand()-.5)*.016+side*(.004+rand()*.012)*t,fall=hang*spread*(pass?.25+.55*rand():.6+.6*rand());
    const light=pass?clamp(facing+.3-fall*7+(rand()-.5)*.26,0,1):clamp(facing-.3+(rand()-.5)*.14,0,.5);
    ctx.strokeStyle=css(shade(palette,light,pass?.06+.12*rand():.42,rand),.96);ctx.lineWidth=(pass?.003:.0062)+rand()*.0032;
    ctx.beginPath();ctx.moveTo(px+(rand()-.5)*.008,py);ctx.quadraticCurveTo(px+lateral*.6,py+fall*.45,px+lateral,py+fall);ctx.stroke();
   }
  }
 }
}
/**
 * The crown, painted from its foot up so each whorl overlaps the one below: a shaded core that
 * hides the stem, then boughs pointing all around. The earlier cards had one thin branch a side
 * at each whorl with gaps cut between them; at driving distance the stem showed from top to bottom.
 */
function paintCrown(ctx:CanvasRenderingContext2D,rand:()=>number,spec:VariantSpec){
 const top=.03,rows=Math.round(spec.tiers*1.75);
 for(let row=rows;row>=0;row--){
  const q=row/rows,y=top+(spec.crownBottom-top)*Math.pow(q,.92),half=widthAt(spec,q),x=centerlineAt(spec,q);
  const step=(spec.crownBottom-top)/rows;
  ctx.fillStyle=css(mix(spec.palette.shadow,spec.palette.deep,.35+.4*rand()),1);
  ctx.beginPath();ctx.moveTo(x-half*.1,y-step*.6);ctx.lineTo(x+half*.1,y-step*.6);ctx.lineTo(x+half*(.42+.18*rand()),y+step*1.5);ctx.lineTo(x-half*(.42+.18*rand()),y+step*1.5);ctx.closePath();ctx.fill();
  const around=q<.12?4:q<.4?6:8;
  for(let i=0;i<around;i++){
   // From the sides (behind) toward the viewer (in front).
   const rank=1-i/(around-1),u=(i%2?1:-1)*Math.min(1,rank*(.92+.16*rand())+.05);
   if(rank>.5&&rand()<.13)continue;
   paintBough(ctx,rand,spec,x+(rand()-.5)*half*.12,y+(rand()-.5)*step*.8,half,u,q);
  }
 }
 // The leader: a short pointed shoot.
 ctx.strokeStyle=css(spec.palette.mid);ctx.lineWidth=.005;ctx.beginPath();ctx.moveTo(centerlineAt(spec,0)+spec.lean*.05,.008);ctx.lineTo(centerlineAt(spec,0),.055);ctx.stroke();
}
function paintTrunk(ctx:CanvasRenderingContext2D,spec:VariantSpec){
 const palette=spec.palette,topY=spec.crownBottom-.025,topX=.5+spec.lean*.65,bottomX=.5,topHalf=.0022,bottomHalf=.0052;
 ctx.fillStyle=css(palette.bark,.9);ctx.beginPath();ctx.moveTo(topX-topHalf,topY);ctx.lineTo(topX+topHalf,topY);ctx.lineTo(bottomX+bottomHalf,.998);ctx.lineTo(bottomX-bottomHalf,.998);ctx.closePath();ctx.fill();
 ctx.strokeStyle=css(palette.barkLight,.45);ctx.lineWidth=.0012;ctx.beginPath();ctx.moveTo(topX+.0008,topY+.015);ctx.quadraticCurveTo(bottomX+.0018,(topY+1)*.55,bottomX+.001,.985);ctx.stroke();
 ctx.strokeStyle=css(mix(palette.bark,palette.shadow,.45),.5);ctx.lineWidth=.001;ctx.beginPath();ctx.moveTo(topX-.0009,topY+.02);ctx.quadraticCurveTo(bottomX-.002,(topY+1)*.6,bottomX-.0014,.985);ctx.stroke();
}
function paintConifer(ctx:CanvasRenderingContext2D,spec:VariantSpec){
 const rand=seeded(spec.seed);ctx.lineCap='round';ctx.lineJoin='round';
 paintTrunk(ctx,spec);paintCrown(ctx,rand,spec);
}

/**
 * Broadleaf crowns (bigleaf maple, black cottonwood, red alder, Lombardy poplar): a lumpy
 * elliptical crown built from overlapping leaf clumps, lit from the upper left, over a
 * forked trunk. Procedural and original, like the conifer cards.
 */
interface BroadleafSpec {readonly key:string;readonly label:string;readonly seed:number;readonly width:number;readonly cx:number;readonly cy:number;readonly rx:number;readonly ry:number;readonly clumps:number;readonly clumpSize:number;readonly limbs:number;readonly upright:number;readonly palette:FoliagePalette}
function crownRadius(spec:BroadleafSpec,angle:number,phase:number){return 1+.11*Math.sin(3*angle+phase)+.07*Math.sin(5*angle+phase*1.7)+.04*Math.sin(9*angle+phase*.3);}
function paintBroadleaf(ctx:CanvasRenderingContext2D,spec:BroadleafSpec){
 const rand=seeded(spec.seed),palette=spec.palette,phase=rand()*6.28;
 ctx.lineCap='round';ctx.lineJoin='round';
 const base=spec.cy+spec.ry*.55,trunkTop=spec.cy+spec.ry*.15;
 // Trunk and the main limbs that fork into the crown.
 ctx.fillStyle=css(palette.bark,.95);ctx.beginPath();ctx.moveTo(.5-.009,.998);ctx.lineTo(.5+.009,.998);ctx.lineTo(spec.cx+.005,trunkTop);ctx.lineTo(spec.cx-.005,trunkTop);ctx.closePath();ctx.fill();
 ctx.strokeStyle=css(palette.barkLight,.5);ctx.lineWidth=.002;ctx.beginPath();ctx.moveTo(.5+.004,.99);ctx.quadraticCurveTo(spec.cx+.006,(base+1)/2,spec.cx+.002,base);ctx.stroke();
 for(let i=0;i<spec.limbs;i++){
  const side=i%2?1:-1,spread=(.25+.75*rand())*side,startY=base-rand()*(base-trunkTop)*.6;
  const endX=spec.cx+spread*spec.rx*.8,endY=spec.cy-spec.ry*(.15+.6*rand())*spec.upright;
  ctx.strokeStyle=css(mix(palette.bark,palette.shadow,.25),.9);ctx.lineWidth=.007-.003*rand();
  ctx.beginPath();ctx.moveTo(spec.cx,startY);ctx.quadraticCurveTo(spec.cx+spread*spec.rx*.2,(startY+endY)/2,endX,endY);ctx.stroke();
 }
 // Leaf clumps: a dark inner mass first, then lit clumps toward the rim and the upper left.
 for(const pass of [0,1,2]){
  const count=Math.round(spec.clumps*(pass===0?.45:pass===1?.6:.4));
  for(let i=0;i<count;i++){
   const angle=rand()*Math.PI*2,reach=Math.pow(rand(),pass===0?.9:.45)*(pass===2?.95:pass===1?.9:.74)*crownRadius(spec,angle,phase);
   const x=spec.cx+Math.cos(angle)*spec.rx*reach,y=spec.cy+Math.sin(angle)*spec.ry*reach,r=spec.clumpSize*(.6+.7*rand())*(pass===0?1.3:1);
   const facing=clamp(.5-.42*Math.cos(angle)*reach*.7-.5*Math.sin(angle)*reach*.8,0,1);
   const light=pass===0?.12+.2*rand():clamp(.25+facing*.65+(rand()-.5)*.2+(pass===2?.1:0),0,1);
   const sprays=pass===0?14:34;
   for(let k=0;k<sprays;k++){
    const a=rand()*Math.PI*2,d=Math.sqrt(rand())*r,px=x+Math.cos(a)*d,py=y+Math.sin(a)*d*.85,len=r*(pass===0?.25+.35*rand():.12+.2*rand());
    const tilt=a+(rand()-.5)*1.2;
    ctx.strokeStyle=css(shade(palette,clamp(light+(rand()-.5)*.3-Math.sin(a)*d/r*.12,0,1),pass===0?.35:.08+.12*rand(),rand),.84+rand()*.14);
    ctx.lineWidth=r*(pass===0?.28+.22*rand():.1+.13*rand());
    ctx.beginPath();ctx.moveTo(px,py);ctx.lineTo(px+Math.cos(tilt)*len,py+Math.sin(tilt)*len*.8+len*.15);ctx.stroke();
   }
  }
 }
 // A few sky holes through the crown so it does not read as a solid disc.
 ctx.save();ctx.globalCompositeOperation='destination-out';ctx.strokeStyle='rgba(0,0,0,1)';
 for(let i=0;i<Math.round(spec.clumps/4);i++){
  const angle=rand()*Math.PI*2,reach=.35+.5*rand(),x=spec.cx+Math.cos(angle)*spec.rx*reach,y=spec.cy+Math.sin(angle)*spec.ry*reach*.9;
  ctx.lineWidth=spec.clumpSize*(.1+.22*rand());ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+(rand()-.5)*spec.clumpSize,y+(rand()-.5)*spec.clumpSize*.6);ctx.stroke();
 }
 ctx.restore();
}

const BROADLEAF_VARIANTS:readonly BroadleafSpec[]=[
 {key:'bigleaf-maple',label:'Bigleaf maple — broad rounded crown',seed:30211,width:15,cx:.5,cy:.42,rx:.43,ry:.36,clumps:150,clumpSize:.05,limbs:7,upright:.9,palette:{shadow:[20,38,16],deep:[34,60,24],mid:[68,102,38],lit:[124,152,64],olive:[112,120,50],bark:[78,66,50],barkLight:[122,108,86]}},
 {key:'black-cottonwood',label:'Black cottonwood — tall open crown',seed:77141,width:12,cx:.5,cy:.42,rx:.35,ry:.38,clumps:150,clumpSize:.045,limbs:6,upright:1,palette:{shadow:[18,34,22],deep:[30,54,34],mid:[58,90,54],lit:[106,138,84],olive:[96,108,62],bark:[86,80,70],barkLight:[134,126,112]}},
 {key:'red-alder',label:'Red alder — narrow oval crown',seed:51307,width:10,cx:.5,cy:.43,rx:.33,ry:.37,clumps:135,clumpSize:.045,limbs:5,upright:1,palette:{shadow:[18,38,20],deep:[30,60,30],mid:[60,98,46],lit:[112,146,72],olive:[100,112,54],bark:[118,116,104],barkLight:[168,166,152]}},
 {key:'lombardy-poplar',label:'Lombardy poplar — columnar shelterbelt',seed:8837,width:6.5,cx:.5,cy:.44,rx:.26,ry:.43,clumps:110,clumpSize:.05,limbs:6,upright:1.15,palette:{shadow:[16,34,18],deep:[28,56,28],mid:[56,92,42],lit:[104,138,66],olive:[96,108,50],bark:[84,74,60],barkLight:[128,116,96]}},
];

/**
 * Pines of the dry interior (Highway 1 beyond Spences Bridge): a straight stem with orange
 * plated bark, bare for its lower half, and an open, irregular crown of near-horizontal
 * branches ending in tufts of long needles, with sky between the branches.
 */
interface PineSpec {readonly key:string;readonly label:string;readonly trunkShare:number;readonly seed:number;readonly width:number;readonly crownTop:number;readonly crownBottom:number;readonly halfWidth:number;readonly branches:number;readonly tuftSize:number;readonly lean:number;readonly palette:FoliagePalette}
const PINE_VARIANTS:readonly PineSpec[]=[
 {key:'ponderosa-pine',label:'Ponderosa pine — open tufted crown, orange bark',trunkShare:.8,seed:44021,width:10,crownTop:.075,crownBottom:.54,halfWidth:.27,branches:24,tuftSize:.05,lean:.008,palette:{shadow:[24,34,24],deep:[40,56,36],mid:[78,94,56],lit:[140,148,94],olive:[124,120,66],bark:[132,80,46],barkLight:[188,130,82]}},
];
function paintTuft(ctx:CanvasRenderingContext2D,rand:()=>number,palette:FoliagePalette,x:number,y:number,r:number,light:number){
 // A dark core, then needles radiating out and mostly upward, lit on the upper left.
 ctx.lineCap='round';
 ctx.strokeStyle=css(shade(palette,light*.35,.45,rand),.95);ctx.lineWidth=r*.55;
 ctx.beginPath();ctx.moveTo(x-r*.35,y+r*.05);ctx.lineTo(x+r*.35,y-r*.05);ctx.stroke();
 for(let k=0;k<30;k++){
  const a=-Math.PI/2+(rand()-.5)*Math.PI*1.7,len=r*(.55+.6*rand()),facing=clamp(.5-.4*Math.cos(a)-.35*Math.sin(a),0,1);
  ctx.strokeStyle=css(shade(palette,clamp(light*.65+facing*.4+(rand()-.5)*.15,0,1),.1+.15*rand(),rand),.88);
  ctx.lineWidth=r*(.1+.07*rand());
  ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+Math.cos(a)*len,y+Math.sin(a)*len*.8);ctx.stroke();
 }
}
function paintPine(ctx:CanvasRenderingContext2D,spec:PineSpec){
 const rand=seeded(spec.seed),palette=spec.palette,top=spec.crownTop,bottom=spec.crownBottom;
 const stemX=(y:number)=>.5+spec.lean*(1-y);
 // Stem: tapering, orange-brown with a lit plate stripe.
 ctx.fillStyle=css(palette.bark,.97);ctx.beginPath();ctx.moveTo(.5-.013,.998);ctx.lineTo(.5+.013,.998);ctx.lineTo(stemX(top)+.003,top+.02);ctx.lineTo(stemX(top)-.003,top+.02);ctx.closePath();ctx.fill();
 ctx.strokeStyle=css(palette.barkLight,.6);ctx.lineWidth=.004;ctx.beginPath();ctx.moveTo(.5-.006,.99);ctx.lineTo(stemX(bottom)-.002,bottom);ctx.stroke();
 const tufts:Array<[number,number,number,number]>=[];
 for(let i=0;i<spec.branches;i++){
  const p=(i+.3+.5*rand())/spec.branches,y=top+.035+(bottom-top-.035)*p;
  // Irregular oval crown, widest a little below the middle.
  const width=spec.halfWidth*Math.pow(Math.sin(Math.PI*(.12+.82*p)),.75)*(.6+.55*rand());
  const side=rand()<.5?-1:1,x0=stemX(y),x1=x0+side*width,y1=y-width*(.08+.22*rand());
  ctx.strokeStyle=css(mix(palette.bark,palette.shadow,.45),.95);ctx.lineWidth=.0055-.0025*p;
  ctx.beginPath();ctx.moveTo(x0,y);ctx.quadraticCurveTo(x0+side*width*.55,y-width*.02,x1,y1);ctx.stroke();
  const n=4+Math.floor(rand()*3);
  for(let k=0;k<n;k++){const t=.08+.92*(k+rand()*.8)/n;tufts.push([x0+(x1-x0)*t+(rand()-.5)*.02,y+(y1-y)*t-.01-.012*rand(),spec.tuftSize*(.75+.5*rand())*(1.1-.3*p),.45+.5*(1-p)*rand()]);}
 }
 for(let k=0;k<8;k++)tufts.push([stemX(top)+(rand()-.5)*.05,top+.02+.05*rand(),spec.tuftSize*(.7+.4*rand()),.7+.3*rand()]);
 // Deeper tufts first so the lit outer ones overlap them.
 tufts.sort((a,b)=>a[3]-b[3]);
 for(const [x,y,r,light] of tufts)paintTuft(ctx,rand,palette,x,y,r,light);
}
/**
 * Big sagebrush of the dry benches (Spences Bridge to Cache Creek and beyond): a low, wide,
 * grey-green shrub painted with the broadleaf clump method; its card is mostly empty above the bush.
 */
const SHRUB_VARIANTS:readonly (BroadleafSpec&{readonly trunkShare:number})[]=[
 {key:'big-sagebrush',label:'Big sagebrush — low grey-green shrub',trunkShare:.1,seed:40961,width:12,cx:.5,cy:.85,rx:.4,ry:.12,clumps:80,clumpSize:.03,limbs:4,upright:.4,palette:{shadow:[64,72,60],deep:[86,94,78],mid:[124,132,108],lit:[172,178,146],olive:[146,142,100],bark:[96,86,70],barkLight:[132,122,102]}},
];

/**
 * Trees of the interior wet belt, the Selkirks and the Rockies (Highway 1 from Salmon Arm to
 * Banff): spire-shaped spruce and fir, a slim lodgepole pine with its crown high on a bare
 * stem, and the pale-barked aspen and birch of the valley floors. Procedural and original,
 * painted with the same methods as the cards above; appended so earlier indices keep their order.
 */
const spruceBluePalette:FoliagePalette={shadow:[12,27,26],deep:[21,43,40],mid:[42,73,64],lit:[88,118,100],olive:[72,90,70],bark:[78,62,52],barkLight:[120,100,86]};
const subalpineFirPalette:FoliagePalette={shadow:[10,27,24],deep:[17,44,36],mid:[34,74,56],lit:[78,114,84],olive:[68,92,56],bark:[96,96,92],barkLight:[146,146,140]};
const MOUNTAIN_CONIFERS:readonly VariantSpec[]=[
 {key:'engelmann-spruce',label:'Engelmann spruce — dense narrow spire',family:'fir',seed:70423,width:8,crownHalfWidth:.25,crownBottom:.9,tiers:17,lean:.004,phase:.4,leftBias:1,rightBias:.98,palette:spruceBluePalette},
 {key:'subalpine-fir',label:'Subalpine fir — slender spire to the ground',family:'fir',seed:31891,width:6,crownHalfWidth:.18,crownBottom:.93,tiers:18,lean:-.003,phase:3.3,leftBias:.97,rightBias:1.02,palette:subalpineFirPalette},
];
const MOUNTAIN_PINES:readonly PineSpec[]=[
 {key:'lodgepole-pine',label:'Lodgepole pine — tall straight stem, short high crown',trunkShare:.9,seed:15277,width:6.5,crownTop:.05,crownBottom:.42,halfWidth:.16,branches:26,tuftSize:.038,lean:.003,palette:{shadow:[20,34,22],deep:[32,54,32],mid:[60,88,50],lit:[112,136,80],olive:[104,112,60],bark:[92,74,58],barkLight:[140,118,94]}},
];
const MOUNTAIN_BROADLEAF:readonly BroadleafSpec[]=[
 {key:'trembling-aspen',label:'Trembling aspen — narrow light crown, pale bark',seed:26641,width:8,cx:.5,cy:.4,rx:.28,ry:.36,clumps:130,clumpSize:.04,limbs:5,upright:1.05,palette:{shadow:[30,46,20],deep:[48,72,30],mid:[90,124,52],lit:[150,178,86],olive:[132,138,62],bark:[176,174,160],barkLight:[214,212,198]}},
 {key:'paper-birch',label:'Paper birch — open oval crown, white bark',seed:58403,width:9,cx:.5,cy:.41,rx:.31,ry:.36,clumps:130,clumpSize:.042,limbs:6,upright:.95,palette:{shadow:[24,42,20],deep:[40,66,28],mid:[80,114,48],lit:[138,166,80],olive:[122,130,58],bark:[204,202,192],barkLight:[236,234,226]}},
];

/** Every roadside tree species with its own card; index = foliage mesh/variant index
 * (the first eight keep their order for the Hope route; the interior pine and sagebrush follow,
 * then the mountain spruce, fir, lodgepole pine, aspen and birch). */
export interface FoliageSpecies {readonly key:string;readonly label:string;readonly kind:'conifer'|'broadleaf';readonly cardWidthM:number;readonly heightM:readonly [number,number];
 /** Share of the tree's height the 3D trunk reaches (default: conifers to the top, broadleaf crowns 0.62). */
 readonly trunkShare?:number}
const HEIGHTS:Record<string,readonly [number,number]>={
 'western-red-cedar':[16,32],'douglas-fir':[18,38],'veteran-red-cedar':[26,40],'western-hemlock':[16,34],
 'bigleaf-maple':[12,22],'black-cottonwood':[18,32],'red-alder':[10,20],'lombardy-poplar':[14,24],
 // Sagebrush: the card height; the painted shrub is the lowest third of it (about 1 to 2 m).
 'ponderosa-pine':[15,32],'big-sagebrush':[3.5,6],
 'engelmann-spruce':[16,36],'subalpine-fir':[10,24],'lodgepole-pine':[14,28],'trembling-aspen':[10,22],'paper-birch':[10,22],
};
export const FOLIAGE_SPECIES:readonly FoliageSpecies[]=[
 ...VARIANTS.map(v=>({key:v.key,label:v.label,kind:'conifer' as const,cardWidthM:v.width,heightM:HEIGHTS[v.key]!})),
 ...BROADLEAF_VARIANTS.map(v=>({key:v.key,label:v.label,kind:'broadleaf' as const,cardWidthM:v.width,heightM:HEIGHTS[v.key]!})),
 ...PINE_VARIANTS.map(v=>({key:v.key,label:v.label,kind:'conifer' as const,cardWidthM:v.width,heightM:HEIGHTS[v.key]!,trunkShare:v.trunkShare})),
 ...SHRUB_VARIANTS.map(v=>({key:v.key,label:v.label,kind:'broadleaf' as const,cardWidthM:v.width,heightM:HEIGHTS[v.key]!,trunkShare:v.trunkShare})),
 ...MOUNTAIN_CONIFERS.map(v=>({key:v.key,label:v.label,kind:'conifer' as const,cardWidthM:v.width,heightM:HEIGHTS[v.key]!})),
 ...MOUNTAIN_PINES.map(v=>({key:v.key,label:v.label,kind:'conifer' as const,cardWidthM:v.width,heightM:HEIGHTS[v.key]!,trunkShare:v.trunkShare})),
 ...MOUNTAIN_BROADLEAF.map(v=>({key:v.key,label:v.label,kind:'broadleaf' as const,cardWidthM:v.width,heightM:HEIGHTS[v.key]!})),
];
/** Height of the painted tree on a card of scale 1 (the card is 21 m; the foot sits 0.1 m below ground). */
export const CARD_TREE_HEIGHT_M=20.3;
/** Card height in metres at scale 1. */
export const FOLIAGE_CARD_HEIGHT_M=CARD_TREE_HEIGHT_M+.7;

/** Paints species `index` onto any 2D context of `sizePx` square (also used by the software snapshot renderer). */
export function paintFoliageVariant(index:number,ctx:CanvasRenderingContext2D,sizePx:number){
 if(!Number.isInteger(index)||index<0||index>=FOLIAGE_SPECIES.length)throw new Error(`Unknown foliage variant ${index}`);
 ctx.clearRect(0,0,sizePx,sizePx);ctx.save();ctx.scale(sizePx,sizePx);
 if(index<VARIANTS.length)paintConifer(ctx,VARIANTS[index]!);
 else if(index<VARIANTS.length+BROADLEAF_VARIANTS.length)paintBroadleaf(ctx,BROADLEAF_VARIANTS[index-VARIANTS.length]!);
 else if(index<VARIANTS.length+BROADLEAF_VARIANTS.length+PINE_VARIANTS.length)paintPine(ctx,PINE_VARIANTS[index-VARIANTS.length-BROADLEAF_VARIANTS.length]!);
 else{
  let i=index-VARIANTS.length-BROADLEAF_VARIANTS.length-PINE_VARIANTS.length;
  if(i<SHRUB_VARIANTS.length)paintBroadleaf(ctx,SHRUB_VARIANTS[i]!);
  else if((i-=SHRUB_VARIANTS.length)<MOUNTAIN_CONIFERS.length)paintConifer(ctx,MOUNTAIN_CONIFERS[i]!);
  else if((i-=MOUNTAIN_CONIFERS.length)<MOUNTAIN_PINES.length)paintPine(ctx,MOUNTAIN_PINES[i]!);
  else paintBroadleaf(ctx,MOUNTAIN_BROADLEAF[i-MOUNTAIN_PINES.length]!);
 }
 ctx.restore();
}
function dynamicTextureFromPainted(scene:Scene,name:string,painted:HTMLCanvasElement){
 // The texture takes the painted canvas as it is, so its pixels go straight from memory to the graphics card.
 const texture=new DynamicTexture(name,painted,scene,true);texture.hasAlpha=true;texture.anisotropicFilteringLevel=4;texture.gammaSpace=true;
 texture.update();return texture;
}
/** Original coastal mix: one of the three original conifers, chosen by position. */
export function coastalTreeVariation(x:number,z:number):CoastalTreeVariation{
 if(!Number.isFinite(x)||!Number.isFinite(z))throw new Error('Invalid coastal tree position');
 return {variant:Math.min(ORIGINAL_VARIANT_COUNT-1,Math.floor(coordinateHash(x,z,11)*ORIGINAL_VARIANT_COUNT)),widthScale:.88+coordinateHash(x,z,971)*.26};
}
/**
 * Painted by the processor, not the graphics card (`willReadFrequently`). The trees are about 100,000
 * short strokes; a browser that hands them to the graphics card queues them all in front of the first
 * picture of the road, which held it up by more than five seconds where the card is slow.
 */
function paintVariantCanvas(index:number){
 const size=TEXTURE_SIZE,canvas=document.createElement('canvas');canvas.width=size;canvas.height=size;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw new Error('Canvas 2D is required for procedural coastal foliage.');
 paintFoliageVariant(index,ctx,size);return canvas;
}
/** Vertical planes each crown is made of, crossing on the tree's axis. */
export const CROWN_PLANES=3;
/**
 * The crossed planes of one crown as a single mesh, so a tree is one instance. The normals are
 * those of a rounded crown (outward at the rim, up in the middle and toward the top), not of the
 * flat planes: with plane normals one plane of a tree was fully lit and the next one black,
 * and the light jumped as the camera or the sun moved.
 */
export function crownGeometry(width:number,height:number):{positions:number[];normals:number[];uvs:number[];indices:number[]}{
 const positions:number[]=[],normals:number[]=[],uvs:number[]=[],indices:number[]=[],columns=2,rows=2;
 for(let plane=0;plane<CROWN_PLANES;plane++){
  const angle=plane*Math.PI/CROWN_PLANES,dx=Math.cos(angle),dz=Math.sin(angle),first=positions.length/3;
  for(let row=0;row<=rows;row++)for(let column=0;column<=columns;column++){
   const l=column/columns*2-1,v=row/rows,out=l*.9,up=.45+.55*v,length=Math.hypot(out,up);
   positions.push(dx*l*width/2,(v-.5)*height,dz*l*width/2);normals.push(dx*out/length,up/length,dz*out/length);uvs.push(column/columns,v);
  }
  for(let row=0;row<rows;row++)for(let column=0;column<columns;column++){const a=first+row*(columns+1)+column,b=a+columns+1;indices.push(a,a+1,b,a+1,b+1,b);}
 }
 return {positions,normals,uvs,indices};
}
function crownMesh(scene:Scene,name:string,width:number,height:number):Mesh{
 const mesh=new Mesh(name,scene),data=new VertexData();Object.assign(data,crownGeometry(width,height));data.applyToMesh(mesh);return mesh;
}
/** Where the painted crown of each pointed conifer ends and how wide it is there, as shares of the card (by species index; the open-crowned pines have none). */
export const CONIFER_CROWNS:Readonly<Record<number,{readonly bottom:number;readonly halfWidth:number}>>=Object.fromEntries([...VARIANTS,...MOUNTAIN_CONIFERS].map(spec=>[FOLIAGE_SPECIES.findIndex(s=>s.key===spec.key),{bottom:spec.crownBottom,halfWidth:spec.crownHalfWidth}]));
/** Bark colour of each species (display RGB, 0..1), for the shared trunk mesh. */
export const FOLIAGE_BARK:readonly Rgb[]=[...VARIANTS,...BROADLEAF_VARIANTS,...PINE_VARIANTS,...SHRUB_VARIANTS,...MOUNTAIN_CONIFERS,...MOUNTAIN_PINES,...MOUNTAIN_BROADLEAF]
 .map(spec=>mix(spec.palette.bark,spec.palette.barkLight,.3)).map(([r,g,b])=>[r/255,g/255,b/255] as const);
/** A tree's own shade, 0.82 to 1.12 with a slight warm or cool lean, fixed by its position. */
export function treeTint(x:number,z:number):Rgb{
 const light=.82+.3*coordinateHash(x,z,53),warm=(coordinateHash(x,z,409)-.5)*.14;return [light*(1+warm),light,light*(1-warm)];
}
export function createCoastalFoliage(scene:Scene,parent:TransformNode):CoastalFoliageVisuals{
 const materials:StandardMaterial[]=[],textures:DynamicTexture[]=[],foliage:Mesh[]=[];let trunk:Mesh|null=null;
 try{
  const barkMaterial=new StandardMaterial('cedar-bark',scene);barkMaterial.diffuseColor=Color3.White();barkMaterial.specularColor=Color3.Black();materials.push(barkMaterial);
  for(const [index,spec] of FOLIAGE_SPECIES.entries()){
   const texture=dynamicTextureFromPainted(scene,`original-procedural-${spec.key}`,paintVariantCanvas(index));textures.push(texture);
   const material=new StandardMaterial(`coastal-conifer-foliage-${spec.key}`,scene);material.diffuseColor=Color3.White();material.emissiveColor=new Color3(.018,.032,.021);material.specularColor=Color3.Black();material.backFaceCulling=false;material.diffuseTexture=texture;material.useAlphaFromDiffuseTexture=true;material.transparencyMode=Material.MATERIAL_ALPHATEST;material.alphaCutOff=.33;materials.push(material);
   const mesh=crownMesh(scene,`forest-foliage-${spec.key}`,spec.cardWidthM,CARD_HEIGHT);mesh.material=material;mesh.parent=parent;mesh.isPickable=false;foliage.push(mesh);
  }
  trunk=MeshBuilder.CreateCylinder('forest-trunks',{height:20,diameterTop:.05,diameterBottom:.64,tessellation:7},scene);trunk.material=barkMaterial;trunk.parent=parent;trunk.isPickable=false;
  return {barkMaterial,materials,textures,foliage,trunk,meshes:[...foliage,trunk],cardsPerTree:1,variantCount:FOLIAGE_SPECIES.length};
 }catch(error){
  trunk?.dispose();for(const mesh of foliage)mesh.dispose();for(const material of materials)material.dispose();for(const texture of textures)texture.dispose();throw error;
 }
}

export function coastalFoliageAtlasPreview():HTMLCanvasElement{
 const canvas=document.createElement('canvas');canvas.width=28+FOLIAGE_SPECIES.length*320;canvas.height=350;const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Canvas 2D is required for procedural coastal foliage.');
 ctx.fillStyle='#87a8b8';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#5d743f';ctx.fillRect(0,304,canvas.width,46);
 FOLIAGE_SPECIES.forEach((spec,index)=>{
  const x=28+index*320,painted=paintVariantCanvas(index);ctx.drawImage(painted,x,16,288,288);ctx.fillStyle='rgba(20,32,29,.82)';ctx.fillRect(x,310,288,28);ctx.fillStyle='#eef5ed';ctx.font='13px sans-serif';ctx.fillText(spec.label,x+9,328);
 });
 return canvas;
}
