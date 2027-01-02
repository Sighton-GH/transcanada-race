import {expect,it} from 'vitest';
import {drawnTiles,raceWorld} from './support/ground-tiles';
import {TANK_HILL} from '../src/world/generated/tank-hill';
import {collectTankHillReceipt} from './support/tank-hill-receipt';
import {collectTankHillObstacles} from './support/tank-hill-obstacles';
/** One actual stream of both full support and inner obstacle witnesses. */
it.skipIf(!process.env.TANK_HILL_PARITY_PREFIX)('captures exact full native support and inner obstruction geometry in one installation',async()=>{
 const world=await raceWorld(),section=world.sections.find(s=>s.world.route.id===TANK_HILL.routeId)!,offset=section.offsetM;
 const {race,tiles}=await drawnTiles([[offset+117600,offset+124400]]);
 const inner=tiles.filter(t=>/hwy1-hope-cache-creek-05[45]$/.test(t.id));expect(inner).toHaveLength(2);
 const prefix=process.env.TANK_HILL_PARITY_PREFIX!;expect(process.env.TANK_HILL_FULL_RECEIPT).toBe('1');
 collectTankHillReceipt(race,tiles,prefix+'-full.json');const fullObstacles=process.env.TANK_HILL_FULL_OBSTRUCTIONS==='1';collectTankHillObstacles(race,fullObstacles?tiles:inner,prefix+'-obstacles.json',fullObstacles);
},240000);
