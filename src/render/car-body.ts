import {along,axlePositions,wheelArchRadius,type CarDesign} from './car-design';
import {visualIndices} from './mesh-geometry';
import type {SurfaceData} from './car-surfaces';
import type {VehicleDefinition} from '../vehicles/types';

type Point=readonly [x:number,y:number,z:number];
const smooth=(t:number)=>{const k=Math.max(0,Math.min(1,t));return k*k*k*(k*(k*6-15)+10);},smoothSlope=(t:number)=>t<=0||t>=1?0:30*t*t*(t-1)*(t-1);
const cross=(a:Point,b:Point):[number,number,number]=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export interface BodyDetail{rows:number;/** Columns of one half: under the glass, bonnet to shoulder, shoulder, side. */columns:readonly [number,number,number,number];arch:number;cap:number;}
export const BODY_FINE:BodyDetail={rows:74,columns:[4,6,7,8],arch:18,cap:4},BODY_NEAR:BodyDetail={rows:40,columns:[2,4,5,5],arch:12,cap:2},BODY_PLAIN:BodyDetail={rows:26,columns:[2,3,3,3],arch:8,cap:1};

/**
 * The outer skin of a racing car as one smooth surface, given by the lines of its design: metres, x to the right, y from the
 * ground, z to the nose. Every place on it can be asked for, so lamps, seams and glass lie on the skin itself.
 */
