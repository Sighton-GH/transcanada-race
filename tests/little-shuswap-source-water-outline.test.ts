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

const routeId='hwy1-kamloops-salmon-arm-dev-v1',dir='assets/geodata/hwy1-kamloops-salmon-arm/world',sha=(s:unknown)=>createHash('sha256').update(JSON.stringify(s)).digest('hex');
const records=JSON.parse(readFileSync('tools/surroundings/water-relation-supplements.json','utf8'));
const record=records.find((r:{relationId:number;routeId:string})=>r.relationId===11359982&&r.routeId===routeId);
// The complete source lake is wet in two formerly odd scanline bands.
const wet:Record<string,readonly[number,number]>={'0,0':[2675.4872,3624.5],'0,1':[2888.2188,4341.75]};
const dry:Record<string,readonly[number,number]>={'0,0':[544.8866,2768.25]};
function areaWater(cell:LandCell,index:number){return outline(new LandUse(new Map(),[new OpenCell({...cell,land:[cell.land[index]!],rivers:[]})]));}
function edges(cell:LandCell,index:number){return new OpenCell({...cell,land:[cell.land[index]!],rivers:[]}).areas[0]!.edges;}
function odd(e:Float64Array,z:number){let total=0;for(let j=0;j<e.length;j+=4)if((e[j+1]>z)!==(e[j+3]>z))total++;return total%2===1;}

it('restores two exact Little Shuswap Lake rows from the complete pinned source',()=>{
 const mapped=JSON.parse(gunzipSync(readFileSync('tools/surroundings/land-cells.json.gz')).toString('utf8')) as Record<string,Record<string,LandCell>>;
 const raw=mapped[routeId]!,keys=Object.keys(record.replace),before=Object.fromEntries(keys.map(k=>[k,structuredClone(raw[k])]));
 // The same route also contains the larger Shuswap Lake relation. Do not
 // replace its raw rows during this independent Little Shuswap repair.
 const unrelated=sha(raw['2,1']);expect(supplementWaterRelations({id:routeId},raw,[record])).toHaveLength(2);expect(sha(raw['2,1'])).toBe(unrelated);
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
 const serialized=JSON.stringify(raw);expect(supplementWaterRelations({id:routeId},raw,[record])).toEqual([]);expect(JSON.stringify(raw)).toBe(serialized);
});
