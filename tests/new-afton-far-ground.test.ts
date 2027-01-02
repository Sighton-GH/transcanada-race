import {expect,it} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {LocalFrame} from '../src/world/geodesy';
import {newAftonFarGroundSampler} from '../src/world/new-afton-far-ground';

// Retain the exact old geographic sample position (including height for
// the frame transform) and independently observed native MRDEM elevation.
const source=[
{lat:50.661254905127,lon:-120.518313350949,height:636.362006284,source:571.759582861},
{lat:50.661434699225,lon:-120.518317545632,height:635.673520946,source:575.396793862},
{lat:50.661614451485,lon:-120.518321614328,height:635.733280590,source:580.007027239},
{lat:50.661257640786,lon:-120.518031006064,height:633.554759563,source:561.916076242},
{lat:50.661437393124,lon:-120.518035073655,height:633.614456495,source:565.508976055},
{lat:50.661617145452,lon:-120.518039141277,height:633.674216180,source:570.068550659},
{lat:50.661260289592,lon:-120.517748401427,height:632.288894817,source:551.887755036},
{lat:50.661440043177,lon:-120.517752471562,height:632.327095144,source:555.619937489},
{lat:50.661619797072,lon:-120.517756542684,height:632.359674198,source:559.815559865}
];
it('retains native source terrain in the far mine-pit where the original detailed package has no surface',async()=>{
 const {race,tiles}=await drawnTiles([[429800,430700]]);
 const tile=tiles.find(t=>t.id==='hwy1-cache-creek-kamloops-030')!,g=tile.ground!,sam=new SurfaceSampler([g],24);
 for(const s of source){
  const p=race.route.frame.toLocal(s),y=sam.sampleHeight(p.x-tile.anchor.x,p.z-tile.anchor.z);expect(y).toBeDefined();
  const actual=race.route.frame.toGlobal({...p,y:y!+tile.anchor.y}).height;
  if(process.env.TCR_AUDIT_MINE==='1')console.log(JSON.stringify({source:s.source,actual}));
  expect(Math.abs(actual-s.source)).toBeLessThan(3);
 }
 expect(g.lotSlope?.grade??0).toBeLessThanOrEqual(.05);
},120000);

it('uses a bounded native survey only on the correct route and leaves distant fallback alone',()=>{
 const origin={...source[4]!,height:source[4]!.source},frame=new LocalFrame(origin);
 const survey=newAftonFarGroundSampler('hwy1-cache-creek-kamloops-dev-v1',origin)!;
 expect(Math.abs(survey(0,0,59))).toBeLessThan(3);
 const outside=frame.toLocal({lat:50.673,lon:-120.518,height:565});
 expect(survey(outside.x,outside.z,59)).toBe(59);
 expect(newAftonFarGroundSampler('other',origin)).toBeUndefined();
});
