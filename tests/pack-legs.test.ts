import {bendWindow,trafficPreview} from "../src/ai/far-traffic";
import {readFileSync} from 'node:fs';
import {it,expect} from 'vitest';
import manifest from '../tools/legs/highway-1-legs.json';
import {WorldRoute} from '../src/world/route';
import {trafficRoad,tableRoad} from '../src/ai/far-traffic';
import {haulLimit} from '../src/ai/haul';
import {units} from '../src/vehicles/traffic-rigs';
import {ContactLoad} from '../src/vehicles/contact';

for(const leg of manifest.legs)it(leg.id+' samples both directions and every combination',()=>{
 const read=(name:string)=>JSON.parse(readFileSync(leg.world+'/'+name,'utf8'));
 const road=new WorldRoute(read(read('route-manifest.json').route.url.split('/').pop()));
 const lengths=Object.values(units).map(parts=>parts.reduce<number>((a,b)=>a+b,0));
 for(let s=0;s<road.length;s+=1000){
  expect(tableRoad(road,s)).toEqual(trafficRoad(road,s,-1));
  for(const dir of [-1,1] as const){
   const at=trafficRoad(road,s,dir);
   if(s>6&&s<road.length-6){
    const sample=trafficPreview(road,dir),angle=sample(s+5).heading-sample(s-5).heading;
    expect(bendWindow(road,dir).at(s)).toBeCloseTo(Math.atan2(Math.sin(angle),Math.cos(angle))/10,10);
   }
   for(const length of lengths)expect(haulLimit(road,s,dir,length,.55)).toBeGreaterThan(0);
   const h=at.heading,dx=Math.sin(h)*dir,dz=Math.cos(h)*dir;
   const normal=Math.abs(dx*Math.cos(h)-dz*Math.sin(h));
   expect(new ContactLoad().add(0,3,normal,25,1,false)).toBeLessThan(new ContactLoad().add(0,3,25,0,1,false));
  }
 }
});
