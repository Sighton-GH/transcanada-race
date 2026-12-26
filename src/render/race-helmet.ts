import {Vector3} from '@babylonjs/core/Maths/math.vector';
import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {CarKit} from './car-kit';
import {gridSurface} from './car-surfaces';

/** From rolled lower seal to crown. Each row gives the front height,
 * half breadth, rear reach, chin/brow reach and rise towards the nape.
 * The shield replaces the front of the shell between its two gaskets. */
const profile=[
 [-.145,0,0,0,0],[-.144,.091,.098,.161,.066],[-.138,.097,.104,.167,.066],
 [-.086,.114,.132,.171,.043],[-.069,.119,.139,.163,.036],
 [-.061,.120,.140,.159,.035],[-.054,.121,.141,.158,.034],
 [.027,.119,.140,.142,.005],[.034,.119,.139,.143,.004],
 [.062,.113,.131,.130,0],[.067,.111,.129,.128,0],
 [.091,.097,.113,.109,0],[.112,.076,.092,.082,0],
 [.129,.045,.054,.046,0],[.136,0,0,0,0]
] as const;
export function helmetShell(kit:CarKit,x:number,y:number,z:number,shell:PBRMaterial,glass:PBRMaterial,edge:PBRMaterial,band:PBRMaterial,panels=false){
 const n=[8,12,32][kit.grade]!;
 const point=(i:number,a:number)=>{
  const [h,w,rear,front,rise]=profile[i]!,c=Math.cos(a),s=Math.sin(a);
  const ridge=i===9||i===10?.008*Math.cos(6*a)-.004*Math.cos(3*a):0;
  const corner=i>=4&&i<=6?.016*Math.max(0,1-4*Math.abs(c))**2:0;
  const height=h+rise*(1-c)*.5+ridge+corner;
  return kit.local(x+w*s*(1+.13*c*c),y+height,z+c*(c>0?front:rear)*(1+(i<9?.16:.04)*s*s));
 };
 for(let i=0;i<profile.length-1;i++){
  const opening=i>=5&&i<=7;
  for(const front of opening?[true,false]:[true]){
   const angle=(u:number)=>Math.PI*((opening?(front?0:1):0)+(u-.5)*(opening?1:2));
   const finish=opening&&front?(i===6?glass:edge):i===9?band:i<=1?edge:shell;
   const mark=panels&&finish===shell?({2:1,6:2,8:4,11:8} as Record<number,number>)[i]:0;
   const count=opening?n/2:n;
   const data=gridSurface(1,count,(u,v)=>point(i+v,angle(u)),u=>new Vector3(Math.sin(angle(u)),i===0?-1:i>=10?1:0,Math.cos(angle(u))));
   // Continue the curvature across material seams, especially the painted
   // ridge. Leave the projecting chin and rubber seal with a crisp break.
   const normals:number[]=[];
   for(const row of [i,i+1])for(let j=0;j<=count;j++){
    const a=angle(j/count),p=point(row,a);
    const across=point(row,a+.01).subtract(point(row,a-.01));
    const normal=row===14?Vector3.Up():i===0?Vector3.Down():
     Vector3.Cross(across,i<5?point(i+1,a).subtract(point(i,a)):
      point(row+1,a).subtract(p).normalize().add(p.subtract(point(row-1,a)).normalize())).normalize();
    normals.push(normal.x,normal.y,normal.z);
   }
   kit.surface(mark?'helmet-panel-'+mark:finish===glass?'driver-visor':'driver-helmet',{...data,normals},finish);
  }
 }
 if(!kit.grade)return;
 for(const s of [-1,1]){
  const turn=[0,0,Math.PI/2] as const;
  kit.cylinder('shield-hinge',.038,.009,[x+s*.12,y+.012,z+.006],edge,{turn,sides:kit.grade===2?16:8});
  kit.cylinder('shield-fastener',.017,.004,[x+s*.125,y+.012,z+.006],band,{turn,sides:8});
  if(kit.grade===2){
   kit.cylinder('shield-stop',.011,.008,[x+s*.118,y-.021,z+.023],edge,{turn,sides:8});
   for(const a of [.61,.75,.89]){
    const at=Vector3.Lerp(point(2,s*a),point(3,s*a),.54);
    kit.box('chin-vent',[.006,.025,.005],[at.x,at.y,at.z],edge,{relative:true,turn:[.14,s*(a+.1),-s*.31]});
   }
  }
 }
 kit.box('shield-latch',[.021,.016,.009],[x,y-.061,z+.161],edge,{turn:[-.2,0,0]});
}
