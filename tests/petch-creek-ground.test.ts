import {it,expect} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {petchCreekGround} from '../src/world/petch-creek-ground';

// Source-attested fixed points sampled in native CanElevation HRDEM 1 m DTM.
const POINTS = [
  [49.81551646,-121.43345843,141.52291160,148.34740590],
  [49.81572567,-121.43360647,133.54360723,141.89345155],
  [49.81537587,-121.43336611,145.59362596,152.49075691],
  [49.81540268,-121.43338122,145.09954931,151.85785018],
  [49.81554109,-121.43347850,140.48840860,147.46613101],
  [49.81552449,-121.43342183,141.19315103,148.76857092],
  [49.81550762,-121.43345220,141.96231156,148.69839889],
  [49.81571774,-121.43360264,133.79963810,142.13672839],
  [49.81575475,-121.43358188,132.92024036,141.67846552],
  [49.81538413,-121.43337147,145.32306647,152.28895784],
] as const;

it('restores the source-attested Petch Creek ground, without moving the highway formation',async()=>{
  const {race,tiles}=await drawnTiles([[229700,230500]]),r=race.route;
  const section=race.sections.find(s=>s.world.route.id==='hwy1-hope-cache-creek-dev-v1')!;
  const route=section.world.route,correction=petchCreekGround(route);
  // The near-highway formation and locations outside the pinned crop are immutable.
  const highway=route.sample(58800),far=route.sample(59000);
  expect(correction(highway.x,highway.z,highway.y)).toBe(highway.y);
  expect(correction(far.x,far.z,far.y)).toBe(far.y);
  const tile=tiles.find(t=>t.id==='hwy1-hope-cache-creek-026')!,g=tile.ground!;
  const terrain=new SurfaceSampler([g],16),water=new SurfaceSampler([g.inland!],16);
  let error=0,wet=0;
  for(const [lat,lon,height,original] of POINTS){
    const p=r.frame.toLocal({lat,lon,height:original}),x=p.x-tile.anchor.x,z=p.z-tile.anchor.z;
    const h=terrain.sampleHeight(x,z);expect(h).toBeDefined();
    const actual=r.frame.toGlobal({x:p.x,y:h!+tile.anchor.y,z:p.z}).height;
    expect(Math.abs(actual-height)).toBeLessThan(2.2);
    error+=Math.abs(actual-height);
    const level=water.sampleHeight(x,z);if(level!==undefined){wet++;expect(level-h!).toBeLessThan(2);}
  }
  expect(error/POINTS.length).toBeLessThan(1.2);
  expect(wet).toBeGreaterThan(0);
},120000);
