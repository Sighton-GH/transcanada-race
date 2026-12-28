import {THINGS} from '../../src/world/land-classes.ts';
import {gunzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
export function civicKind(t){
 if(t.amenity==='bench')return THINGS.bench;
 if(t.amenity==='school')return THINGS.school;
 if(t.leisure==='playground')return THINGS.play;
 if(t.leisure==='pitch')return THINGS.pitch;
 if(t.leisure==='park')return THINGS.park;
 if(t.landuse==='railway')return THINGS.yard;
 if(t.landuse==='quarry')return THINGS.pit;
 if(t.industrial==='port'||t.landuse==='port'||t.harbour==='yes')return THINGS.port;
 if(t.industrial==='sawmill'||t.man_made==='sawmill')return THINGS.mill;
 if(['plant','substation'].includes(t.power))return THINGS.plant;
 return -1;
}
export function enrich(extract,path){
 const points=new Map(extract.groups.points.map(p=>[p.id,p]));
 for(const item of extract.groups.land)if(civicKind(item.tags)>=0&&!points.has(item.id))points.set(item.id,item);
 if(path){
   const data=JSON.parse(gunzipSync(readFileSync(path),{maxOutputLength:64000000}));
   for(const [id,[lat,lon,tags]] of Object.entries(data)){
     if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)throw Error('Invalid coordinate '+id);
     if(!points.has(id))points.set(id,{id,tags,outlines:[[[lat,lon]]],roles:'',lost:0});
   }
   extract.source.push('OpenStreetMap furniture via Overpass');
 }
 extract.groups.points=[...points.values()];
}
