import {it} from 'vitest';
import {drawnTiles,raceWorld} from './support/ground-tiles';
import {collectTankHillReceipt} from './support/tank-hill-receipt';
import {TANK_HILL} from '../src/world/generated/tank-hill';
/** Diagnostic: obtain actual prior/current native-frame installed mesh
 * receipts using the same source package, not inferred centre heights. */
it.skipIf(!process.env.TANK_HILL_RECEIPT)('collects installed Tank Hill native surface/road rows',async()=>{
 const pre=await raceWorld(),section=pre.sections.find(s=>s.world.route.id===TANK_HILL.routeId)!,offset=section.offsetM;
 const [from,to]=TANK_HILL.scope,lo=from-210,hi=to+210;
 const {race,tiles}=await drawnTiles(process.env.TANK_HILL_FULL_RECEIPT==='1'?[[offset+117600,offset+124400]]:[[offset+lo,offset+hi]]);
 // Fixed bounds derived from native source row coordinates, with margin for
 // former road, railway and graded ground over the affected approach blend.
 collectTankHillReceipt(race,tiles,process.env.TANK_HILL_RECEIPT!);
},240000);
