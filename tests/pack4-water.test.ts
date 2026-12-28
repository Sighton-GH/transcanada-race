import {it,expect} from 'vitest';
import {insideWater,coverage} from '../src/world/water-outline';
import {selectPack4} from '../src/trials/pack-4';
import {drawnTiles,raceWorld} from './support/ground-tiles';
it('keeps islands dry',()=>{
  const e=new Float64Array([0,0,0,9,9,0,9,9,3,3,3,6,6,3,6,6]);
  expect(insideWater(e,4,4)).toBe(false);
  expect(insideWater(e,2,4)).toBe(true);
});
it('selects bank insertion',()=>expect(selectPack4('?try=water:c').water).toBe('c'));
it.runIf(!!import.meta.env.VITE_WATER_AUDIT)('measures each leg at two metre spacing',async()=>{
  const race=await raceWorld();
  for(const s of race.sections){
    coverage.clear();
    for(let m=s.startM;m<s.endM;m+=8000)await drawnTiles([[m,Math.min(s.endM,m+8000)]]);
    const result=coverage.get(s.world.route.id)!;
    console.info(s.world.route.id,result,result.drawn/Math.max(1,result.mapped));
    expect(result.drawn).toBeGreaterThanOrEqual(.97*result.mapped);
  }
},3600000);
import {fillOutline,ribbon} from '../src/world/water-sheet';
it('integrates the outline without a square island',()=>{
 const ring=new Float64Array([0,0,0,9,9,0,9,9,3,3,3,6,6,3,6,6]);
 let area=0;
 fillOutline(ring,{x0:0,x1:9,z0:0,z1:9},2,(a,b,c)=>{
  area+=Math.abs((b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x))/2;
 });
 expect(area).toBeCloseTo(72);
});
it('spans both banks of a creek narrower than a cell',()=>{
 let min=Infinity,max=-Infinity;
 ribbon(Float64Array.of(0,10),Float64Array.of(0,0),.6,2,(...points)=>{
   for(const p of points){min=Math.min(min,p.z);max=Math.max(max,p.z);}
 });
 expect(max-min).toBeCloseTo(1.2);
});
import {mergedChannels} from '../src/world/channel-union';
import {LandUse} from '../src/world/land-use';
import {OpenCell} from '../src/world/land-map';
it('counts a plus-shaped confluence once',()=>{
 const cell=new OpenCell({schema:'tcr-land-cell/1',i:0,j:0,region:'valley',land:[],rivers:[[20,[0,10,20,0]],[20,[10,0,0,20]]],rails:[],streets:[],buildings:[],things:[],power:[]});
 let area=0;
 mergedChannels(new LandUse(new Map(),[cell]),{x0:0,z0:0,x1:10,z1:10},2,(a,b,c)=>{
  area+=Math.abs((b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x))/2;
 });
 expect(area).toBeCloseTo(64);
});
import {onTile} from '../src/world/water-tile-cut';
it('captures a narrow tile between three outside water vertices',()=>{
 let area=0;
 const tile={anchor:{x:-12,y:0,z:6},mesh:{
   positions:new Float32Array([0,0,0,1,0,0,0,0,2,1,0,2]),indices:new Uint32Array([0,1,2,1,2,3])}};
 onTile(tile,(a,b,c)=>{area+=Math.abs((b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x))/2;})(
   {x:-18,z:4},{x:-4,z:4},{x:-12,z:15});
 expect(area).toBeCloseTo(2);
});
import {mouth,coverLevel} from '../src/world/pipe-crossing';
it('places a pipe mouth on the verge contour and grades its inlet',()=>{
 expect(mouth({x:0,z:0},{x:10,z:0},x=>x).x).toBeCloseTo(8,3);
 expect(coverLevel(10,10,6)).toBeCloseTo(8.45);
 expect(coverLevel(10,10,12)).toBe(10);
});

import {cutLattice,waterLattice} from '../src/world/water-lattice';
it('keeps negative section coordinates on the same diagonal planes',()=>{
 const level=waterLattice((x,z)=>x*z);
 expect(level(-1,1)).toBe(-2);
 expect(level(-1.5,1.75)).toBe(-3);
});
it('conserves channel area and linear heights through grid cuts',()=>{
 const level=waterLattice((x,z)=>x*x-z*z+x*z);
 let area=0;
 cutLattice([{x:-3,z:0},{x:3,z:0},{x:0,z:4}],poly=>{
   for(let i=1;i<poly.length-1;i++){
     const a=poly[0],b=poly[i],c=poly[i+1];
     area+=Math.abs((b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x))/2;
     expect(level((a.x+b.x+c.x)/3,(a.z+b.z+c.z)/3)).toBeCloseTo((level(a.x,a.z)!+level(b.x,b.z)!+level(c.x,c.z)!)/3,7);
   }
 });
 expect(area).toBeCloseTo(12,8);
});
import {brookChains} from '../src/world/brook-chain';
it('joins overlapping reversed creek margins without doubling the pipe',()=>{
 const line=(...x:number[])=>({x:Float64Array.from(x),z:new Float64Array(x.length),half:1});
 const runs=brookChains([line(-40,8),line(40,-8)]);
 expect(runs.length).toBe(1);
 expect([...runs[0].x]).toEqual([-40,-8,8,40]);
});
import {clipClearance} from '../src/world/water-sheet';
it('cuts a partially obstructed cell at the same points in either direction',()=>{
 const tri=[{x:0,z:0},{x:2,z:0},{x:0,z:2}];
 const trim=(poly:typeof tri)=>clipClearance(poly,p=>p.x<=1).map(p=>[p.x,p.z]).sort();
 expect(trim(tri)).toEqual([[0,0],[0,2],[1,0],[1,1]]);
 expect(trim([...tri].reverse())).toEqual(trim(tri));
});