export class CarShape{
 readonly length:number;readonly half:number;readonly axles:readonly [number,number];
 constructor(readonly def:VehicleDefinition,readonly design:CarDesign){this.length=def.lengthM;this.half=def.widthM*.5;this.axles=axlePositions(def);}
 width(z:number){return this.half*along(this.design.plan,z/this.length);}
 deck(z:number){return along(this.design.deck,z/this.length);}
 crest(z:number){return Math.max(along(this.design.crest,z/this.length),this.deck(z)-.02);}
 sill(z:number){return along(this.design.sill,z/this.length);}
 waist(z:number){return Math.max(this.sill(z)+.03,Math.min(this.crest(z)-.05,along(this.design.waist,z/this.length)));}
 belt(z:number){return Math.min(along(this.design.canopy.belt,z/this.length),this.width(z)*(this.design.crestAt-.03));}
 /** Shoulders are fullest over the front wheels, which rise and steer under them. */
 private square(z:number){return this.design.square+.9*Math.exp(-(((z-this.axles[0])/.42)**2));}
 private shoulder(z:number){return this.width(z)*this.design.crestAt;}
 /** Height of the skin over a place on the bonnet, the wings' tops or the tail (out to where the shoulder turns down). */
 topAt(x:number,z:number):number{
  const across=Math.abs(x),shoulder=this.shoulder(z),deck=this.deck(z),crest=this.crest(z),{bed}=this.design;
  if(bed&&z<bed.front*this.length-1e-6&&z>bed.rear*this.length+1e-6)return across<=this.belt(z)+1e-6?bed.floor:crest;
  if(across<=shoulder)return deck+(crest-deck)*smooth((across/shoulder-.22)/.78);
  const width=this.width(z),n=this.square(z),waist=this.waist(z),s=Math.min(1,(across-shoulder)/(width-shoulder));return waist+(crest-waist)*(1-s**n)**(1/n);
 }
 /** Distance of the side from the middle below its widest line. */
 private sideAt(y:number,z:number):number{
  const width=this.width(z),waist=this.waist(z),sill=this.sill(z),t=Math.max(0,Math.min(1,(waist-y)/(waist-sill))),[front,rear]=this.axles;
  // Drawn in between the wheels, with the sill standing out again under the doors.
  const between=smooth((front-.30-z)/.55)*smooth((z-rear-.25)/.55),draw=this.design.tuck*between*(Math.sin(Math.PI*Math.min(1,t*1.12))**2)+.05*t*t;
  return width-draw;
 }
 /** Distance of the skin from the middle at a height on the car's side, sills and shoulders included. */
 sideX(y:number,z:number):number{const top=this.crest(z);return this.at(this.downTo(Math.max(this.sill(z)+.001,Math.min(top-.001,y)),z),z)[0];}
 /** Wheel arches stand out a little from the wing around them. */
 private flare(y:number,z:number):number{
  let out=0;for(const [i,axle] of this.axles.entries()){const r=wheelArchRadius(this.def,i===0),d=Math.hypot(z-axle,y-this.def.wheelRadiusM)-r;out=Math.max(out,this.design.flare*Math.exp(-((d/.06)**2)));}return out;
 }
 /** How far the corners of the nose and tail are drawn back at a place. */
 private sweep(x:number,z:number):number{
  const s=z/this.length,range=.107,t=Math.min(1,(Math.abs(s)-.5+range)/range);if(t<=0)return 0;
  // A soft start and then an even pull, never so quick that the skin would fold over itself.
  const soft=.3,blend=(t<soft?t*t/(2*soft):t-soft/2)/(1-soft/2),most=.72*range*this.length*(1-soft/2),amount=s>0?Math.min(most,this.design.noseSweep):-Math.min(most,this.design.tailSweep);
  return amount*blend*Math.min(1,Math.abs(x)/Math.max(.2,this.width(z)))**3;
 }
 /** Along a half section from the middle of the bonnet (0) by the glass's foot (1), the shoulder (2) and the widest line (3) to the sill (4). */
 at(q:number,z:number):[number,number,number]{
  let x:number,y:number;const belt=this.belt(z),shoulder=this.shoulder(z);
  if(q<=2){x=q<=1?belt*q:belt+(shoulder-belt)*(q-1);y=this.topAt(x,z);}
  else if(q<=3){const width=this.width(z),waist=this.waist(z),a=(q-2)*Math.PI/2,n=this.square(z),s=Math.sin(a),c=Math.cos(a),r=(s**n+c**n)**(-1/n);x=shoulder+(width-shoulder)*s*r;y=waist+(this.crest(z)-waist)*c*r;x+=this.flare(y,z)*s;}
  else{const waist=this.waist(z);y=waist-(waist-this.sill(z))*(q-3);x=this.sideAt(y,z)+this.flare(y,z);}
  return[x,y,z-this.sweep(x,z)];
 }
 /** Which way the skin faces there. */
 normalAt(q:number,z:number):[number,number,number]{
  const e=1e-3,edge=(k:number)=>[1,2].some(joint=>(q-joint)*(k-joint)<0)?q:k,q0=edge(Math.max(0,q-e)),q1=edge(Math.min(4,q+e)),end=this.length/2,z0=Math.max(-end,z-e),z1=Math.min(end,z+e);
  const a=this.at(q0,z),b=this.at(q1,z),c=this.at(q,z0),d=this.at(q,z1),n=cross([d[0]-c[0],d[1]-c[1],d[2]-c[2]],[b[0]-a[0],b[1]-a[1],b[2]-a[2]]),length=Math.hypot(...n)||1;
  return q<1e-9?[0,n[1]/length,n[2]/length]:[n[0]/length,n[1]/length,n[2]/length];
 }
 /** Where on a section the skin comes down to a height, from the shoulder on. */
 private downTo(y:number,z:number):number{let low=2,high=4;for(let i=0;i<26;i++){const mid=(low+high)/2;if(this.at(mid,z)[1]>y)low=mid;else high=mid;}return(low+high)/2;}
 /** The solid body: skin, turned-in wheel arch lips, nose and tail faces and flat underside, open under the glass. */
 build(detail:BodyDetail):SurfaceData&{normals:number[]}{
  const {def,length}=this,cog=def.cogHeightM,canopy=this.design.canopy,glassFront=canopy.front*length,glassEnd=(this.design.openRoof?canopy.end:canopy.end)*length;
  const arches=this.axles.map((axle,i)=>({axle,r:wheelArchRadius(def,i===0)}));
  interface Row{z:number;/** Wheel arch this row is cut by. */arch:number;}
  const rows:Row[]=[],end=length/2;
  const inArch=(z:number)=>arches.findIndex(({axle,r})=>Math.abs(z-axle)<=r+1e-9);
  const plain=new Set<number>();for(let i=0;i<=detail.rows;i++){const t=i/detail.rows;plain.add(-end+length*t);}
  // Rounded ends need rows close together.
  for(const sign of [-1,1])for(const d of detail.rows>60?[.004,.012,.024,.04,.06]:detail.rows>30?[.008,.028,.055]:[.02])plain.add(sign*(end-d*length*.6));
  plain.add(glassFront);plain.add(glassEnd);
  if(this.design.bed)for(const z of [this.design.bed.front*length,this.design.bed.rear*length])for(const d of [-.004,.004])plain.add(z+d);
  for(const z of [...plain].sort((a,b)=>a-b))if(inArch(z)<0&&arches.every(({axle,r})=>Math.abs(Math.abs(z-axle)-r)>.012))rows.push({z,arch:-1});
  arches.forEach(({axle,r},arch)=>{for(let i=0;i<=detail.arch;i++)rows.push({z:axle+Math.cos(i/detail.arch*Math.PI)*r,arch});rows.push({z:axle-r,arch:-1},{z:axle+r,arch:-1});});
  // Both rows at an arch's edge stand at the same place; the cut one is on the arch's side.
  rows.sort((a,b)=>a.z-b.z||(a.arch>=0?(a.z<arches[a.arch]!.axle?1:-1):b.arch>=0?(b.z<arches[b.arch]!.axle?-1:1):0));
  const [ca,cb,cc,cd]=detail.columns,fixed=[...Array.from({length:ca+1},(_,i)=>i/ca),...Array.from({length:cb},(_,i)=>1+(i+1)/cb)],rest=cc+cd,down=Array.from({length:rest},(_,i)=>i+1<=cc?(i+1)/cc*.5:.5+(i+1-cc)/cd*.5);
  const count=fixed.length+rest,half=count+3,positions:number[]=[],normals:number[]=[],uvs:number[]=[],indices:number[]=[];
  const put=(x:number,y:number,z:number,n:Point,u:number,v:number)=>{positions.push(x,y-cog,z);normals.push(n[0],n[1],n[2]);uvs.push(u,v);};
  const inner=(arch:number)=>arch===0?.50:.60,ringPoints:Point[][]=[];
  for(const row of rows){
   const {z,arch}=row,v=z/length+.5,opening=arch<0?-1:def.wheelRadiusM+Math.sqrt(Math.max(0,arches[arch]!.r**2-(z-arches[arch]!.axle)**2)),stop=arch<0?4:this.downTo(opening,z),ring:Point[]=[],faces:Point[]=[];
   for(const q of [...fixed,...down.map(t=>2+(stop-2)*t)]){ring.push(this.at(q,z));faces.push(this.normalAt(q,z));}
   const last=ring.at(-1)!,floor=this.sill(z)-.012;
   if(arch<0){ring.push([last[0]-.045,floor,last[2]],[last[0]*.5,floor,z],[0,floor,z]);faces.push([.5,-.87,0],[0,-1,0],[0,-1,0]);}
   else{const lip=Math.atan2(last[1]-def.wheelRadiusM,z-arches[arch]!.axle);ring.push([last[0]-.022,last[1]-.002,last[2]],[inner(arch),floor,z],[0,floor,z]);faces.push([0,-Math.sin(lip),-Math.cos(lip)],[0,-1,0],[0,-1,0]);}
   ringPoints.push(ring);
   // From the middle of the underside on the left, over the top, to the middle of the underside on the right.
   for(let j=half-1;j>=1;j--){const p=ring[j]!,n=faces[j]!;put(-p[0],p[1],p[2],[-n[0],n[1],n[2]],.5-j/half*.5,v);}
   for(let j=0;j<half;j++)put(ring[j]![0],ring[j]![1],ring[j]![2],faces[j]!,.5+j/half*.5,v);
  }
  const stride=half*2-1,middle=half-1;
  const face=(a:number,b:number,c:number,flat=0)=>{const p=(i:number,k:number)=>positions[i*3+k]!,u=[p(b,0)-p(a,0),p(b,1)-p(a,1),p(b,2)-p(a,2)] as const,w=[p(c,0)-p(a,0),p(c,1)-p(a,1),p(c,2)-p(a,2)] as const;const n=cross(u,w),size=Math.hypot(...n);if(size>1e-9&&Math.abs(n[2])>=flat*size)indices.push(a,b,c);};
  for(let i=0;i<rows.length-1;i++){
   const a=rows[i]!,b=rows[i+1]!;if(b.z-a.z<1e-6)continue;
   const open=a.z>=glassEnd-1e-6&&b.z<=glassFront+1e-6;
   for(let j=0;j<stride-1;j++){
    const k=j<middle?middle-1-j:j-middle;// Column of the half, counted from the middle of the top.
    if(open&&k<ca)continue;if(a.arch>=0&&k===count)continue;
    const p=i*stride+j,q=p+1,r=p+stride,s=r+1;face(p,r,q);face(q,r,s);
   }
  }
  // Nose and tail: strips between the upper and lower edge of the end section, hollowed a little at the back.
  for(const [row,sign] of [[0,-1],[rows.length-1,1]] as const){
   const ring=ringPoints[row]!,widest=ring.reduce((best,p,i)=>p[0]>ring[best]![0]+1e-9?i:best,0),top=ring.slice(0,widest+1),low=ring.slice(widest).reverse(),xs=[...new Set(top.map(p=>+p[0].toFixed(6)))].sort((a,b)=>a-b).filter((x,i,all)=>i===all.length-1||all.at(-1)!-x>.006);
   const height=(points:readonly Point[],x:number)=>{for(let i=1;i<points.length;i++){const a=points[i-1]!,b=points[i]!;if(x<=b[0]+1e-9&&b[0]>a[0])return a[1]+(b[1]-a[1])*Math.max(0,Math.min(1,(x-a[0])/(b[0]-a[0])));}return points.at(-1)![1];};
   const all=[...xs.slice(1).reverse().map(x=>-x),...xs],start=positions.length/3,wide=xs.at(-1)!,z=rows[row]!.z,columns=detail.cap+1;
   for(const x of all){const upper=height(top,Math.abs(x)),lower=height([...low].reverse().reverse().sort((a,b)=>a[0]-b[0]),Math.abs(x));
    for(let c=0;c<=detail.cap;c++){const t=c/detail.cap,hollow=sign<0?.028*Math.sin(Math.PI*t)*(1-(Math.abs(x)/wide)**4):-.022*Math.sin(Math.PI*t);put(x,lower+(upper-lower)*t,z-this.sweep(x,z)+hollow,[0,0,sign],.5+x/def.widthM,sign>0?1:0);}}
   const e=1e-4,slope=(x:number)=>-(this.sweep(x+e,z)-this.sweep(x-e,z))/(2*e);
   all.forEach((x,i)=>{for(let c=0;c<=detail.cap;c++){const n=[-slope(x)*sign,sign<0?.0:(c/detail.cap-.5)*.25,sign] as const,l=Math.hypot(...n),at=(start+i*columns+c)*3;normals[at]=n[0]/l;normals[at+1]=n[1]/l;normals[at+2]=n[2]/l;}});
   for(let i=0;i<all.length-1;i++)for(let c=0;c<detail.cap;c++){const p=start+i*columns+c,q=p+1,r=p+columns,s=r+1;if(sign>0){face(p,r,q,.5);face(q,r,s,.5);}else{face(p,q,r,.5);face(q,s,r,.5);}}
  }
  return{positions,normals,uvs,indices:visualIndices(indices)};
 }

