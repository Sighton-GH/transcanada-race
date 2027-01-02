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

const routeId='hwy1-kamloops-salmon-arm-dev-v1',dir='assets/geodata/hwy1-kamloops-salmon-arm/world',sha=(s:unknown)=>createHash('sha256').update(JSON.stringify(s)).digest('hex');
const records=JSON.parse(readFileSync('tools/surroundings/water-relation-supplements.json','utf8'));
const record=records.find((r:{relationId:number;routeId:string})=>r.relationId===2903415&&r.routeId===routeId);
const wet:Record<string,readonly[number,number]>={'2,1':[10331.5821,7639.4274],'5,-2':[24252.286,-6530.4676],'5,-3':[24593.563,-8207.8095],'3,2':[15959.1689,8370.0536],'1,1':[8155.0952,7173.3511],'4,2':[19559.175,12273.1128],'2,2':[10564.5886,8349.455],'3,1':[14336,7608.7546],'5,2':[22528,12266]};
const dryIslands:Record<string,readonly[number,number]>={'2,1':[8405.4427,7734.8514],'4,2':[18760.2651,9627.9794]};
function areaWater(cell:LandCell,index:number){return outline(new LandUse(new Map(),[new OpenCell({...cell,land:[cell.land[index]!],rivers:[]})]));}
function edges(cell:LandCell,index:number){return new OpenCell({...cell,land:[cell.land[index]!],rivers:[]}).areas[0]!.edges;}
function scan(e:Float64Array,x:number,z:number){let total=0,above=0;for(let j=0;j<e.length;j+=4)if((e[j+1]>z)!==(e[j+3]>z)){total++;if(x<e[j]+(z-e[j+1])*(e[j+2]-e[j])/(e[j+3]-e[j+1]))above++;}return {odd:total%2===1,oldWet:above%2===1};}

it('restores nine exact source-fingerprinted Shuswap Lake area rows without changing streets, rails, other land, or dry islands',()=>{
 const raw=JSON.parse(gunzipSync(readFileSync('tools/surroundings/land-cells.json.gz')).toString('utf8'))[routeId] as Record<string,LandCell>;
 const keys=Object.keys(record.replace),before=Object.fromEntries(keys.map(k=>[k,structuredClone(raw[k])]));
 expect(supplementWaterRelations({id:routeId},raw,[record])).toHaveLength(9);
 for(const key of keys){
  const a=before[key]!,b=raw[key]!,index=a.land.findIndex(row=>sha(row)===record.replace[key]);expect(index).toBeGreaterThanOrEqual(0);
  expect({...a,land:[]}).toEqual({...b,land:[]});expect(a.land.length).toBe(b.land.length);expect(a.land.filter((row,i)=>sha(row)!==sha(b.land[i]))).toHaveLength(1);
  expect(b.land[index]![0]).toBe(LAND.water);
  const old=edges(a,index),correct=areaWater(b,index),[x,z]=wet[key]!;
  // Complete-source water sample on a previously odd scanline, away from its shore.
  expect(scan(old,x,z).odd).toBe(true);expect(insideWater(old,x,z)).toBe(false);expect(correct.hit(x,z)).toBe(true);
  for(const ring of b.land[index]![1]){let x=0,z=0;for(let i=2;i<ring.length;i+=2){x+=ring[i];z+=ring[i+1];}expect(x).toBe(0);expect(z).toBe(0);}
  if(dryIslands[key])expect(correct.hit(...dryIslands[key]!)).toBe(false);
  // The shipped fitted water row must be exactly the source-rebuilt row, not
  // a hand-edited generated asset. The land fit does not move water outlines.
  const digest=LAND_CELLS[routeId]![key]![0],name=`cell-${key.replace(',','_').replaceAll('-','m')}-${digest.slice(0,12)}.json`,fitted=JSON.parse(readFileSync(`${dir}/land/${name}`,'utf8')) as LandCell;
  expect(fitted.land.some(row=>sha(row)===sha(b.land[index]))).toBe(true);
 }
 const serialized=JSON.stringify(raw);expect(supplementWaterRelations({id:routeId},raw,[record])).toEqual([]);expect(JSON.stringify(raw)).toBe(serialized);
});

it('keeps all 388 previously ambiguous wet main-road stations outside the restored source lake',()=>{
 const raw=JSON.parse(gunzipSync(readFileSync('tools/surroundings/land-cells.json.gz')).toString('utf8'))[routeId] as Record<string,LandCell>;
 const keys=['2,1','5,-2','5,-3'],before=Object.fromEntries(keys.map(k=>[k,structuredClone(raw[k])]));supplementWaterRelations({id:routeId},raw,[record]);
 const manifest=JSON.parse(readFileSync(`${dir}/route-manifest.json`,'utf8')),route=JSON.parse(readFileSync(`${dir}/${manifest.route.url.split('/').at(-1)}`,'utf8')) as {origin:Geodetic;points:Array<Geodetic&{chainage:number}>};
 const frame=new LocalFrame(route.origin),points=route.points.map(p=>frame.toLocal(p)),expected=[202,168,18];
 for(const [k,key] of keys.entries()){
  const a=before[key]!,i=a.land.findIndex(row=>sha(row)===record.replace[key]),e=edges(a,i),correct=areaWater(raw[key]!,i);let count=0;
  let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;for(let j=0;j<e.length;j+=2){x0=Math.min(x0,e[j]);x1=Math.max(x1,e[j]);z0=Math.min(z0,e[j+1]);z1=Math.max(z1,e[j+1]);}
  for(const p of points){if(p.x<x0||p.x>x1||p.z<z0||p.z>z1)continue;const s=scan(e,p.x,p.z);if(s.odd&&s.oldWet){count++;expect(correct.hit(p.x,p.z)).toBe(false);}}
  expect(count).toBe(expected[k]);
 }
});
