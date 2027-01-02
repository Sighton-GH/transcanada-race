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
const routeId='hwy1-hope-cache-creek-dev-v1',key='1,-20',dir='assets/geodata/hwy1-hope-cache-creek/world',sha=(s:unknown)=>createHash('sha256').update(JSON.stringify(s)).digest('hex');
const records=JSON.parse(readFileSync('tools/surroundings/water-relation-supplements.json','utf8'));
const record=records.find((r:{relationId:number;routeId:string})=>r.relationId===6796077&&r.routeId===routeId);
const wet=[[7980,-80050],[8050,-80050],[8120,-80050],[8020,-80020],[8090,-80020],[8160,-80020]] as const;
const dry=[[7920,-80150],[7850,-80080],[8110,-80200],[8210,-79730]] as const;
function areaWater(cell:LandCell,index:number){return outline(new LandUse(new Map(),[new OpenCell({...cell,land:[cell.land[index]!],rivers:[]})]));}
function edges(cell:LandCell,index:number){return new OpenCell({...cell,land:[cell.land[index]!],rivers:[]}).areas[0]!.edges;}
function odd(e:Float64Array,z:number){let total=0;for(let j=0;j<e.length;j+=4)if((e[j+1]>z)!==(e[j+3]>z))total++;return total%2===1;}
it('restores only the fingerprinted incomplete Schkam Lake source row, preserving Fraser River and adjacent cell',()=>{
 const mapped=JSON.parse(gunzipSync(readFileSync('tools/surroundings/land-cells.json.gz')).toString('utf8')) as Record<string,Record<string,LandCell>>;
 const raw=mapped[routeId]!,a=structuredClone(raw[key]!),other=sha(raw['2,-20']);
 expect(supplementWaterRelations({id:routeId},raw,[record])).toHaveLength(1);expect(sha(raw['2,-20'])).toBe(other);
 const b=raw[key]!,index=a.land.findIndex(row=>sha(row)===record.replace[key]);expect(index).toBe(12);expect(b.land[11]).toEqual(a.land[11]);
 expect({...a,land:[]}).toEqual({...b,land:[]});expect(a.land.length).toBe(b.land.length);expect(a.land.filter((row,i)=>sha(row)!==sha(b.land[i]))).toHaveLength(1);expect(b.land[index]![0]).toBe(LAND.water);expect(b.land[index]![1]).toHaveLength(1);
 const old=edges(a,index),correct=areaWater(b,index);
 for(const [x,z] of wet){expect(odd(old,z)).toBe(true);expect(insideWater(old,x,z)).toBe(false);expect(correct.hit(x,z)).toBe(true);}
 for(const [x,z] of dry)expect(correct.hit(x,z)).toBe(false);
 for(const ring of b.land[index]![1]){let x=0,z=0;for(let i=2;i<ring.length;i+=2){x+=ring[i];z+=ring[i+1];}expect(x).toBe(0);expect(z).toBe(0);}
 const digest=LAND_CELLS[routeId]![key]![0],fitted=JSON.parse(readFileSync(`${dir}/land/cell-1_m20-${digest.slice(0,12)}.json`,'utf8')) as LandCell;
 expect(fitted.land.some(row=>sha(row)===sha(b.land[index]))).toBe(true);
 const serialized=JSON.stringify(raw);expect(supplementWaterRelations({id:routeId},raw,[record])).toEqual([]);expect(JSON.stringify(raw)).toBe(serialized);
});
