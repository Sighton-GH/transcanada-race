import {expect,it} from 'vitest';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {linkPlans,linkPoint} from '../src/world/road-links';
import {drawnTiles} from './support/ground-tiles';

/** G02 G03: the ramp bridge at km 0.80 had five metres of nothing between the wall beside the ramp and the bridge's own. */
it('runs the wall beside a ramp on to the side wall of its bridge',async()=>{
  const {race,tiles}=await drawnTiles([[700,900]]),route=race.sections[0]!.world.route;
  const link=linkPlans(route,0,2000).flatMap(g=>g.links).find(l=>l.spec.id==='r240')!,rows=link.rows;
  const first=rows.findIndex(r=>r.bridge),made=tiles.map(t=>({at:t.anchor,walls:new SurfaceSampler(t.surfaces.filter(s=>s.kind==='structure'),16)}));
  expect(first).toBeGreaterThan(5);
  const open:number[]=[];
  for(let i=first-4;i<first;i++)for(const t of [.2,.5,.8]){
    const a=linkPoint(rows[i]!,rows[i]!.right+.25),b=linkPoint(rows[i+1]!,rows[i+1]!.right+.25);
    const [X,Y,Z]=a.map((v,k)=>v+(b[k]!-v)*t) as [number,number,number],{x,y,z}=race.route.frame.toLocal(route.frame.toGlobal({x:X,y:Y,z:Z}));
    if(!made.some(m=>m.walls.sampleHeight(x-m.at.x,z-m.at.z,y-m.at.y-.5,y-m.at.y+2)!==undefined))open.push(rows[i]!.u);
  }
  expect(open).toEqual([]);
},120_000);

/** G15: the course of the Thompson reads one height for 40 km. The water stood 25 m too low there and climbed to a hump under the bridge. */
it('lays the Thompson flat under the bridge at km 314.8, level with its banks',async()=>{
  const {race,tiles}=await drawnTiles([[314_700,314_900]]);
  const levels:number[]=[];
  for(const tile of tiles){
    const water=tile.ground?.inland;if(!water)continue;
    const p=water.positions;
    for(let i=0;i<p.length;i+=3){
      const x=p[i]!+tile.anchor.x,z=p[i+2]!+tile.anchor.z,at=race.route.project(x,z,314_800,400);
      if(at.chainage>314_700&&at.chainage<314_760&&Math.abs(at.lateral)<60)levels.push(p[i+1]!+tile.anchor.y-race.route.sample(at.chainage).y);
    }
  }
  levels.sort((a,b)=>a-b);
  const part=(t:number)=>levels[Math.floor(t*(levels.length-1))]!;
  console.info('river below the road',levels.length,part(.05),part(.5),part(.95));
  expect(levels.length).toBeGreaterThan(20);
  expect(part(.95)-part(.05)).toBeLessThan(4);
  expect(part(.5)).toBeGreaterThan(-25);
},120_000);
