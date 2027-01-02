import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {expect,it} from 'vitest';
import {LAND_CELLS} from '../src/world/generated/land-cells';
import {OpenCell,type LandCell} from '../src/world/land-map';
import {LAND} from '../src/world/land-classes';
import {LandUse} from '../src/world/land-use';
import {outline,insideWater} from '../src/world/water-outline';
// @ts-expect-error build-time executable has no TS declaration
import {supplementWaterRelations} from '../scripts/surroundings/water-relation-supplements.mjs';

const routeId='hwy1-salmon-arm-revelstoke-dev-v1',dir='assets/geodata/hwy1-salmon-arm-revelstoke/world',sha=(s:unknown)=>createHash('sha256').update(JSON.stringify(s)).digest('hex');
const records=JSON.parse(readFileSync('tools/surroundings/water-relation-supplements.json','utf8'));
const record=records.find((r:{relationId:number;routeId:string})=>r.relationId===2903415&&r.routeId===routeId);
// Complete-source mapped lake points on the formerly odd bands, each well
// inside the source bank (at least 141m), with the old area guard rejecting it.
const wet:Record<string,readonly[number,number]>={'-6,-4':[-21698.9646,-13570.75],'-7,-5':[-26624,-16967.5],'-8,-5':[-28980.6661,-17273.25],'-6,-3':[-21905.7557,-12177.25]};
const dry:Record<string,readonly[number,number]>={'-6,-4':[-23739.7357,-16265.75],'-7,-5':[-26510.3267,-18561.75],'-8,-5':[-30029.9729,-17711.75]};
function areaWater(cell:LandCell,index:number){return outline(new LandUse(new Map(),[new OpenCell({...cell,land:[cell.land[index]!],rivers:[]})]));}
function edges(cell:LandCell,index:number){return new OpenCell({...cell,land:[cell.land[index]!],rivers:[]}).areas[0]!.edges;}
function odd(e:Float64Array,z:number){let total=0;for(let j=0;j<e.length;j+=4)if((e[j+1]>z)!==(e[j+3]>z))total++;return total%2===1;}

it('restores four exact adjacent-section Shuswap Lake rows from the complete pinned source',()=>{
 const mapped=JSON.parse(gunzipSync(readFileSync('tools/surroundings/land-cells.json.gz')).toString('utf8')) as Record<string,Record<string,LandCell>>;
 const raw=mapped[routeId]!,keys=Object.keys(record.replace),before=Object.fromEntries(keys.map(k=>[k,structuredClone(raw[k])]));
 const otherSha=sha(mapped['hwy1-kamloops-salmon-arm-dev-v1']);
 // Same relation appears in a different route frame; only this exact section
 // is selected by the generator. The already repaired west section is untouched.
 expect(supplementWaterRelations({id:routeId},raw,records)).toHaveLength(4);expect(sha(mapped['hwy1-kamloops-salmon-arm-dev-v1'])).toBe(otherSha);
 for(const key of keys){
  const a=before[key]!,b=raw[key]!,index=a.land.findIndex(row=>sha(row)===record.replace[key]);expect(index).toBeGreaterThanOrEqual(0);
  expect({...a,land:[]}).toEqual({...b,land:[]});expect(a.land.length).toBe(b.land.length);expect(a.land.filter((row,i)=>sha(row)!==sha(b.land[i]))).toHaveLength(1);expect(b.land[index]![0]).toBe(LAND.water);
  const old=edges(a,index),correct=areaWater(b,index),[x,z]=wet[key]!;
  expect(odd(old,z)).toBe(true);expect(insideWater(old,x,z)).toBe(false);expect(correct.hit(x,z)).toBe(true);
  if(dry[key])expect(correct.hit(...dry[key]!)).toBe(false);
  for(const ring of b.land[index]![1]){let x=0,z=0;for(let i=2;i<ring.length;i+=2){x+=ring[i];z+=ring[i+1];}expect(x).toBe(0);expect(z).toBe(0);}
  const digest=LAND_CELLS[routeId]![key]![0],name=`cell-${key.replace(',','_').replaceAll('-','m')}-${digest.slice(0,12)}.json`,fitted=JSON.parse(readFileSync(`${dir}/land/${name}`,'utf8')) as LandCell;
  expect(fitted.land.some(row=>sha(row)===sha(b.land[index]))).toBe(true);
 }
 const serialized=JSON.stringify(raw);expect(supplementWaterRelations({id:routeId},raw,records)).toEqual([]);expect(JSON.stringify(raw)).toBe(serialized);
});