 /** Height of the roof line over the middle, metres from the ground. */
 roofLine(z:number):number{
  const {canopy}=this.design,H=this.def.heightM,s=z/this.length,at=(k:number)=>along(canopy.roof,k)*H,line=at(s),from=s>canopy.header?canopy.header:s<canopy.rearHeader?canopy.rearHeader:null;if(from===null)return line;
  // Both screens are drawn down to exactly where the body begins, so that they meet it at an angle and never run along it.
  const end=s>canopy.header?canopy.front:canopy.end,high=at(from),low=at(end),foot=this.topAt(this.belt(end*this.length)-.004,end*this.length)+.002;return foot+(high-foot)*Math.max(0,(line-low)/(high-low));
 }
 /**
  * The glasshouse over a station `z` (between its end and its front): across 0 in the middle, 1 at the roof's edge or the
  * windscreen pillar, 2 at the belt. `inset` moves it inwards, for the lining.
  */
 canopyAt(across:number,z:number):[number,number,number]{
  const {canopy}=this.design,s=z/this.length,belt=this.belt(z)-.004,rail=Math.min(belt-.002,along(canopy.rail,s)),front=canopy.front*this.length,end=canopy.end*this.length;
  const foot=this.topAt(belt,z)+.002,roof=Math.max(foot,this.roofLine(z)),edge=foot+(roof-foot)*canopy.railRise,t=Math.min(1,across);
  let x:number,y:number;
  if(across<=1){x=rail*t;y=roof-(roof-edge)*t**2.4;}
  else{const k=across-1;x=rail+(belt-rail)*k+.018*Math.sin(Math.PI*k)*Math.min(1,(roof-foot)/.25);y=edge+(foot-edge)*k;}
  // The screens bow out in the middle, over the bonnet and the tail.
  const forward=smooth((z-canopy.header*this.length+.10)/(front-canopy.header*this.length+.10)),back=smooth((canopy.rearHeader*this.length-z)/((canopy.rearHeader-canopy.end)*this.length)),bow=canopy.bow*(forward-back*.6)*(1-Math.min(1,x/Math.max(.05,belt))**2),place=z+bow;
  const over=smooth((roof-foot)/.09);y=Math.max(y*over+(this.topAt(x,Math.max(end-.35,Math.min(this.length*.49,place)))+.004)*(1-over),this.topAt(x,place)+.003);
  return[x,y,place];
 }
}
const shapes=new Map<string,CarShape>();
export function carShape(def:VehicleDefinition,design:CarDesign):CarShape{let shape=shapes.get(def.id);if(!shape||shape.def!==def)shapes.set(def.id,shape=new CarShape(def,design));return shape;}

