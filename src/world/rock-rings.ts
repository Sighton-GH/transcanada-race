// taper, shear, bedding, rounding, crown pitch
export const stoneForms=[
 [ .75,.18,.03,.06,.22],[.86,-.12,.08,0,-.18],[.68,.25,.06,.05,.09],
 [.94,.04,.14,0,.05],[.86,-.08,.13,0,.02],[.95,.01,.11,0,-.07],
 [.56,.03,0,.33,.02],[.65,-.05,.01,.28,.05],
 [.93,.04,.04,0,.08],[.82,-.06,.025,0,-.09],
] as const;
export function rockRings(form:number,lod:number){
 const [taper,shear,bedding,round,pitch]=stoneForms[form];
 const count=[1,2,4][lod],rings:number[][]=[];
 for(let j=0;j<=count;j++){
   const t=j/count,w=Math.min(1,1-(1-taper)*t+round*Math.sin(Math.PI*t)-(j%2?bedding:0));
   const ring:number[]=[];
   for(let i=0;i<4;i++){
     const x=i===0||i===3?-1:1,z=i<2?-1:1;
     const chip=1-.085*(1+Math.sin(form*17+i*4+j));
     ring.push(x*w*chip+shear*t,-1+t*(1.78+pitch*x+.075*z),z*w*(.95+.05*Math.sin(j+i+form)));
   }
   rings.push(ring);
 }
 return rings;
}
export const stoneAtlas=stoneForms.map((_,i)=>[0,1,2].map(l=>rockRings(i,l)));
/** A small chip wholly inside one triangular facet. With barycentric
 * coordinates the three support points sit exactly on the drawn plane. */
export function restingChip(a:number[],b:number[],c:number[],rise:number){
 const mix=(u:number,v:number,h:number)=>a.map((x,i)=>x+u*(b[i]-x)+v*(c[i]-x)+(i===1?h:0));
 return [mix(.12,.12,0),mix(.7,.14,0),mix(.19,.68,0),
   mix(.21,.2,rise*.77),mix(.54,.22,rise),mix(.26,.49,rise*.85)];
}
export const chipFaces=[[3,4,5],[0,1,4],[0,4,3],[1,2,5],[1,5,4],[2,0,3],[2,3,5]];
