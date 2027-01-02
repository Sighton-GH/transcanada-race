import {writeFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {linkPlans} from '../src/world/road-links';
const bounds=[-1320,-1010,10780,11120] as const;
it.skipIf(!process.env.IR17_RECEIPT)('receipts actual IR17 old/new streamed surface and profile geometry',async()=>{
 const {race,tiles}=await drawnTiles([[278600,280200]]), section=race.sections.find(s=>s.world.route.id==='hwy1-hope-cache-creek-dev-v1')!,route=section.world.route;
 const group=linkPlans(route,107600,108400).find(g=>g.spec.id==='x-107983')!,link=group.links.find(l=>l.spec.id==='c118')!;
 const move=race.route.frame.transformTo(route.frame),surfaces:Record<string,{positions:number[];indices:number[]}>= {};
 const round=(n:number)=>Math.round(n*1000)/1000;
 for(const kind of ['terrain','road','shoulder']){
  const positions:number[]=[],indices:number[]=[];
  for(const tile of tiles)for(const surface of tile.surfaces.filter(s=>s.kind===kind)){
    const points=new Map<number,ReturnType<typeof move.point>>();
    const point=(i:number)=>{let p=points.get(i);if(!p){p=move.point({x:tile.anchor.x+surface.positions[3*i]!,y:tile.anchor.y+surface.positions[3*i+1]!,z:tile.anchor.z+surface.positions[3*i+2]!});points.set(i,p);}return p;};
    const remap=new Map<number,number>();
    const add=(i:number)=>{let k=remap.get(i);if(k===undefined){const p=point(i);k=positions.length/3;positions.push(round(p.x),round(p.y),round(p.z));remap.set(i,k);}return k;};
    for(let i=0;i<surface.indices.length;i+=3){const ids=[surface.indices[i]!,surface.indices[i+1]!,surface.indices[i+2]!],p=ids.map(point);if(Math.max(...p.map(v=>v.x))<bounds[0]||Math.min(...p.map(v=>v.x))>bounds[1]||Math.max(...p.map(v=>v.z))<bounds[2]||Math.min(...p.map(v=>v.z))>bounds[3])continue;indices.push(...ids.map(add));}
  }
  surfaces[kind]={positions,indices};
  expect(indices.length).toBeGreaterThan(0);
 }
 const out=process.env.IR17_RECEIPT!;
 writeFileSync(out,JSON.stringify({routeId:route.id,routeSha256:section.world.manifest.route.sha256,origin:route.frame.origin,joinedSha256:race.manifest.route.sha256,source:link.spec,groupId:group.spec.id,bounds,surfaces,rows:link.rows.map(r=>[r.u,r.x,r.y,r.z,r.tilt,r.left,r.right,r.nx,r.nz])}));
 console.log(out,Object.fromEntries(Object.entries(surfaces).map(([k,v])=>[k,[v.positions.length/3,v.indices.length/3]])));
},180000);
