import {Vector3} from '@babylonjs/core/Maths/math.vector';
import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {CarKit} from './car-kit';

/** Rings from the chin to the crown. Front facets between the gaskets
 * belong exclusively to the visor, so the shell cannot show through. */
export function helmetShell(kit:CarKit,x:number,y:number,z:number,shell:PBRMaterial,glass:PBRMaterial,edge:PBRMaterial,band:PBRMaterial,panels=false){
 const n=[8,12,24][kit.grade]!,rings=[
  [-.132,0,0,0],[-.132,.090,.103,.143],[-.082,.114,.133,.165],
  [-.050,.12,.14,.155],[-.043,.12,.14,.155],[.032,.12,.14,.15],
  [.039,.12,.14,.15],[.075,.112,.131,.135],[.080,.111,.130,.134],
  [.110,.085,.10,.10],[.129,.052,.060,.062],[.136,0,0,0]
 ] as const;
 const point=(i:number,a:number)=>{
  const [h,w,rear,front]=rings[i]!,c=Math.cos(a);
  const ridge=i===7||i===8?.012*Math.cos(6*a)-.005*Math.cos(3*a):0;
  return kit.local(x+w*Math.sin(a),y+h+ridge,z+c*(c>0?front:rear));
 };
 for(let i=0;i<rings.length-1;i++){
  const opening=i>=3&&i<=5;
  for(const front of opening?[true,false]:[true]){
   const angle=(u:number)=>Math.PI*((opening?(front?0:1):0)+(u-.5)*(opening?1:2));
   const finish=opening&&front?(i===4?glass:edge):i===7?band:shell;
   // Keep the chin band, temple, brow and crown separate until each
   // instance selects its finishes. All four reuse existing shell vertices.
   const mark=panels&&finish===shell?({1:1,4:2,6:4,9:8} as Record<number,number>)[i]:0;
   kit.grid(mark?'helmet-panel-'+mark:finish===glass?'driver-visor':'driver-helmet',finish,1,opening?n/2:n,
    (u,v)=>point(i+v,angle(u)),u=>new Vector3(Math.sin(angle(u)),i===0?-1:i>=8?1:0,Math.cos(angle(u))));
  }
 }
 if(kit.grade)for(const s of [-1,1])kit.box('chin-vent',[.034,.008,.006],[x+s*.024,y-.081,z+.161],edge,{turn:[0,s*.24,0]});
}
