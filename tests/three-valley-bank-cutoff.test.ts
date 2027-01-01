import {it,expect} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {highBankFade} from '../src/app/inland-water';
/** Source dry hillside just outside the 95 m bank correction, above Three Valley Lake.
 * Previously the two apron vertices at the exact same horizontal position fell
 * by ~25.7 m and onto each other, one step from untouched 229 m terrain. */
it('keeps the dry Three Valley high-bank transition connected without a 26 m needle',async()=>{
 const {race,tiles}=await drawnTiles([[636500,637200]]);
 const section=race.sections.find(s=>s.startM<=636800&&s.endM>636800)!;
 const tile=tiles.find(t=>t.id==='hwy1-salmon-arm-revelstoke-035')!;
 expect(tile).toBeDefined();
 const fromRace=race.route.frame.transformTo(section.world.route.frame),mesh=tile.surfaces.find(s=>s.kind==='terrain')!;
 const heights:number[]=[],points=Array.from({length:mesh.positions.length/3},(_,i)=>fromRace.point({x:mesh.positions[3*i]!+tile.anchor.x,y:mesh.positions[3*i+1]!+tile.anchor.y,z:mesh.positions[3*i+2]!+tile.anchor.z}));
 for(const p of points)if(Math.hypot(p.x-20875.976074,p.z+3151.754761)<.05)heights.push(p.y);
 // A later repair may remove the redundant apron vertices entirely.
 // Probe the actual ground at that source coordinate as well, not just
 // the existence of a particular tessellation vertex.
 const sampled:number[]=[];
 let needles=0;
 for(let i=0;i<mesh.indices.length;i+=3){
  const [a,b,c]=[points[mesh.indices[i]!]!,points[mesh.indices[i+1]!]!,points[mesh.indices[i+2]!]!];
  const dx=b.x-a.x,dz=b.z-a.z,ex=c.x-a.x,ez=c.z-a.z,px=20875.976074-a.x,pz=-3151.754761-a.z,det=dx*ez-dz*ex;
  if(Math.abs(det)>1e-9){
   const u=(px*ez-pz*ex)/det,v=(dx*pz-dz*px)/det;
   if(u>=-1e-5&&v>=-1e-5&&u+v<=1+1e-5)sampled.push(a.y+u*(b.y-a.y)+v*(c.y-a.y));
  }
  if(Math.hypot((a.x+b.x+c.x)/3-20876.4,(a.z+b.z+c.z)/3+3151.75)>3)continue;
  const u=[b.x-a.x,b.y-a.y,b.z-a.z],v=[c.x-a.x,c.y-a.y,c.z-a.z],long=Math.max(Math.hypot(...u),Math.hypot(...v),Math.hypot(...u.map((d,k)=>d-v[k]!)));
  const twice=Math.hypot(u[1]!*v[2]!-u[2]!*v[1]!,u[2]!*v[0]!-u[0]!*v[2]!,u[0]!*v[1]!-u[1]!*v[0]!);
  if(long>8&&twice/long<.05)needles++;
 }
 expect(sampled.length).toBeGreaterThan(0);
 expect(Math.min(...sampled,...heights)).toBeGreaterThan(225);
 if(heights.length>1)expect(Math.max(...heights)-Math.min(...heights)).toBeLessThan(.2);
 expect(needles).toBe(0);
},180000);

it('leaves the near gorge and shore unchanged and eases to the survey at 95 m',()=>{
 expect(highBankFade(0)).toBe(1);
 expect(highBankFade(70)).toBe(1);
 expect(highBankFade(82.5)).toBe(.5);
 expect(highBankFade(95)).toBe(0);
 expect(highBankFade(120)).toBe(0);
 const weights=Array.from({length:26},(_,i)=>highBankFade(70+i));
 expect(weights).toEqual([...weights].sort((a,b)=>b-a));
 // Exact dry-source distance from the bank. Old 25.75m correction vanishes
 // to about one millimetre instead of creating a cliff at the cutoff.
 expect(25.745876533915876*highBankFade(94.90126386994947)).toBeLessThan(.002);
});
