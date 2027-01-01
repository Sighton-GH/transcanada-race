import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {WorldRoute,prepareHopeCorridor,easeCorridor,type RoutePackage} from '../src/world/route';
import {highwaySide,linkPlans,LINK_CLEARANCE_M} from '../src/world/road-links';
import type {TileSurface} from '../src/world/interchanges';
import {buildLinkTile} from '../src/world/road-link-meshes';
import {burnabyArchOffset} from '../src/world/burnaby-overpass';

const data=JSON.parse(readFileSync('assets/geodata/hope-drive/world/route-b49a78331277f987.json','utf8')) as RoutePackage;
const source=new WorldRoute(data);prepareHopeCorridor(data);easeCorridor(data);
const route=new WorldRoute(data,source), interval=[33500,33800] as const, anchor=route.sample(33651);
const link=linkPlans(route,...interval).flatMap(p=>p.links).find(l=>l.spec.name==='Burnaby Lake Overpass')!;

it('represents the actual mapped Burnaby Lake crossing as a wide intersecting weathering steel arch bridge',()=>{
 expect(link.spec.id).toBe('p81');
 const bridge=link.rows.filter(r=>r.bridge);
 expect(bridge.length).toBeGreaterThan(10);
 expect(bridge.at(-1)!.u-bridge[0]!.u).toBeGreaterThan(62);
 expect(bridge.every(r=>Math.abs(r.right-r.left-5)<.02)).toBe(true);
 const tile=buildLinkTile({route,anchor,interval});
 const arches=tile.weatheringSteel;
 expect(arches?.indices.length).toBeGreaterThan(100);
 expect(arches!.positions.every(Number.isFinite)).toBe(true);
});

it('keeps the actual arch mesh clear of the highway and gives it no degenerate faces',()=>{
 const mesh=buildLinkTile({route,anchor,interval}).weatheringSteel!;
 let min=Infinity,under=0;
 for(let i=0;i<mesh.positions.length;i+=3){
  const x=anchor.x+mesh.positions[i]!,y=anchor.y+mesh.positions[i+1]!,z=anchor.z+mesh.positions[i+2]!,p=route.project(x,z,33651,250);
  const left=highwaySide(route,p.chainage,-1),right=highwaySide(route,p.chainage,1);
  if(p.lateral>=left.paved&&p.lateral<=right.paved){min=Math.min(min,y-Math.max(left.height,right.height));under++;}
 }
 expect(under).toBeGreaterThan(100);
 expect(min).toBeGreaterThanOrEqual(LINK_CLEARANCE_M);
 for(let i=0;i<mesh.indices.length;i+=3){
  const pos=(k:number)=>Array.from(mesh.positions.slice(k*3,k*3+3));
  const a=pos(mesh.indices[i]!),b=pos(mesh.indices[i+1]!),c=pos(mesh.indices[i+2]!);
  const [u,v,w]=b.map((q,j)=>q-a[j]!),[x,y,z]=c.map((q,j)=>q-a[j]!);
  expect(Math.hypot(v!*z!-w!*y!,w!*x!-u!*z!,u!*y!-v!*x!)).toBeGreaterThan(1e-7);
 }
});

it('owns each arch triangle once when the same crossing is split between two tiles',()=>{
 const triangles=(surface:TileSurface|undefined)=>{
  if(!surface)return [];
  const out:string[]=[];
  for(let i=0;i<surface.indices.length;i+=3){
   const a=Array.from(surface.indices.slice(i,i+3),n=>Array.from(surface.positions.slice(3*n,3*n+3)).join(','));
   out.push(a.sort().join(';'));
  }
  return out;
 };
 const whole=buildLinkTile({route,anchor,interval}),left=buildLinkTile({route,anchor,interval:[33500,33651]}),right=buildLinkTile({route,anchor,interval:[33651,33800]});
 for(const kind of ['weatheringSteel','pedestrianRail'] as const){
  const all=triangles(whole[kind]).sort();
  expect(all.length).toBeGreaterThan(100);
  const split=[...triangles(left[kind]),...triangles(right[kind])].sort();
  expect(split).toEqual(all);
  expect(new Set(all).size).toBe(all.length);
 }
 const elsewhere=buildLinkTile({route,anchor,interval:[34000,34100]});
 expect(elsewhere.weatheringSteel).toBeUndefined();
 expect(elsewhere.pedestrianRail).toBeUndefined();
});

it('models the characteristic two arch intersections and open central pair, not one apex crossing',()=>{
 expect(burnabyArchOffset(1,0)).toBeGreaterThan(2.5);
 expect(burnabyArchOffset(1,.25)).toBeCloseTo(0,8);
 expect(burnabyArchOffset(1,.5)).toBeLessThan(-2.5);
 expect(burnabyArchOffset(1,.75)).toBeCloseTo(0,8);
 expect(burnabyArchOffset(1,1)).toBeGreaterThan(2.5);
});
