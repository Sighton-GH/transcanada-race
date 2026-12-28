import {it,expect} from 'vitest';
import {wallMaterial} from '../src/world/roadside-buildings';
import {entrance} from '../src/world/building-shapes';
import {OPENING} from '../src/world/facade-layers';
it('distinguishes loading bays and curtain walls',()=>{
 expect(entrance(OPENING.dock)).toBe(true);
 expect(entrance(OPENING.curtain)).toBe(false);
});
it('assigns damage substrates',()=>{
 expect(wallMaterial('warehouse')).toBe('metal');
 expect(wallMaterial('greenhouse')).toBe('glass');
});
import {bayCut} from '../src/world/building-shapes';
it('drops loading thresholds to floor grade and keeps domestic sills up',()=>{
 const door=bayCut(4,3,OPENING.dock),window=bayCut(4,3,OPENING.house);
 expect(door.bottom).toBe(0);
 expect(door.depth).toBeGreaterThan(window.depth);
 expect(window.bottom).toBeGreaterThan(0);
 expect(door.margin).toBeLessThan(window.margin);
});
it('prefers the measured wall substrate to the use class',()=>{
 expect(wallMaterial('house','brick')).toBe('brick');
 expect(wallMaterial('warehouse','reinforcedconcrete')).toBe('concrete');
});
it('reads compound wall tags before applying use defaults',()=>{
 expect(wallMaterial('house','unknown;Precast_Concrete')).toBe('concrete');
 expect(wallMaterial('office','Brick veneer;glass')).toBe('brick');
 expect(wallMaterial('barn','corrugated-metal')).toBe('metal');
});
import {OsmRoadside} from '../src/world/osm-roadside';
it('retains the station and each wall material in a package round trip',()=>{
 const osm=new OsmRoadside({schema:'tcr-osm-roadside/1',routeId:'local',attribution:'',licence:'',sources:[],osmBase:null,
   buildings:[['w',2,4,[1,1,2,1,1,2],'retail//m/unknown;sheetmetal/station']],
   water:{rowStepM:1,lateralStepM:1,rows:[]}});
 const [b]=osm.buildingsIn(0,5);
 expect(b.service).toBe('station');
 expect(wallMaterial('retail',b.fabric)).toBe('metal');
});
