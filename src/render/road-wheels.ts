import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {CarKit} from './car-kit';
import {joinSurfaces,tyreSurface,type SurfaceData} from './car-surfaces';
import {dish,spoke,spokes} from './car-wheels';
import {visualIndices} from './mesh-geometry';

export interface RoadWheelMaterials{rubber:PBRMaterial;alloy:PBRMaterial;dark:PBRMaterial;}
/** One wheel: where it stands, which of the four sprung corners it follows, and whether it steers. */
export interface WheelSeat{x:number;z:number;as:0|1|2|3;front:boolean;/** Two tyres side by side. */dual?:boolean;}
export interface RoadWheel{steer:TransformNode;spin:TransformNode;front:boolean;as?:number;}
export type RoadWheelStyle='five'|'multi'|'steel'|'twin'|'petal'|'truck';
/** A tyre as a plain band with its two walls. */
function plainTyre(radius:number,width:number,segments:number):SurfaceData{
 const positions:number[]=[],indices:number[]=[],uvs:number[]=[],ring=[[-.5,.745],[-.48,1],[.48,1],[.5,.745]] as const;
 for(let i=0;i<=segments;i++){const a=i/segments*Math.PI*2;for(const [x,r] of ring){positions.push(x*width,Math.cos(a)*radius*r,Math.sin(a)*radius*r);uvs.push(0,0);}}
 for(let i=0;i<segments;i++)for(let j=0;j<3;j++){const a=i*4+j,b=a+1,c=a+4,d=c+1;indices.push(a,c,b,b,c,d);}return{positions,indices:visualIndices(indices),uvs};
}
/** Round holes in a pressed steel wheel, standing just off its face. */
function holes(count:number,at:number,size:number,x:number,side:number):SurfaceData{
 const positions:number[]=[],indices:number[]=[],uvs:number[]=[],n=7;
 for(let i=0;i<count;i++){const a=i/count*Math.PI*2,start=positions.length/3;positions.push(side*x,Math.cos(a)*at,Math.sin(a)*at);uvs.push(0,0);for(let k=0;k<n;k++){const b=k/n*Math.PI*2;positions.push(side*x,Math.cos(a)*at+Math.cos(b)*size,Math.sin(a)*at+Math.sin(b)*size);uvs.push(0,0);}
  for(let k=0;k<n;k++){const p=start+1+k,q=start+1+(k+1)%n;if(side>0)indices.push(start,q,p);else indices.push(start,p,q);}}
 return{positions,uvs,indices};
}
export function buildRoadWheels(kit:CarKit,radius:number,width:number,seats:readonly WheelSeat[],style:RoadWheelStyle,m:RoadWheelMaterials):RoadWheel[]{
 const R=radius,{grade}=kit,truck=style==='truck',many=truck&&seats.length>6,segments=grade===0?many?10:12:many?16:20;
 return seats.map(({x,z,as,front,dual},i)=>{
  const side=Math.sign(x)||1,steer=new TransformNode('road-wheel-steer',kit.scene);steer.parent=kit.root;steer.position.set(x,R-kit.cog,z);const spin=new TransformNode('road-wheel-spin',kit.scene);spin.parent=steer;
  const tyre=(at:number,inner=false)=>{const data=grade===0||inner?plainTyre(R,grade===0&&dual?width*1.7:width,segments):tyreSurface(R,width/1.035,segments,1);for(let k=0;k<data.positions.length;k+=3)data.positions[k]!+=at;return data;};
  kit.surface('road-tyre',dual&&grade>0?joinSurfaces([tyre(0),tyre(-side*(width+.05),true)]):tyre(grade===0&&dual?-side*width*.35:0),m.rubber,spin);
  const lip=width*.44+.004,metal:SurfaceData[]=[];
  if(grade===0){kit.surface('road-wheel',dish([[R*.775,lip+.004],[R*.72,lip-.02],[R*.30,truck&&front?lip+.03:lip-.05],[.001,truck&&front?lip+.06:lip-.03]],side,segments),m.alloy,spin);}
  else if(truck){
   // The steering wheels' centres stand out, the drive wheels' lie deep.
   const face=front?lip+.02:lip-.16,rim=R*.60;
   metal.push(dish([[R*.76,lip-.02],[R*.765,lip],[R*.72,lip-.01],[rim,lip-.05],[rim*.96,face-.03],[R*.34,face],[R*.30,face+.05],[R*.20,face+.09],[.001,face+.10]],side,segments));
   kit.surface('road-wheel',joinSurfaces(metal),m.alloy,spin);kit.surface('wheel-holes',holes(8,R*.47,R*.055,face-.012,side),m.dark,spin);
  }else if(style==='steel'){
   metal.push(dish([[R*.755,lip-.012],[R*.765,lip],[R*.735,lip-.004],[R*.70,lip-.045],[R*.66,lip-.05],[R*.50,lip-.02],[R*.30,lip-.028],[R*.22,lip-.006],[.001,lip-.004]],side,segments));
   kit.surface('road-wheel',joinSurfaces(metal),m.alloy,spin);kit.surface('wheel-holes',holes(12,R*.58,R*.055,lip-.029,side),m.dark,spin);
  }else{
   metal.push(dish([[R*.755,lip-.012],[R*.768,lip],[R*.735,lip-.004],[R*.715,lip-.05]],side,segments));
   for(const s of spokes(style,true))metal.push(spoke(R,s,lip-.010,.020,side,1));
   metal.push(dish([[R*.20,lip-.032],[R*.16,lip-.018],[.001,lip-.016]],side,10));
   kit.surface('road-wheel',joinSurfaces(metal),m.alloy,spin);
   // Dark behind the spokes, and the brake disc.
   kit.surface('wheel-back',dish([[R*.74,lip-.075],[.001,lip-.075]],side,14),m.dark,spin);
  }
  return i===as?{steer,spin,front}:{steer,spin,front,as};
 });
}
