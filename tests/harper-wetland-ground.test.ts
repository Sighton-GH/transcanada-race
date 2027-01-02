import {expect,it} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {MeshHeights,NaturalGround} from '../src/world/natural-ground';
import {drawnWater,hangingWater} from '../scripts/audit-surfaces';
const source=[
 {lat:50.71219708850365,lon:-119.7574029268813,height:648.3735628081486},
 {lat:50.71220874130941,lon:-119.75740359771595,height:648.5927583137527},
 {lat:50.7121871592623,lon:-119.75740355048434,height:648.1900051878765}
];
it('retains the native bank around the mapped unnamed lake instead of the 400 m interpolated terrain edge',async()=>{
 const {race,tiles}=await drawnTiles([[489000,490200]]),tile=tiles.find(t=>t.id==='hwy1-kamloops-salmon-arm-018')!,g=tile.ground!;
 expect(g.inland).toBeDefined();const land=new SurfaceSampler([g],24),sheet=drawnWater(g.inland!),water=new SurfaceSampler([sheet],24);
 for(const s of source){
  const q=race.route.frame.toLocal(s),y=land.sampleHeight(q.x-tile.anchor.x,q.z-tile.anchor.z);expect(y).toBeDefined();
  const actual=race.route.frame.toGlobal({...q,y:y!+tile.anchor.y}).height;
  if(process.env.TCR_AUDIT_HARPER==='1')console.log(JSON.stringify({source:s.height,actual}));
  expect(Math.abs(actual-s.height)).toBeLessThan(6);
 }
 const q=race.route.frame.toLocal(source[0]!),x=q.x-tile.anchor.x,z=q.z-tile.anchor.z;let wet=false;
 for(let dx=-6;dx<=6;dx+=.5)for(let dz=-6;dz<=6;dz+=.5)if(water.sampleHeight(x+dx,z+dz)!==undefined)wet=true;
 expect(wet).toBe(true);
 const hanging=hangingWater(g,sheet);if(process.env.TCR_AUDIT_HARPER==='1')console.log(JSON.stringify({hanging}));
 expect(hanging.count).toBe(0);
},120000);
it('uses an explicit native correction only over coarse triangles, not fine or neighboring detailed mesh',()=>{
 const coarse={positions:[0,10,0,400,10,0,0,10,400],indices:[0,2,1],anchor:{x:0,y:0,z:0}};
 const fine={positions:[0,12,0,20,12,0,0,12,20],indices:[0,2,1],anchor:{x:500,y:0,z:0}};
 const survey=(x:number,z:number,y:number)=>y+15;
 const a=new NaturalGround(new MeshHeights(coarse),coarse,[new MeshHeights(fine)],()=>100,undefined,survey);
 const b=new NaturalGround(new MeshHeights(coarse),coarse,[new MeshHeights(fine)],()=>100);
 expect(a.at(30,30)!.height).toBeCloseTo(b.at(30,30)!.height+15,8);
 expect(a.at(502,2)).toEqual(b.at(502,2));
});
