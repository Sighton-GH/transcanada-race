import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {expect,it} from 'vitest';
import {LAND_CELLS} from '../src/world/generated/land-cells';
import {OpenCell,type LandCell} from '../src/world/land-map';
import {LAND} from '../src/world/land-classes';
import {LandUse} from '../src/world/land-use';
import {outline,insideWater} from '../src/world/water-outline';
import {LocalFrame,type Geodetic} from '../src/world/geodesy';
// @ts-expect-error build-time executable has no TS declaration
import {supplementWaterRelations} from '../scripts/surroundings/water-relation-supplements.mjs';

const routeId='hwy1-revelstoke-golden-dev-v1',dir='assets/geodata/hwy1-revelstoke-golden/world',sha=(s:unknown)=>createHash('sha256').update(JSON.stringify(s)).digest('hex');
const records=JSON.parse(readFileSync('tools/surroundings/water-relation-supplements.json','utf8'));
const record=records.find((r:{relationId:number})=>r.relationId===10693231);
// Source-backed dry points inside old odd scanline false-wet bands; actual
// river and island witnesses are explicitly separated, not filled by parity.
const dry:Record<string,readonly[number,number]>={'3,4':[14336,17010.5],'5,2':[22528,8529.75],'4,3':[18432,13904],'7,-2':[30720,-5542.25],'2,4':[10240,18711.25]};
const wet:Record<string,readonly[number,number]>={'3,4':[16137.9836,19640],'5,2':[24533.9577,10552],'4,3':[20208.8656,16216],'7,-2':[32370.5386,-4424],'2,4':[8383.436,19544]};
const island:Record<string,readonly[number,number]>={'3,4':[16292.3622,19369.8969],'5,2':[23381.5883,11946.3422],'4,3':[20344.7059,15983.7536]};
function areaWater(cell:LandCell,index:number){return outline(new LandUse(new Map(),[new OpenCell({...cell,land:[cell.land[index]!],rivers:[]})]));}
function edges(cell:LandCell,index:number){return new OpenCell({...cell,land:[cell.land[index]!],rivers:[]}).areas[0]!.edges;}
function scan(e:Float64Array,x:number,z:number){let total=0,above=0;for(let j=0;j<e.length;j+=4)if((e[j+1]>z)!==(e[j+3]>z)){total++;if(x<e[j]+(z-e[j+1])*(e[j+2]-e[j])/(e[j+3]-e[j+1]))above++;}return {odd:total%2===1,oldWet:above%2===1};}
function mapped(){return JSON.parse(gunzipSync(readFileSync('tools/surroundings/land-cells.json.gz')).toString('utf8'))[routeId] as Record<string,LandCell>;}

it('rebuilds five precisely fingerprinted source river rows and keeps true water and source islands',()=>{
 const raw=mapped(),keys=Object.keys(record.replace),before=Object.fromEntries(keys.map(k=>[k,structuredClone(raw[k])]));
 expect(supplementWaterRelations({id:routeId},raw,[record])).toHaveLength(5);
 for(const key of keys){
  const a=before[key]!,b=raw[key]!,index=a.land.findIndex(row=>sha(row)===record.replace[key]);expect(index).toBeGreaterThanOrEqual(0);
  expect({...a,land:[]}).toEqual({...b,land:[]});expect(a.land.length).toBe(b.land.length);expect(a.land.filter((row,i)=>sha(row)!==sha(b.land[i]))).toHaveLength(1);expect(b.land[index]![0]).toBe(LAND.water);
  const old=edges(a,index),correct=areaWater(b,index),[x,z]=dry[key]!;
  expect(scan(old,x,z)).toEqual({odd:true,oldWet:true});expect(insideWater(old,x,z)).toBe(false);expect(correct.hit(x,z)).toBe(false);
  expect(correct.hit(...wet[key]!)).toBe(true);if(island[key])expect(correct.hit(...island[key]!)).toBe(false);
  for(const ring of b.land[index]![1]){let x=0,z=0;for(let i=2;i<ring.length;i+=2){x+=ring[i];z+=ring[i+1];}expect(x).toBe(0);expect(z).toBe(0);}
  const digest=LAND_CELLS[routeId]![key]![0],name=`cell-${key.replace(',','_').replaceAll('-','m')}-${digest.slice(0,12)}.json`,fitted=JSON.parse(readFileSync(`${dir}/land/${name}`,'utf8')) as LandCell;
  expect(fitted.land.some(row=>sha(row)===sha(b.land[index]))).toBe(true);
 }
 const serialized=JSON.stringify(raw);expect(supplementWaterRelations({id:routeId},raw,[record])).toEqual([]);expect(JSON.stringify(raw)).toBe(serialized);
});

it('keeps all 39 formerly ambiguous old water highway stations outside the mapped river',()=>{
 const raw=mapped(),key='3,4',before=structuredClone(raw[key]),i=before.land.findIndex(row=>sha(row)===record.replace[key]);supplementWaterRelations({id:routeId},raw,[record]);
 const manifest=JSON.parse(readFileSync(`${dir}/route-manifest.json`,'utf8')),route=JSON.parse(readFileSync(`${dir}/${manifest.route.url.split('/').at(-1)}`,'utf8')) as {origin:Geodetic;points:Array<Geodetic&{chainage:number}>};
 const frame=new LocalFrame(route.origin),old=edges(before,i),correct=areaWater(raw[key]!,i);let count=0;
 let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;for(let j=0;j<old.length;j+=2){x0=Math.min(x0,old[j]);x1=Math.max(x1,old[j]);z0=Math.min(z0,old[j+1]);z1=Math.max(z1,old[j+1]);}
 for(const p of route.points.map(p=>frame.toLocal(p))){if(p.x<x0||p.x>x1||p.z<z0||p.z>z1)continue;const s=scan(old,p.x,p.z);if(s.odd&&s.oldWet){count++;expect(correct.hit(p.x,p.z)).toBe(false);}}
 expect(count).toBe(39);
});
