import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import {SkinFinder} from './car-body';
import type {SurfaceData} from './car-surfaces';
import {DENT_ACROSS,DENT_ALONG} from '../vehicles/damage';
import {deformBody,type BodyFrame,type DamageZones} from './damage-shape';

/** From how hard a hit on one end the screen there cracks (looks only). */
export const CRACKS_FROM=.38;
/** What is left of the light of the lamps at one end: they hold through a knock, go dim behind broken covers, and out in a heavy crash. */
export function lampsLeft(hit:number):number{return hit<.30?1:hit<.55?.35:0;}
/** How much of its shine the paint has lost to dust and scratches, 0 to 1. */
export const scuffed=(zones:DamageZones)=>Math.min(1,Math.max(0,zones.body-.12)/.7);
/**
 * Cracks that run out from where something struck a screen, joined by a few broken rings: thin strips on the glass itself, seen
 * from both sides. The same car always breaks in the same way.
 */
export function crackLines(glass:{positions:ArrayLike<number>;indices:ArrayLike<number>},end:'front'|'rear',seed:number):SurfaceData|null{
 const finder=new SkinFinder(glass.positions,glass.indices),p=glass.positions;let low=Infinity,high=-Infinity,wide=0;
 for(let i=0;i<p.length;i+=3){low=Math.min(low,p[i+1]!);high=Math.max(high,p[i+1]!);wide=Math.max(wide,Math.abs(p[i]!));}
 let s=(seed>>>0)||1;const random=()=>{s=(Math.imul(s,48271)+11)>>>0;return s/4294967296;};
 const cx=(end==='front'?.30:-.25)*wide,cy=low+(high-low)*.46,positions:number[]=[],indices:number[]=[],uvs:number[]=[];
 const strip=(points:readonly (readonly [number,number])[],width:number)=>{
  for(let i=0;i<points.length-1;i++){
   const a=points[i]!,b=points[i+1]!,length=Math.hypot(b[0]-a[0],b[1]-a[1])||1,nx=-(b[1]-a[1])/length*width/2,ny=(b[0]-a[0])/length*width/2,thin=1-i/points.length*.7,end4=[[a[0]-nx*thin,a[1]-ny*thin],[a[0]+nx*thin,a[1]+ny*thin],[b[0]+nx*thin,b[1]+ny*thin],[b[0]-nx*thin,b[1]-ny*thin]] as const;
   const found=end4.map(([x,y])=>finder.find(end,x,y));if(found.some(hit=>!hit||Math.abs(hit.normal[2])<.12))continue;
   for(const side of [1,-1]){const start=positions.length/3;for(const hit of found){const {position:q,normal:n}=hit!,out=(n[2]*(end==='front'?1:-1)>0?1:-1)*side*.0035;positions.push(q[0]+n[0]*out,q[1]+n[1]*out,q[2]+n[2]*out);uvs.push(0,0);}
    const P=(k:number)=>positions.slice((start+k)*3,(start+k)*3+3),A=P(0),B=P(1),C=P(2),u=C.map((v,k)=>v-A[k]!),v=B.map((w,k)=>w-A[k]!),z=u[0]!*v[1]!-u[1]!*v[0]!,facing=z*(end==='front'?1:-1)*side>0;indices.push(...(facing?[0,1,2,0,2,3]:[0,2,1,0,3,2]).map(i4=>start+i4));}
  }
 };
 const rays=13,ends:(readonly [number,number])[][]=[];
 for(let i=0;i<rays;i++){
  let angle=(i+random()*.7)/rays*Math.PI*2,x=cx,y=cy;const reach=wide*(.35+.9*random()),steps=6,points:[number,number][]=[[x,y]];
  for(let k=1;k<=steps;k++){angle+=(random()-.5)*.38;x+=Math.cos(angle)*reach/steps;y+=Math.sin(angle)*reach/steps*.8;points.push([x,y]);}strip(points,.0036);ends.push(points);
 }
 for(const k of [1,2,3])for(let i=0;i<rays;i++)if(random()<[0,.95,.62,.35][k]!){const a=ends[i]![k]!,b=ends[(i+1)%rays]![k]!;strip([a,[(a[0]+b[0])/2*.98+cx*.02,(a[1]+b[1])/2*.98+cy*.02],b],.0026);}
 return indices.length?{positions,indices,uvs}:null;
}

