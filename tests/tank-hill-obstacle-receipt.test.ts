import {it} from 'vitest';
import {drawnTiles,raceWorld} from './support/ground-tiles';
import {TANK_HILL} from '../src/world/generated/tank-hill';
import {collectTankHillObstacles} from './support/tank-hill-obstacles';
/** Actual structure, rail/barrier, water and solid tree witnesses. */
it.skipIf(!process.env.TANK_HILL_OBSTACLE_RECEIPT)('collects actual rebuilt structure, water and things in changed native tiles',async()=>{
 const world=await raceWorld(),section=world.sections.find(s=>s.world.route.id===TANK_HILL.routeId)!,offset=section.offsetM;
 const {race,tiles}=await drawnTiles([[offset+TANK_HILL.scope[0]-30,offset+TANK_HILL.scope[1]+30]]);
 collectTankHillObstacles(race,tiles,process.env.TANK_HILL_OBSTACLE_RECEIPT!);
},180000);
