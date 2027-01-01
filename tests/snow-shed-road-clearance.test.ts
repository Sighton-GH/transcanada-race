import {expect,it} from 'vitest';
import {raceWorld,drawnTiles} from './support/ground-tiles';
import {sheds} from '../src/world/generated/pass-structures';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {carriagewayLayout,twoWayLaneCentres} from '../src/world/carriageway';
import {westboundAt} from '../src/world/westbound';
import {oppositeAt} from '../src/world/medians';
import {eastHasExtra} from '../src/world/lane-survey';

// The source-derived gallery list already checks side walls, lighting and
// timber. Test the installed road and terrain as well, including the portals.
it.each([{name:'western',list:sheds.slice(0,3)},{name:'eastern',list:sheds.slice(3)}])('keeps every $name Rogers Pass shed lane clear of terrain and beneath their roofs',async({list})=>{
 const race=await raceWorld(),sec=race.sections.at(-2)!,ranges=list.map(d=>[d.from+sec.offsetM-15,d.to+sec.offsetM+15] as const);
 const {tiles}=await drawnTiles(ranges);
 const surfaces=tiles.flatMap(t=>t.surfaces.filter(s=>['road','terrain','structure'].includes(s.kind)).map(s=>({kind:s.kind,anchor:t.anchor,sampler:new SurfaceSampler([s],16)})));
 const sample=(kind:string,x:number,z:number,low:number,high:number)=>surfaces.filter(t=>t.kind===kind).map(t=>t.sampler.sampleHeight(x-t.anchor.x,z-t.anchor.z,low-t.anchor.y,high-t.anchor.y)).some(h=>h!==undefined);
 const errors:unknown[]=[];let n=0;
 for(const d of list)for(const local of [d.from+2,d.from+(d.to-d.from)*.25,(d.from+d.to)/2,d.from+(d.to-d.from)*.75,d.to-2]){
  const s=local+sec.offsetM,e=race.route.sample(s),divided=race.route.hasOppositeCarriageway(s),mapped=westboundAt(race.route,s);
  const side=oppositeAt(race.route,s,e.width).centreM,w=mapped??{...e,x:e.x+Math.cos(e.heading)*side,z:e.z-Math.sin(e.heading)*side};
  const twoWay=twoWayLaneCentres(e.width,eastHasExtra(race.route,s)),share=race.route.dividedShare(s),slowE=carriagewayLayout(e.width).laneCentresM[0]!,slowW=carriagewayLayout(w.width).laneCentresM[0]!;
  // A lane in a divided span may still be opening or merging. Vehicles
  // follow the same blended slow-lane goal as the traffic coordinator.
  const roads=share>0&&share<1?[{car:e,sign:1,lanes:twoWay.ours.map(l=>l+(slowE-l)*share).concat(twoWay.theirs.map(l=>l+(side-slowW-l)*share))}]:divided?[{car:e,sign:1,lanes:carriagewayLayout(e.width).laneCentresM},{car:w,sign:-1,lanes:carriagewayLayout(w.width).laneCentresM}]:[{car:e,sign:1,lanes:[...twoWay.ours,...twoWay.theirs]}];
  for(const {car,sign,lanes} of roads){
   for(const offset of lanes)for(const shift of [-.65,0,.65]){
    const l=(offset+shift)*sign,x=car.x+Math.cos(car.heading)*l,z=car.z-Math.sin(car.heading)*l;
    const road=sample('road',x,z,car.y-.8,car.y+1),roof=sample('structure',x,z,car.y+5.6,car.y+8.9);
    const terrain=sample('terrain',x,z,car.y+.25,car.y+5.5),obstructed=sample('structure',x,z,car.y+.3,car.y+4.8);
    if(!road||!roof||terrain||obstructed)errors.push({local,sign,l,road,roof,terrain,obstructed});n++;
   }
  }
 }
 console.log({n,errors});expect(n).toBeGreaterThan(25);expect(errors).toEqual([]);
},240000);
