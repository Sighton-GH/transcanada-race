import {it,expect} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {pavementGaps} from '../scripts/audit-pavement-edges';
import {SurfaceSampler} from '../src/world/surface-sampler';

it('keeps the c35 road mouth covered without overlapping exposed pavement edges on the installed tile',async()=>{
 const {tiles}=await drawnTiles([[428000,428600]]);
 const tile=tiles.find(t=>t.id==='hwy1-cache-creek-kamloops-029')!;
 expect(tile).toBeDefined();
 const roads=tile.surfaces.filter(s=>s.kind==='road'||s.kind==='shoulder');
 const parts=roads.map(mesh=>({mesh,offset:{x:0,y:0,z:0}}));
 // Also compare the forward neighbour as the normal map audit does.
 for(const next of tiles)if(next!==tile&&Math.abs(tile.interval[1]-next.interval[0])<=.1)for(const mesh of next.surfaces.filter(s=>s.kind==='road'||s.kind==='shoulder'))parts.push({mesh,offset:{x:next.anchor.x-tile.anchor.x,y:next.anchor.y-tile.anchor.y,z:next.anchor.z-tile.anchor.z}});
 expect(pavementGaps(parts).count).toBe(0);
 const road=new SurfaceSampler(roads.filter(s=>s.kind==='road'),8);
 // Independent probes in the old exposed-edge wedge in installed tile coordinates.
 const a=[-1002.749267578125,247.5310516357],b=[-1008.9071044922,250.04150390625],q=[-1002.6302490234,247.5215148926];
 const top=[256.2513824188,256.2897567062,256.3537138519,256.4176709976,256.4556071968,256.4712261361];
 for(const [i,t] of [.1,.25,.5,.75,.9,.99].entries()){
  const x=b[0]+t*((a[0]+q[0])/2-b[0]),z=b[1]+t*((a[1]+q[1])/2-b[1]);
  expect(road.sampleHeight(x,z)).toBeCloseTo(top[i],3);
 }
},120000);