/** How strongly a side is scratched at a place along the car (0 tail, 1 nose), from where it was hit. */
export function scratched(dents:readonly number[]|undefined,side:-1|1,along:number):number{
 if(!dents)return 0;let most=0;const column=side<0?0:DENT_ACROSS-1,row=along*(DENT_ALONG-1);
 for(let j=0;j<DENT_ALONG;j++){
  // An end that was pushed in over its whole width was not rubbed.
  const rubbed=dents[column+DENT_ACROSS*j]!-dents[(side<0?1:DENT_ACROSS-2)+DENT_ACROSS*j]!;most=Math.max(most,rubbed*Math.max(0,1-Math.abs(j-row)/1.7));
 }
 return Math.min(1,most*24);
}
const STREAKS=11,STREAK_STEP_M=.09;
/**
 * Bare metal where a barrier or another car rubbed along the side: thin streaks on the paint, more of them the harder it rubbed.
 * They bend with the bodywork. The same car always gets the same ones.
 */
export class Scratches{
 private readonly finder:SkinFinder;
 constructor(positions:ArrayLike<number>,indices:ArrayLike<number>,private readonly frame:BodyFrame,private readonly seed:number){this.finder=new SkinFinder(positions,indices);}
 on(side:-1|1,zones:DamageZones):(SurfaceData&{normals:number[]})|null{
  const {frame,finder}=this,view=side<0?'left':'right',height=frame.maxY-frame.minY,base:number[]=[],normals:number[]=[],indices:number[]=[],uvs:number[]=[];
  if(!zones.dents?.some((v,i)=>v>.002&&i%DENT_ACROSS===(side<0?0:DENT_ACROSS-1)&&i<DENT_ACROSS*DENT_ALONG))return null;
  let s=(this.seed>>>0)||1;const random=()=>{s=(Math.imul(s,48271)+11)>>>0;return s/4294967296;};
  for(let k=0;k<STREAKS;k++){
   const from=(k+random())/STREAKS,y=frame.minY+height*(.30+.30*random()),slope=(random()-.5)*.03,half=.003+.012*random()**2;
   for(let z=frame.minZ;z<frame.maxZ;z+=STREAK_STEP_M){
    const gap=random()<.14,level=scratched(zones.dents,side,(z-frame.minZ)/(frame.maxZ-frame.minZ));if(gap||level<=from*.9)continue;
    const wide=half*(.4+level),at=(h:number,u:number)=>finder.find(view,z+u,y+slope*(z+u)+h),four=[at(-wide,0),at(wide,0),at(wide,STREAK_STEP_M),at(-wide,STREAK_STEP_M)];
    // Not over a wheel arch or a gap: there the skin jumps inwards.
    if(four.some(p=>!p||Math.abs(p.normal[0])<.35)||Math.max(...four.map(p=>Math.abs(p!.position[0])))-Math.min(...four.map(p=>Math.abs(p!.position[0])))>.03)continue;
    const start=base.length/3;for(const p of four){const n=p!.normal,out=n[0]*side>0?1:-1;base.push(p!.position[0]+n[0]*out*.004,p!.position[1]+n[1]*out*.004,p!.position[2]+n[2]*out*.004);normals.push(n[0]*out,n[1]*out,n[2]*out);uvs.push(0,0);}
    indices.push(...(side<0?[0,1,2,0,2,3]:[0,2,1,0,3,2]).map(i=>i+start));
   }
  }
  if(!indices.length)return null;const positions=deformBody(base,[],frame,zones);return{positions,indices,uvs,normals};
 }
}
/** Gives a mesh another shape altogether. */
export function setShape(mesh:Mesh,{positions,indices,uvs,normals}:SurfaceData&{normals:number[]}):void{const data=new VertexData();data.positions=positions;data.indices=indices;data.uvs=uvs;data.normals=normals;data.applyToMesh(mesh,true);}
