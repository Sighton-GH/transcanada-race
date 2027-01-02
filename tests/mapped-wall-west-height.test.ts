import {expect,it} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {roadside} from '../src/world/canyon';
import {highwaySide} from '../src/world/road-links';
import {frameAt,MeshBuilder} from '../src/world/interchanges';
import {buildWalls} from '../src/world/highway-walls';
import {oppositeAt} from '../src/world/medians';
import {SurfaceSampler} from '../src/world/surface-sampler';

/** Below-road mapped walls on a vertically separated west carriageway
 * used the eastbound height, making Laidlaw and Katie into 7m/4.5m towers. */
it('streams Laidlaw and Katie retaining walls at the actual west pavement, with grounded toes and clear lanes',async()=>{
 const stations=[147225,147382],{race,tiles}=await drawnTiles(stations.map(s=>[s-5,s+5] as const));
 const sec=race.sections[0]!,route=sec.world.route,toNative=race.route.frame.transformTo(route.frame);
 const measured:unknown[]=[];
 for(const s of stations){
  const global=s+sec.offsetM,tile=tiles.find(t=>t.interval[0]<=global&&t.interval[1]>=global)!;
  expect(tile).toBeDefined();const a=toNative.point(tile.anchor);
  const native=(shape:{positions:ArrayLike<number>;indices:ArrayLike<number>})=>{
   const p=new Float64Array(shape.positions.length);
   for(let i=0;i<p.length;i+=3){const q=toNative.point({x:tile.anchor.x+shape.positions[i]!,y:tile.anchor.y+shape.positions[i+1]!,z:tile.anchor.z+shape.positions[i+2]!});p[i]=q.x-a.x;p[i+1]=q.y-a.y;p[i+2]=q.z-a.z;}
   return {positions:p,indices:shape.indices};
  };
  const surfaces=(kind:string)=>tile.surfaces.filter(m=>m.kind===kind).map(native);
  const ground=new SurfaceSampler(surfaces('terrain'),32),structure=new SurfaceSampler(surfaces('structure'),8),road=new SurfaceSampler(surfaces('road'),8);
  const groundAt=(x:number,z:number)=>{const h=ground.sampleHeight(x-a.x,z-a.z);return h===undefined?undefined:h+a.y;};
  const at=roadside(route,s,-1),edge=highwaySide(route,s,-1),probe=at(5,0),near=at(1.2,0);
  expect(at(0,0)[1]-edge.height).toBeGreaterThan(4);
  const bank=groundAt(probe[0],probe[2]),verge=groundAt(near[0],near[2]);
  expect(bank).toBeDefined();expect(verge).toBeDefined();
  expect(bank!-edge.height).toBeLessThan(-1.2);
  const recipe=new MeshBuilder(a);buildWalls(route,s-10,s+10,recipe,groundAt);
  const fitted=new SurfaceSampler([recipe.surface()],8);
  let low=Infinity,lanes=0;const caps:number[]=[];
  for(const d of [-.25,0,.25]){
   const q=s+d,p=roadside(route,q,-1)(1.5,0),e=highwaySide(route,q,-1),x=p[0]-a.x,z=p[2]-a.z;
   const top=structure.sampleHeight(x,z,e.height-a.y-4,e.height-a.y+10),model=fitted.sampleHeight(x,z,e.height-a.y-4,e.height-a.y+10);
   expect(top).toBeDefined();expect(model).toBeDefined();
   const h=top!+a.y-e.height;caps.push(h);expect(h).toBeGreaterThan(.15);expect(h).toBeLessThan(.45);expect(Math.abs(model!-top!)).toBeLessThan(.05);
   const f=frameAt(route,q),west=oppositeAt(route,q,f.width);
   for(const lateral of [west.pavedOuterM+.4,(west.pavedOuterM+west.pavedInnerM)/2,west.pavedInnerM-.4]){
    const px=f.x+f.nx*lateral-a.x,pz=f.z+f.nz*lateral-a.z;
    const y=road.sampleHeight(px,pz,e.height-a.y-2,e.height-a.y+2);
    expect(y).toBeDefined();expect(structure.sampleHeight(px,pz,y!-.08,y!+4.5)).toBeUndefined();lanes++;
   }
  }
  // The actual mapped wall skirt reaches below adjacent terrain, not just
  // below the lane edge. Verify the candidate's fitted foot at this station.
  for(let i=0;i<recipe.positions.length;i+=3){
   if(Math.hypot(recipe.positions[i]!+a.x-near[0],recipe.positions[i+2]!+a.z-near[2])<3)low=Math.min(low,recipe.positions[i+1]!+a.y);
  }
  expect(low).toBeLessThan(verge!-.3);
  measured.push({s,oldEastOffset:at(0,0)[1]-edge.height,caps,bank:bank!-edge.height,toe:low-verge!,lanes});
 }
 console.log(measured);expect(measured).toHaveLength(2);
},240000);
