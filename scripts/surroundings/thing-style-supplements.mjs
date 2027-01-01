/** Retype existing mapped objects whose coarse OSM class hides an observed
 * exterior subtype. Match their exact pinned source geometry, never add a
 * second object or alter its position, diameter or measured height. */
import {THINGS,THING_STYLE} from '../../src/world/land-classes.ts';
import {CELL_M,STEP_M} from './land-common.mjs';
export const LOW_CLARIFIER_STYLE=THING_STYLE.clarifier;
export function supplementThingStyles(route,cells,records){
 const updates=[];
 for(const record of records){
  if(record.routeId!==route.id)continue;
  for(const way of record.ways){
   if(!Number.isSafeInteger(way.wayId)||way.tags.man_made!=='storage_tank'||way.points.length<4||!way.points.every(([id,lat,lon])=>Number.isSafeInteger(id)&&Number.isFinite(lat)&&Number.isFinite(lon)))throw Error('Invalid tank source '+way.wayId);
   const coords=way.points.map(([,lat,lon])=>route.frame.toLocal({lat,lon,height:route.frame.origin.height}));
   const x0=Math.min(...coords.map(p=>p.x)),x1=Math.max(...coords.map(p=>p.x)),z0=Math.min(...coords.map(p=>p.z)),z1=Math.max(...coords.map(p=>p.z));
   const x=(x0+x1)/2,z=(z0+z1)/2,diameter=Math.max(x1-x0,z1-z0),matches=[];
   for(const [key,c] of Object.entries(cells))for(const [index,r] of c.things.entries()){
    if(r[0]!==THINGS.tank)continue;
    const distance=Math.hypot(c.i*CELL_M+r[1]*STEP_M-x,c.j*CELL_M+r[2]*STEP_M-z);
    if(distance<=1&&Math.abs(r[4]/10-diameter)<=1)matches.push({key,c,index,r,distance});
   }
   if(matches.length!==1)throw Error('Expected one pinned mapped tank '+way.wayId+', found '+matches.length);
   const {key,c,index,r,distance}=matches[0];if(r[3]!==0)throw Error('Mapped height requires review for '+way.wayId);
   if(r[5]===LOW_CLARIFIER_STYLE)continue;if(r.length!==5)throw Error('Unexpected existing tank style '+way.wayId);
   c.things[index]=[...r,LOW_CLARIFIER_STYLE];updates.push({key,way:way.wayId,distance,diameter});
  }
 }
 return updates;
}
