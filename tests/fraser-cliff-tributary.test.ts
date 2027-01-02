import {expect,it} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {LocalFrame} from '../src/world/geodesy';
import {fraserTributaryBank} from '../src/world/fraser-tributary-bank';
import {drawnWater,hangingWater} from '../scripts/audit-surfaces';

/** OSM way 202843672 v2 is a steep mapped tributary, not the Fraser channel.
 * The 1 m HRDEM source at this hillside puts the bank near 154 m ellipsoidal;
 * the old river-bank carve lowered it to 76 m, then water hung 82 m in the air. */
it('retains the measured high tributary bank instead of carving it to the Fraser datum',async()=>{
 const {race,tiles}=await drawnTiles([[225400,226200]]),tile=tiles.find(t=>t.id==='hwy1-hope-cache-creek-024')!,g=tile.ground!;
 expect(g?.inland).toBeDefined();const ground=new SurfaceSampler([g],24),sheet=drawnWater(g.inland!),water=new SurfaceSampler([sheet],24);
 const src=[{lat:49.78840425501467,lon:-121.44771265737519,height:154.8585749445483},{lat:49.78840816844963,lon:-121.44773976619338,height:153.65972812660038},{lat:49.788392270784634,lon:-121.44771563793238,height:155.08902256470174}];
 for(const p of src){const q=race.route.frame.toLocal(p),y=ground.sampleHeight(q.x-tile.anchor.x,q.z-tile.anchor.z);expect(y).toBeDefined();const actual=race.route.frame.toGlobal({...q,y:y!+tile.anchor.y}).height;if(process.env.TCR_AUDIT_FRASER==='1')console.log(JSON.stringify({source:p,actual}));expect(Math.abs(actual-p.height)).toBeLessThan(15);}
 const q=race.route.frame.toLocal(src[0]!),x=q.x-tile.anchor.x,z=q.z-tile.anchor.z;let hasWater=false;
 for(let dx=-6;dx<=6;dx+=.5)for(let dz=-6;dz<=6;dz+=.5){const y=water.sampleHeight(x+dx,z+dz);if(y!==undefined)hasWater=true;}
 expect(hasWater).toBe(true);const hanging=hangingWater(g,sheet);if(process.env.TCR_AUDIT_FRASER==='1')console.log(JSON.stringify({hanging}));expect(hanging.count).toBe(0);
},120000);


it('caps only excessive local lowering and does not raise ground or affect the far bank',()=>{
 const origin={lat:49.78840816844963,lon:-121.44773976619338,height:153.65972812660038},f=new LocalFrame(origin),guard=fraserTributaryBank(origin);
 expect(guard(0,0,0,82)).toBeLessThan(8);expect(guard(0,0,0,1)).toBe(1);expect(guard(0,0,0,0)).toBe(0);
 const outside=f.toLocal({lat:49.7901,lon:-121.447739766,height:170});expect(guard(outside.x,outside.z,outside.y,82)).toBe(82);
});
