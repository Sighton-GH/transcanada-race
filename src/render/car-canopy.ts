import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import type {CarShape} from './car-body';
import type {CarKit} from './car-kit';
import type {SurfaceData} from './car-surfaces';
import {visualIndices} from './mesh-geometry';

export interface CanopyMaterials{glass:PBRMaterial;paint:PBRMaterial;gloss:PBRMaterial;carbon:PBRMaterial;lining:PBRMaterial;}
type Finish='glass'|'paint'|'gloss'|'carbon'|'none';
type Filled=SurfaceData&{normals:number[]};
/** Half width of the windscreen pillar and of the roof's edge, as a share of the way across. */
const PILLAR=.055;
/** The side glass ends this share of the length behind the foot of the windscreen, in a dark corner that carries the mirror. */
const SAIL=.05;
/** Glass, pillars and roof from one surface, so that no gap shows between them; behind all that is not glass, a lining for the cabin. */
export function buildCanopy(kit:CarKit,shape:CarShape,m:CanopyMaterials):{glass:Mesh}{
 const {design,length,def}=shape,c=design.canopy,open=design.openRoof,{grade}=kit,dark=c.pillars==='black'?'gloss' as const:'paint' as const;
 // Stations from the tail to the foot of the windscreen, with a line on every edge between two finishes.
 const edges=open?[c.header,c.header+.006,c.front-.006,c.front]:[c.end,c.rearGlassEnd,c.rearHeader-.012,c.rearHeader,c.sideEnd,...[c.pillar,...c.pillars2??[]].flatMap(at=>[at-.009,at+.009]),c.header-.016,c.header,c.front-SAIL,c.front-.006,c.front],step=[.075,open?.03:.04,.018][grade]!;
 const stations=[...new Set(edges)].sort((a,b)=>a-b).flatMap((s,i,all)=>{const next=all[i+1];if(next===undefined)return[s];const n=Math.max(1,Math.round((next-s)/(s>=c.header&&grade===2?.0105:step)));return Array.from({length:n},(_,k)=>s+(next-s)*k/n);});
 const top=[2,4,8][grade]!,sides=[1,3,6][grade]!,seal=1.94;
 const across=[...Array.from({length:top+1},(_,i)=>i/top*(1-PILLAR)),1,1+PILLAR,...Array.from({length:sides},(_,i)=>1+PILLAR+(seal-1-PILLAR)*(i+1)/sides),2];
 const finish=(t:number,s:number):Finish=>{
  if(open){if(s<c.header)return 'none';if(t>1+PILLAR)return 'none';if(t>1-PILLAR)return dark;return s>c.front-.006||s<c.header+.006?'gloss':'glass';}
  if(t<1-PILLAR){// The top: tail, rear screen, roof, windscreen.
   if(s<c.rearGlassEnd)return 'paint';if(s<c.rearHeader-.012)return 'glass';if(s<c.rearHeader)return 'gloss';
   if(s<c.header-.016)return c.roofFinish==='glass'?'glass':c.roofFinish==='black'?'gloss':c.roofFinish;
   return s<c.header||s>c.front-.006?'gloss':'glass';
  }
  if(t<1+PILLAR)return s>c.header-.016?dark:s<c.sideEnd?c.quarter==='carbon'?'carbon':c.quarter==='black'?'gloss':'paint':c.roofFinish==='paint'?'paint':'gloss';
  if(s>c.front-SAIL)return 'gloss';
  if(s<c.sideEnd)return c.quarter==='black'?'gloss':c.quarter;if(t>seal)return 'gloss';if([c.pillar,...c.pillars2??[]].some(at=>Math.abs(s-at)<.009))return 'gloss';
  return 'glass';
 };
 const sheets=new Map<Finish|'lining',Filled>(),sheet=(name:Finish|'lining')=>{let data=sheets.get(name);if(!data)sheets.set(name,data={positions:[],normals:[],uvs:[],indices:[]});return data;};
 const place=(t:number,s:number)=>shape.canopyAt(t,s*length),e=.004;
 const normal=(t:number,s:number):[number,number,number]=>{
  const lowT=Math.max(0,t-e),highT=Math.min(2,t+e),lowS=Math.max(c.end+1e-4,s-e/4),highS=Math.min(c.front-1e-4,s+e/4),a=place(lowT,s),b=place(highT,s),p=place(t,lowS),q=place(t,highS),u=[b[0]-a[0],b[1]-a[1],b[2]-a[2]] as const,v=[q[0]-p[0],q[1]-p[1],q[2]-p[2]] as const;
  const n:[number,number,number]=[v[1]*u[2]-v[2]*u[1],v[2]*u[0]-v[0]*u[2],v[0]*u[1]-v[1]*u[0]],l=Math.hypot(...n);if(l<1e-9)return[0,1,0];return t===0?[0,n[1]/Math.hypot(n[1],n[2]),n[2]/Math.hypot(n[1],n[2])]:[n[0]/l,n[1]/l,n[2]/l];
 };
 const points=stations.map(s=>across.map(t=>({p:place(t,s),n:normal(t,s)})));
 const quad=(data:Filled,corners:readonly {p:readonly [number,number,number];n:readonly [number,number,number]}[],side:number,out:boolean,lift:number)=>{
  const start=data.positions.length/3;for(const {p,n} of corners){data.positions.push(side*(p[0]+n[0]*lift),p[1]+n[1]*lift-def.cogHeightM,p[2]+n[2]*lift);data.normals.push(side*(out?1:-1)*n[0],(out?1:-1)*n[1],(out?1:-1)*n[2]);data.uvs.push(0,0);}
  const flip=(side>0)===out;
  for(const [a,b,d] of [[0,1,2],[1,3,2]] as const){const P=(k:number)=>data.positions.slice((start+k)*3,(start+k)*3+3),A=P(a),B=P(b),D=P(d),u=[B[0]!-A[0]!,B[1]!-A[1]!,B[2]!-A[2]!],v=[D[0]!-A[0]!,D[1]!-A[1]!,D[2]!-A[2]!],size=Math.hypot(u[1]!*v[2]!-u[2]!*v[1]!,u[2]!*v[0]!-u[0]!*v[2]!,u[0]!*v[1]!-u[1]!*v[0]!);if(size<4e-7)continue;if(flip)data.indices.push(start+a,start+d,start+b);else data.indices.push(start+a,start+b,start+d);}
 };
 for(let i=0;i<stations.length-1;i++)for(let j=0;j<across.length-1;j++){
  const kind=finish((across[j]!+across[j+1]!)/2,(stations[i]!+stations[i+1]!)/2);if(kind==='none')continue;
  const corners=[points[i]![j]!,points[i]![j+1]!,points[i+1]![j]!,points[i+1]![j+1]!];
  for(const side of [-1,1]){quad(sheet(kind),corners,side,true,0);if(kind!=='glass'&&grade===2&&stations[i]!>=c.rearHeader-.05)quad(sheet('lining'),corners,side,false,-.004);}
 }
 for(const data of sheets.values())data.indices=visualIndices(data.indices);
 const use={paint:m.paint,gloss:m.gloss,carbon:m.carbon,lining:m.lining,glass:m.glass};let glass!:Mesh;
 for(const [name,data] of sheets){if(name==='none'||!data.indices.length)continue;const mesh=kit.surface(name==='glass'?'swept-glazing':name==='lining'?'cabin-lining':name==='paint'&&!open?'curved-roof-panel':`canopy-${name}`,data,use[name]);if(name==='glass')glass=mesh;}
 return{glass};
}
