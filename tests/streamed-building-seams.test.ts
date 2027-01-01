import {readFileSync} from 'node:fs';
import {it,expect} from 'vitest';
import {drawnTiles,raceWorld} from './support/ground-tiles';
import {OsmRoadside,type OsmRoadsideData} from '../src/world/osm-roadside';
import {footprintOf} from '../src/world/roadside-buildings';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {insideRing} from '../src/world/building-kinds';
import {CARD} from '../src/world/land-scatter';
import {THING_STRIDE} from '../src/world/solid-land';
const IDS=['n08f77ecd7f4f','nd8d2920ee35b','n832d74332521','n62b8ea49c4fa','n921f25cc78c3','n175877eebe80','n498f102ccc30'];
const orders=[{name:'west to east',ranges:[[10980,11030],[83580,83625]] as const},{name:'east to west',ranges:[[83625,83625],[83580,83580],[11030,11030],[10980,10980]] as const}];
it.each(orders)('retains and grounds all seven actual seam houses when approaching $name',async({ranges})=>{
 const race=await raceWorld(),own=race.sections[0]!.world.route;
 const data=JSON.parse(readFileSync('assets/geodata/hope-drive/world/osm-roadside/hope-highway-1-dd647e8f577d5a1b.json','utf8')) as OsmRoadsideData;
 const osm=new OsmRoadside({...data,buildings:data.buildings.filter(b=>IDS.includes(b[0]))}),buildings=osm.buildingsIn(0,own.length);
 expect(buildings).toHaveLength(IDS.length);
 const {tiles}=await drawnTiles(ranges);
 // The joined frame is hundreds of kilometres from these footprints.
 // Transform the real geometry back to its source frame, not a guessed
 // corner at road height (which can shift a hillside house sideways).
 const toOwn=race.route.frame.transformTo(own.frame);
 const converted=tiles.map(tile=>{
  const anchor=toOwn.point(tile.anchor),transform=(positions:Float32Array)=>{
   const result=new Float32Array(positions.length);
   for(let i=0;i<positions.length;i+=3){
    const p=toOwn.point({x:tile.anchor.x+positions[i]!,y:tile.anchor.y+positions[i+1]!,z:tile.anchor.z+positions[i+2]!});
    result.set([p.x-anchor.x,p.y-anchor.y,p.z-anchor.z],i);
   }
   return result;
  };
  const ground=tile.ground,terrain=ground?new SurfaceSampler([{positions:transform(ground.positions),indices:ground.indices}],48):undefined;
  return {tile,anchor,terrain,walls:tile.surfaces.filter(s=>s.kind==='building').map(s=>transform(s.positions)),roofs:tile.surfaces.filter(s=>s.kind==='roof').map(s=>transform(s.positions))};
 });
 const treePoints=tiles.flatMap(({ground,anchor})=>{
  const points=(ground?.trees??[]).map(t=>toOwn.point(t));
  for(const rows of [ground?.forest,ground?.solidLand?.close])if(rows)for(let i=0;i+4<rows.length;i+=5)points.push(toOwn.point({x:rows[i]!,y:rows[i+1]!,z:rows[i+2]!}));
  for(const part of ground?.cards??[])for(let i=0;i+11<part.positions.length;i+=12){
   const layer=part.kind[i/3*4]!;if(layer<=CARD.aspen||layer>=CARD.species)points.push(toOwn.point({x:anchor.x+part.positions[i]!,y:anchor.y+part.positions[i+1]!,z:anchor.z+part.positions[i+2]!}));
  }
  return points;
 });
 const solids=tiles.flatMap(({ground})=>{
  const points=[];const rows=ground?.solidLand?.things;if(rows)for(let i=0;i+THING_STRIDE<=rows.length;i+=THING_STRIDE)if(rows[i+5]!>1.5)points.push(toOwn.point({x:rows[i]!,y:rows[i+1]!,z:rows[i+2]!}));
  return points;
 });
 const errors:string[]=[];
 for(const b of buildings){
  const tile=converted.find(({tile:t})=>t.interval[0]<=b.chainage&&t.interval[1]>b.chainage)!;
  const ring=footprintOf(own,b);
  if(treePoints.some(p=>insideRing(ring,p.x,p.z)))errors.push(`${b.id} at ${b.chainage}: tree trunk/card in restored building`);
  if(solids.some(p=>insideRing(ring,p.x,p.z)))errors.push(`${b.id} at ${b.chainage}: other fixed object in restored building`);
  for(const p of ring){
   const nearby:number[]=[];let nearest=Infinity;
   for(const wall of tile.walls)for(let i=0;i<wall.length;i+=3){
    const d=Math.hypot(p.x-wall[i]!-tile.anchor.x,p.z-wall[i+2]!-tile.anchor.z);
    if(d<.3){nearest=Math.min(nearest,d);nearby.push(wall[i+1]!+tile.anchor.y);}
   }
   if(nearest===Infinity){errors.push(`${b.id} at ${b.chainage}: missing mapped wall corner`);continue;}
   const base=Math.min(...nearby);let h:number|undefined;
   for(const {anchor,terrain} of converted){
    const hit=terrain?.sampleHeight(p.x-anchor.x,p.z-anchor.z);
    if(hit!==undefined)h=h===undefined?hit+anchor.y:Math.max(h,hit+anchor.y);
   }
   if(h===undefined||h-base<.12)errors.push(`${b.id} at ${b.chainage}: floating corner ${h===undefined?'no ground':(base-h).toFixed(3)}m`);
  }
  const roofCount=(of:typeof tile)=>ring.filter(p=>of.roofs.some(roof=>{
   for(let i=0;i<roof.length;i+=3)if(Math.hypot(p.x-roof[i]!-of.anchor.x,p.z-roof[i+2]!-of.anchor.z)<.3)return true;
   return false;
  })).length;
  if(roofCount(tile)!==ring.length)errors.push(`${b.id} at ${b.chainage}: mapped roof not complete`);
  if(converted.some(other=>other!==tile&&roofCount(other)===ring.length))errors.push(`${b.id} at ${b.chainage}: duplicate roof in another tile`);
 }
 expect(errors).toEqual([]);
},180000);
