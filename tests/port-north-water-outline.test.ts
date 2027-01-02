import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {LAND} from '../src/world/land-classes';
import {OpenCell,SQUARE_M,useOfSquare,type LandCell} from '../src/world/land-map';
import {LandUse} from '../src/world/land-use';
import {outline,insideWater} from '../src/world/water-outline';

it('does not flood a whole half-plane when a mapped bank row has an odd intersection count',()=>{
 const open=new Float64Array([0,0,0,10,10,0,10,10,30,0,30,10]);
 // Three banks, rather than a closed boundary: land-map's painter skips this row.
 for(const x of [-5,5,15,25,35])expect(insideWater(open,x,5)).toBe(false);
 const closed=new Float64Array([0,0,0,10,10,0,10,10]);
 expect(insideWater(closed,5,5)).toBe(true);expect(insideWater(closed,-5,5)).toBe(false);
 const island=new Float64Array([0,0,0,10,10,0,10,10,3,3,3,7,7,3,7,7]);
 expect(insideWater(island,2,5)).toBe(true);expect(insideWater(island,5,5)).toBe(false);expect(insideWater(island,8,5)).toBe(true);
});

it('keeps source-mapped dry Cape Horn/Port Mann north industrial ground out of the water sheet while retaining valid waterways',()=>{
 const folder='assets/geodata/hope-drive/world/land';
 const cells=readdirSync(folder).filter(n=>/^cell-(7|8)_m(3|4|5)-/.test(n)).map(n=>new OpenCell(JSON.parse(readFileSync(join(folder,n),'utf8')) as LandCell));
 const squares=new Map<string,ReturnType<typeof useOfSquare>>();
 const use=new LandUse(squares,cells),water=outline(use);
 // Matched May 2025 Street View seed at local (32046.743,-15958.614).
 // Samples along that camera's bearing 120°, on both sides of source road.
 const cx=32046.743222,cz=-15958.613962,b=120*Math.PI/180;
 let dry=0,wet=0;const falseWet:string[]=[];
 const samples: [number,number][]=[];
 for(const f of [0,50,100,150,200,300,400,500,600,750,900,1100])for(const d of [-300,-200,-150,-100,-60,-30,0,30,60,100,150,200,300,400,600])samples.push([cx+Math.sin(b)*f+Math.cos(b)*d,cz+Math.cos(b)*f-Math.sin(b)*d]);
 for(const [x,z] of samples){const i=Math.floor(x/SQUARE_M),j=Math.floor(z/SQUARE_M),k=`${i},${j}`;if(!squares.has(k))squares.set(k,useOfSquare(cells,i,j));}
 for(const [x,z] of samples){const kind=use.at(x,z);if(kind===LAND.water){if(!water.bank(x,z,12)) {wet++;expect(water.hit(x,z)).toBe(true);}continue;}
  // Require an interior dry neighbourhood (rather than a legitimate
  // fractional shoreline or narrow brook below the four-metre map raster).
  if(use.waterWithin(x,z,12)||water.bank(x,z,12))continue;
  dry++;if(water.hit(x,z))falseWet.push(`${x.toFixed(1)},${z.toFixed(1)} kind ${kind}`);
 }
 console.log({dry,wet,falseWet:falseWet.length,first:falseWet.slice(0,8)});
 expect(dry).toBeGreaterThan(80);expect(falseWet).toEqual([]);
});

import {gunzipSync} from 'node:zlib';
// @ts-expect-error build-time generator has no TS declaration
import {supplementWaterRelations,stitchWaterRings} from '../scripts/surroundings/water-relation-supplements.mjs';
it('rebuilds all eight fingerprinted Fraser cells from the closed source relation, retaining islands and true river',()=>{
 const records=JSON.parse(readFileSync('tools/surroundings/water-relation-supplements.json','utf8')),raw=JSON.parse(gunzipSync(readFileSync('tools/surroundings/land-cells.json.gz')).toString('utf8')),cells=raw[records[0].routeId] as Record<string,LandCell>;
 const before=Object.fromEntries(Object.keys(records[0].replace).map(k=>[k,structuredClone(cells[k])]));
 const changes=supplementWaterRelations({id:records[0].routeId},cells,records);
 expect(changes).toHaveLength(8);
 // No rail, street, building, unrelated land or mapped river centreline changed.
 for(const key of Object.keys(records[0].replace)){
  const a=before[key]!,b=cells[key]!;expect({...a,land:[]}).toEqual({...b,land:[]});
  expect(b.land).toHaveLength(a.land.length);expect(a.land.filter((row,i)=>JSON.stringify(row)!==JSON.stringify(b.land[i]))).toHaveLength(1);
 }
 const once=JSON.stringify(cells);expect(supplementWaterRelations({id:records[0].routeId},cells,records)).toEqual([]);expect(JSON.stringify(cells)).toBe(once);
 const open=Object.keys(records[0].replace).map(k=>new OpenCell(cells[k]!)),squares=new Map<string,ReturnType<typeof useOfSquare>>(),use=new LandUse(squares,open),water=outline(use);
 const ask=(x:number,z:number)=>{const i=Math.floor(x/SQUARE_M),j=Math.floor(z/SQUARE_M),key=`${i},${j}`;if(!squares.has(key))squares.set(key,useOfSquare(open,i,j));return use.at(x,z);};
 expect(ask(32046.743,-15958.614)).not.toBe(LAND.water);expect(water.hit(32046.743,-15958.614)).toBe(false);
 // Actual Fraser navigation channel beneath the Port Mann cable-stayed span,
 // source lat/lon 49.2206,-122.8133, and four nearby channel points.
 for(const [x,z] of [[33418.517,-16884.183],[33318.517,-16884.183],[33518.517,-16884.183],[33418.517,-16984.183],[33418.517,-16784.183]]){
  expect(ask(x,z),`${x},${z}`).toBe(LAND.water);expect(water.hit(x,z)).toBe(true);expect(water.river(x,z)).toBe(true);
 }
 // OSM inner way 133897806 immediately north of the bridge is a real dry island.
 expect(ask(33674.496,-16628.549)).not.toBe(LAND.water);expect(water.hit(33674.496,-16628.549)).toBe(false);
 // A missing member throws rather than silently guessing a closure.
 expect(()=>stitchWaterRings([{ref:1,type:'way',geometry:[{lat:0,lon:0},{lat:1,lon:1}]}])).toThrow('missing ring segment');
});