/** Finds the skin of a body along a line of sight: from the front, the back, above or the side. */
export type Side='front'|'rear'|'top'|'left'|'right';
export interface SkinPoint{position:Point;normal:Point;}
export class SkinFinder{
 private readonly grids=new Map<Side,{cells:number[][];min:[number,number];step:[number,number];n:number}>();
 constructor(private readonly positions:ArrayLike<number>,private readonly indices:ArrayLike<number>){}
 private static axes(side:Side):readonly [number,number,number,number]{return side==='front'?[0,1,2,1]:side==='rear'?[0,1,2,-1]:side==='top'?[0,2,1,1]:side==='right'?[2,1,0,1]:[2,1,0,-1];}
 private grid(side:Side){
  const known=this.grids.get(side);if(known)return known;
  const {positions:p,indices}=this,[a,b]=SkinFinder.axes(side),n=36,min:[number,number]=[Infinity,Infinity],max:[number,number]=[-Infinity,-Infinity];
  for(let i=0;i<p.length;i+=3){min[0]=Math.min(min[0],p[i+a]!);min[1]=Math.min(min[1],p[i+b]!);max[0]=Math.max(max[0],p[i+a]!);max[1]=Math.max(max[1],p[i+b]!);}
  const step:[number,number]=[(max[0]-min[0])/n+1e-6,(max[1]-min[1])/n+1e-6],cells:number[][]=Array.from({length:n*n},()=>[]);
  for(let t=0;t<indices.length;t+=3){
   const u=[0,1,2].map(k=>p[indices[t+k]!*3+a]!),v=[0,1,2].map(k=>p[indices[t+k]!*3+b]!),cell=(value:number,k:0|1)=>Math.max(0,Math.min(n-1,Math.floor((value-min[k])/step[k])));
   for(let i=cell(Math.min(...u),0);i<=cell(Math.max(...u),0);i++)for(let j=cell(Math.min(...v),1);j<=cell(Math.max(...v),1);j++)cells[j*n+i]!.push(t);
  }
  const made={cells,min,step,n};this.grids.set(side,made);return made;
 }
 /** The outermost skin at a place, given by the two coordinates across the line of sight (x,y from front and rear; x,z from above; z,y from a side). Heights are the body's own. */
 find(side:Side,a:number,b:number):SkinPoint|null{
  const grid=this.grid(side),i=Math.floor((a-grid.min[0])/grid.step[0]),j=Math.floor((b-grid.min[1])/grid.step[1]);if(i<0||j<0||i>=grid.n||j>=grid.n)return null;
  const {positions:p,indices}=this,[ax,bx,dx,sign]=SkinFinder.axes(side);let best=-Infinity,hit=-1;
  for(const t of grid.cells[j*grid.n+i]!){
   const A=indices[t]!*3,B=indices[t+1]!*3,C=indices[t+2]!*3,a0=p[A+ax]!,b0=p[A+bx]!,ux=p[B+ax]!-a0,uy=p[B+bx]!-b0,vx=p[C+ax]!-a0,vy=p[C+bx]!-b0,area=ux*vy-uy*vx;if(Math.abs(area)<1e-10)continue;
   const s=((a-a0)*vy-(b-b0)*vx)/area,r=(ux*(b-b0)-uy*(a-a0))/area;if(s<-1e-6||r<-1e-6||s+r>1+2e-6)continue;
   const depth=(p[A+dx]!+s*(p[B+dx]!-p[A+dx]!)+r*(p[C+dx]!-p[A+dx]!))*sign;if(depth>best){best=depth;hit=t;}
  }
  if(hit<0)return null;
  const P=(k:number):Point=>{const o=indices[hit+k]!*3;return[p[o]!,p[o+1]!,p[o+2]!];},o=P(0),q=P(1),r=P(2),n=cross([r[0]-o[0],r[1]-o[1],r[2]-o[2]],[q[0]-o[0],q[1]-o[1],q[2]-o[2]]),length=Math.hypot(...n)||1,out=[0,0,0] as [number,number,number];
  out[ax]=a;out[bx]=b;out[dx]=best*sign;return{position:out,normal:[n[0]/length,n[1]/length,n[2]/length]};
 }
}
export {smooth,smoothSlope};
