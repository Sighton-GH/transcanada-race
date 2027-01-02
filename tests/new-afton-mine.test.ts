import {expect,it} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {newAftonMineGround,pavedLotGround} from '../src/world/mine-ground';
import {LAND} from '../src/world/land-classes';
import {LocalFrame} from '../src/world/geodesy';

// Independent MRDEM native values at the same actual old terrain locations:
// retained source block and WGS84 conversion recorded in the provenance receipt.
const source=[
{lat:50.659464508135,lon:-120.532860503269,height:684.234991929,source:688.632721336},
{lat:50.659644336876,lon:-120.532864867367,height:682.886970086,source:686.490187252},
{lat:50.659824172270,lon:-120.532869251689,height:681.420757864,source:684.269345064},
{lat:50.659467060973,lon:-120.532577511644,height:685.331596228,source:690.346521843},
{lat:50.659646890978,lon:-120.532581878538,height:683.960507532,source:687.963997941},
{lat:50.659826715963,lon:-120.532586229857,height:682.680945577,source:685.597526263},
{lat:50.659469610607,lon:-120.532294512366,height:686.473505794,source:691.979084572},
{lat:50.659649434227,lon:-120.532298858600,height:685.216803830,source:689.427981966},
{lat:50.659829239913,lon:-120.532303149693,height:684.283532554,source:686.732103927}
];

it('preserves source terrain at the mapped industrial mine rather than grading it as a parking lot',async()=>{
 const {race,tiles}=await drawnTiles([[428500,430400]]);
 const tile=tiles.find(t=>t.id==='hwy1-cache-creek-kamloops-029')!,g=tile.ground!,sam=new SurfaceSampler([g],24);
 for(const s of source){
  const p=race.route.frame.toLocal(s),y=sam.sampleHeight(p.x-tile.anchor.x,p.z-tile.anchor.z);expect(y).toBeDefined();
  const actual=race.route.frame.toGlobal({...p,y:y!+tile.anchor.y}).height;
  if(process.env.TCR_AUDIT_MINE==='1')console.log(JSON.stringify({source:s.source,actual}));
  expect(Math.abs(actual-s.source)).toBeLessThan(2.5);
 }
 expect(g.lotSlope?.grade??0).toBeLessThanOrEqual(.05);
},120000);

it('keeps explicit parking and unrelated industrial land eligible for grading',()=>{
 const origin=source[4]!,frame=new LocalFrame(origin),mine=newAftonMineGround('hwy1-cache-creek-kamloops-dev-v1',origin)!;
 expect(mine(0,0)).toBe(true);
 const outside=frame.toLocal({lat:50.700,lon:-120.53,height:690});
 expect(mine(outside.x,outside.z)).toBe(false);
 expect(newAftonMineGround('other',origin)).toBeUndefined();
 expect(pavedLotGround(LAND.industrial,true)).toBe(false);
 expect(pavedLotGround(LAND.industrial,false)).toBe(true);
 expect(pavedLotGround(LAND.parking,true)).toBe(true);
 expect(pavedLotGround(LAND.commercial,true)).toBe(true);
});
