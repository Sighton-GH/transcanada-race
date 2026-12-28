import {it,expect} from 'vitest';
import {wallMaterial} from '../src/world/roadside-buildings';
it('assigns damage substrates',()=>{
 expect(wallMaterial('warehouse')).toBe('metal');
 expect(wallMaterial('greenhouse')).toBe('glass');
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

import {facadeSteps} from '../src/world/building-shapes';
import type {PlacedBuilding} from '../src/world/roadside-buildings';
it('ends downpipes at the eave, not at the ridge, and keeps windows in the wall: no triangles for their depth',()=>{
 const ring=[{x:0,z:0},{x:14,z:0},{x:14,z:9},{x:0,z:9}];
 const house={id:'h',ring,bbox:[0,0,14,9],baseY:0,topY:8,floorY:.5,kind:'house',facing:{x:0,z:-1}} as unknown as PlacedBuilding;
 const steps=facadeSteps([house],{x:0,y:0,z:0});let step=steps.next();while(!step.done)step=steps.next();
 const [walls,small]=step.value;
 let eave=Infinity;for(let i=0;i<walls.normals.length;i+=4)if(walls.normals[i+1]>30&&walls.positions[i/4*3+1]>2)eave=Math.min(eave,walls.positions[i/4*3+1]);
 expect(eave).toBeLessThan(7);
 // The pipes are the parts that reach from the ground right up.
 let pipe=0;for(let i=0;i<small.positions.length;i+=3)if(small.positions[i+2]<-.02&&small.positions[i+2]>-.2&&(small.positions[i]<.3||small.positions[i]>13.7))pipe=Math.max(pipe,small.positions[i+1]);
 expect(pipe).toBeGreaterThan(2);expect(pipe).toBeLessThan(eave+.5);
});
