import {landHash} from './land-map';

/** Ledges of layered rock, blocks that broke off along joints, and boulders that rolled or were left by the ice. */
export type RockForm='ledge'|'block'|'boulder';
/** One rock. Axes: along the contour, up, and outward from the bank; every measure is a share of the rock's own size. */
export interface RockShape{readonly points:readonly number[];/** Triangles in the order of the ground's own, whose cross product points out. */readonly faces:readonly number[];/** The first so many points stand in the ground. */readonly sides:number}
/** Sides and layers by level of detail. */
const SIDES=[5,6,8] as const,LAYERS=[1,2,3] as const;
export const rockTriangles=(lod:number):number=>2*SIDES[lod]!*LAYERS[lod]!+SIDES[lod]!-2;
/**
 * A closed skin of rings with a crown and no underside. The rings of a ledge step in and out with its beds, those of a
 * block break along its joints, and a boulder's are round; no two rocks share an outline.
 */
export function rockShape(form:RockForm,seed:number,lod:number):RockShape{
 const n=SIDES[lod]!,m=LAYERS[lod]!,u=(k:number)=>landHash(seed,k,311),points:number[]=[],faces:number[]=[];
 const square=form==='boulder'?0:form==='block'?.75:.6,turn=(u(1)-.5)*.7,lean=(u(2)-.5)*.28,dip=(u(3)-.5)*(form==='boulder'?.2:.42),tilt=(u(4)-.5)*.3;
 const out=Array.from({length:n},(_,i)=>{
  const a=2*Math.PI*(i+.34*(u(10+i)-.5))/n+turn,c=Math.cos(a),s=Math.sin(a);
  // Between a circle and a square.
  const box=1/Math.max(Math.abs(c),Math.abs(s)),r=(1+(box-1)*square)*(.8+.2*u(30+i));
  return [c*r,s*r] as const;
 });
 for(let j=0;j<=m;j++){
  const t=j/m,crown=j===m;
  const wide=form==='boulder'?Math.sqrt(Math.max(.16,1-(t*.92)**2)):1-(form==='block'?.14:.2)*t-(crown?.1+.08*u(50):0)+(j&&!crown?(u(60+j)-.5)*(form==='ledge'?.22:.12):0);
  for(let i=0;i<n;i++){
   const [a,b]=out[i]!,chip=j?1-.13*u(100+j*16+i):1.06,x=a*wide*chip+lean*t,z=b*wide*chip;
   const y=j?-1+t*1.85+(dip*a+tilt*b)*t*(crown?1:.6)+(u(200+j*16+i)-.5)*(crown?.2:.24/m):-1;
   points.push(x,y,z);
  }
 }
 for(let j=0;j<m;j++)for(let i=0;i<n;i++){
  const a=j*n+i,b=j*n+(i+1)%n,c=a+n,d=b+n;
  // Each side breaks along either diagonal.
  if((i+j+Math.floor(u(5)*2))%2)faces.push(a,c,b,b,c,d);else faces.push(a,c,d,a,d,b);
 }
 for(let i=1;i<n-1;i++)faces.push(m*n,m*n+i+1,m*n+i);
 return {points,faces,sides:n};
}
const kept=new Map<string,RockShape>();
/** One of a hundred of each form, made once. */
export function someRock(form:RockForm,luck:number,lod:number):RockShape{
 const seed=Math.floor(luck*100),key=form+seed+'/'+lod;let rock=kept.get(key);if(!rock)kept.set(key,rock=rockShape(form,seed,lod));return rock;
}
