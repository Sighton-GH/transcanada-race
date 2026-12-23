import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {axlePositions,type CarDesign} from './car-design';
import type {CarKit} from './car-kit';
import {annulusSurface,joinSurfaces,tyreSurface,type SurfaceData} from './car-surfaces';
import {visualIndices} from './mesh-geometry';
import type {VehicleDefinition} from '../vehicles/types';

/** Width of the tyres and how far they stand in from the middle of the track: wider behind, as on a car with this much power. */
export const TYRES={front:{width:.250,inset:.047},rear:{width:.318,inset:.022}} as const;
export interface Spoke{angle:number;/** Turn from the hub to the rim, radians. */sweep:number;from:number;to:number;/** Width at the hub and the rim, shares of the radius. */inner:number;outer:number;}
/** One spoke with a raised middle: `face` is how far out the rim's edge is, `dish` how much deeper the hub lies. */
export function spoke(radius:number,{angle,sweep,from,to,inner,outer}:Spoke,face:number,dish:number,side:number,steps:number):SurfaceData{
 const positions:number[]=[],indices:number[]=[],uvs:number[]=[],across=[-1,-.62,.62,1],stride=6;
 for(let i=0;i<=steps;i++){
  const t=i/steps,r=radius*(from+(to-from)*t),a=angle+sweep*t*t,half=radius*(inner+(outer-inner)*t)/2,x=face-dish*(1-t)**1.6;
  const at=(k:number,dx:number)=>{const b=a+k*half/r;positions.push(side*(x+dx),Math.cos(b)*r,Math.sin(b)*r);uvs.push(t,k);};
  at(across[0]!,-.010);at(across[1]!,.006);at(across[2]!,.006);at(across[3]!,-.010);at(.8,-.030);at(-.8,-.030);
 }
 for(let i=0;i<steps;i++)for(let j=0;j<stride;j++){const a=i*stride+j,b=i*stride+(j+1)%stride,c=a+stride,d=b+stride;if(side>0)indices.push(a,c,b,b,c,d);else indices.push(a,b,c,b,d,c);}
 return{positions,indices:visualIndices(indices),uvs};
}
/** A ring that is not flat: from one radius and depth to another. */
export function dish(points:readonly (readonly [radius:number,x:number])[],side:number,segments:number,from=0,to=Math.PI*2):SurfaceData{
 const positions:number[]=[],indices:number[]=[],uvs:number[]=[],n=points.length;
 for(let i=0;i<=segments;i++){const a=from+(to-from)*i/segments;for(const [r,x] of points){positions.push(side*x,Math.cos(a)*r,Math.sin(a)*r);uvs.push(i/segments,r);}}
 for(let i=0;i<segments;i++)for(let j=0;j<n-1;j++){const a=i*n+j,b=a+1,c=a+n,d=b+n;if(side>0)indices.push(a,c,b,b,c,d);else indices.push(a,b,c,b,d,c);}
 return{positions,indices:visualIndices(indices),uvs};
}
export function spokes(style:CarDesign['wheel'],plain:boolean):Spoke[]{
 const list=(count:number,make:(angle:number,i:number)=>Spoke[])=>Array.from({length:count},(_,i)=>make(i/count*Math.PI*2,i)).flat(),one=(angle:number,inner:number,outer:number,sweep=0,from=.17,to=.755):Spoke=>({angle,sweep,from,to,inner,outer});
 switch(style){
  case 'twin':return list(5,a=>[one(a-.13,.075,.07,-.05),one(a+.13,.075,.07,.05)]);
  case 'split':return list(plain?6:7,a=>[one(a,.11,.09,0,.17,.46),one(a,.075,.05,.20,.40),one(a,.075,.05,-.20,.40)]);
  case 'turbine':return list(plain?9:13,a=>[one(a,.10,.13,.42)]);
  case 'multi':return list(plain?8:10,a=>[one(a-.07,.055,.05,-.05),one(a+.07,.055,.05,.05)]);
  case 'classic':return list(plain?8:10,a=>[one(a,.095,.065)]);
  case 'petal':return list(7,a=>[one(a,.13,.22,.26)]);
  case 'mesh':return list(plain?7:11,a=>[one(a,.06,.045,.30),one(a,.06,.045,-.30)]);
  case 'five':return list(5,a=>[one(a,.20,.13,-.08),one(a,.10,.05,.30,.36)]);
  case 'aero':return list(5,a=>[one(a,.16,.40,.10)]);
  case 'disc':return list(5,a=>[one(a,.22,.52,0)]);
 }
}
export interface Wheel{steer:TransformNode;spin:TransformNode;front:boolean;}
export interface WheelMaterials{rubber:PBRMaterial;alloy:PBRMaterial;steel:PBRMaterial;caliper:PBRMaterial;}
export function buildWheels(kit:CarKit,def:VehicleDefinition,design:CarDesign,m:WheelMaterials):Wheel[]{
 const wheels:Wheel[]=[],R=def.wheelRadiusM,axles=axlePositions(def),{grade}=kit,segments=[18,28,46][grade]!;
 for(const front of [true,false])for(const side of [-1,1]){
  const steer=new TransformNode('wheel-steering',kit.scene);steer.parent=kit.root;steer.position.set(side*def.trackM*.5,R-kit.cog,axles[front?0:1]);const spin=new TransformNode('wheel-spin',kit.scene);spin.parent=steer;
  const {width,inset}=TYRES[front?'front':'rear'],middle=-(inset+(front?Math.max(0,.995-def.widthM/2)*.9:0)),shift=(data:SurfaceData)=>{for(let i=0;i<data.positions.length;i+=3)data.positions[i]!+=side*middle;return data;};
  // Everything on the wheel's own axis; `lip` is how far out the rim's edge is from the middle of the tyre.
  const lip=width*.5*.9+.004,part=(name:string,data:SurfaceData,material:PBRMaterial)=>kit.surface(name,shift(data),material,spin);
  part('rounded-performance-tyre',tyreSurface(R,width/1.035,segments,grade),m.rubber);
  const covered=design.extras.includes('front-discs')&&front,style=covered?'disc':design.wheel,closed=style==='disc'||style==='aero',deep=style==='classic'||style==='mesh'?.05:front?.026:.045;
  const metal:SurfaceData[]=[dish([[R*.775,lip-.012],[R*.785,lip],[R*.765,lip+.002],[R*.745,lip-.006],[R*.735,lip-deep]],side,segments)];
  if(grade>0)metal.push(dish([[R*.735,lip-deep],[R*.70,lip-.13],[R*.70,-lip]],side,Math.round(segments*.7)));
  const face=lip-(style==='classic'||style==='mesh'?.03:.012),depth=closed?.012:front?.03:.055;
  for(const s of spokes(style,grade===0))metal.push(spoke(R,s,face,depth,side,[2,3,4][grade]!));
  metal.push(dish([[R*.20,face-depth-.012],[R*.19,face-depth+.008],[R*.15,face-depth+.012],[.001,face-depth+.013]],side,[8,14,24][grade]!));
  part('road-wheel',joinSurfaces(metal),m.alloy);
  if(grade>0){
   part('ventilated-brake-rotor',joinSurfaces([annulusSurface(R*.24,R*.63,.030,Math.round(segments*.8))].map(data=>{for(let i=0;i<data.positions.length;i+=3)data.positions[i]!+=side*(lip-.115);return data;})),m.steel);
   const pad=grade===2?6:3;
   const caliper=dish([[R*.40,lip-.075],[R*.47,lip-.062],[R*.62,lip-.062],[R*.68,lip-.078],[R*.68,lip-.16]],side,pad,Math.PI*(front?1.16:-.16),Math.PI*(front?1.46:.14));shift(caliper);kit.surface('fixed-brake-caliper',caliper,m.caliper,steer);
  }
  if(grade===2){
   // A locking nut in the middle, with a flat ring round it.
   const nut=kit.cylinder('centre-lock',R*.17,.022,[side*(face-depth+.016+middle),0,0],m.steel,{parent:spin,sides:6});nut.rotation.z=Math.PI/2;
   const ring=kit.cylinder('centre-ring',R*.24,.006,[side*(face-depth+.012+middle),0,0],m.steel,{parent:spin,sides:20});ring.rotation.z=Math.PI/2;
  }
  wheels.push({steer,spin,front});
 }
 return wheels;
}
