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
import {supplementWaterRelations,stitchWaterRings} from '../scripts/surroundings/water-relation-supplements.mjs';
// @ts-expect-error build-time executable has no TS declaration
import {SECTIONS,SectionRoad,thin} from '../scripts/surroundings/land-common.mjs';
const routeId='hwy1-cache-creek-kamloops-dev-v1',key='-4,-1',dir='assets/geodata/hwy1-cache-creek-kamloops/world',sha=(s:unknown)=>createHash('sha256').update(JSON.stringify(s)).digest('hex');
const records=JSON.parse(readFileSync('tools/surroundings/water-relation-supplements.json','utf8'));
const record=records.find((r:{relationId:number;routeId:string})=>r.relationId===1343703&&r.routeId===routeId);
const wet=[[-14345.274405,-558.170965],[-14520.274405,-598.170965],[-14420.274405,-578.170965],[-14670.274405,-618.170965],[-14595.274405,-618.170965],[-14270.274405,-558.170965],[-14745.274405,-638.170965],[-15020.274405,-598.170965]] as const;
const islands=[[-12869.311959,-1199.465384],[-14401.813545,-773.254231],[-14763.549967,-904.04323],[-14873.054473,-840.766702]] as const;
// Outside this relation's outline, but genuine wet points of the neighboring
// complete river relation 12576249. Do not call these dry banks globally.
const adjacentWet=[[-15075.274405,-738.170965],[-15075.274405,-658.170965]] as const;
function areaWater(cell:LandCell,index:number){return outline(new LandUse(new Map(),[new OpenCell({...cell,land:[cell.land[index]!],rivers:[]})]));}
function edges(cell:LandCell,index:number){return new OpenCell({...cell,land:[cell.land[index]!],rivers:[]}).areas[0]!.edges;}
function odd(e:Float64Array,z:number){let total=0;for(let j=0;j<e.length;j+=4)if((e[j+1]>z)!==(e[j+3]>z))total++;return total%2===1;}
it('restores only the exact fingerprinted Mapped river relation1343703 source row',()=>{
 const mapped=JSON.parse(gunzipSync(readFileSync('tools/surroundings/land-cells.json.gz')).toString('utf8')) as Record<string,Record<string,LandCell>>;
 const raw=mapped[routeId]!,a=structuredClone(raw[key]!),other=sha(raw['-3,-1']);
 expect(supplementWaterRelations({id:routeId},raw,[record])).toHaveLength(1);expect(sha(raw['-3,-1'])).toBe(other);
 const b=raw[key]!,index=a.land.findIndex(row=>sha(row)===record.replace[key]);expect(index).toBe(24);
 expect({...a,land:[]}).toEqual({...b,land:[]});expect(a.land.length).toBe(b.land.length);expect(a.land.filter((row,i)=>sha(row)!==sha(b.land[i]))).toHaveLength(1);expect(b.land[index]![0]).toBe(LAND.water);expect(b.land[index]![1]).toHaveLength(5);
 const old=edges(a,index),correct=areaWater(b,index);
 for(const [x,z] of wet){expect(odd(old,z)).toBe(true);expect(insideWater(old,x,z)).toBe(false);expect(correct.hit(x,z)).toBe(true);}
 for(const [x,z] of [...islands,...adjacentWet])expect(correct.hit(x,z)).toBe(false);
 for(const ring of b.land[index]![1]){let x=0,z=0;for(let i=2;i<ring.length;i+=2){x+=ring[i];z+=ring[i+1];}expect(x).toBe(0);expect(z).toBe(0);}
 const digest=LAND_CELLS[routeId]![key]![0],name=`cell-${key.replace(',','_').replaceAll('-','m')}-${digest.slice(0,12)}.json`,fitted=JSON.parse(readFileSync(`${dir}/land/${name}`,'utf8')) as LandCell;
 expect(fitted.land.some(row=>sha(row)===sha(b.land[index]))).toBe(true);
 // Source row27 is independent adjacent water, not a false flood.
 expect(sha(a.land[25])).toBe(sha(b.land[25]));expect(sha(fitted.land[27])).toBe(sha(b.land[25]));
 const adjacent=areaWater(fitted,27);
 for(const [x,z] of adjacentWet)expect(adjacent.hit(x,z)).toBe(true);
 const pin=readFileSync('assets/geodata/osm-roadside/hwy1-cache-creek-kamloops/raw/chunk-003.json.gz');
 expect(createHash('sha256').update(pin).digest('hex')).toBe('fcae47ca5c5a62cf7f26c668271bf86036ab88e0bf9b287366f93ed8529010ef');
 type Member={role:string;type:string;geometry:{lat:number;lon:number}[]};
 const relation=JSON.parse(gunzipSync(pin).toString('utf8')).elements.find((e:{id:number;type:string})=>e.id===12576249&&e.type==='relation') as {members:Member[]};
 expect(relation.members).toHaveLength(2);
 const outer=stitchWaterRings(relation.members.filter(m=>m.role==='outer')) as [number,number][][],inner=stitchWaterRings(relation.members.filter(m=>m.role==='inner')) as [number,number][][];
 expect(outer).toHaveLength(1);expect(inner).toHaveLength(1);
 const projector=new SectionRoad(SECTIONS.find((s:{id:string})=>s.id==='cache-creek-kamloops'));
 const rawEdges:number[]=[];for(const ring of [...outer,...inner]){const plan=thin(ring.map(([lat,lon])=>projector.place(lat,lon)),.8) as [number,number][];for(let i=1;i<plan.length;i++)rawEdges.push(...plan[i-1]!,...plan[i]!);}
 for(const [x,z] of adjacentWet)expect(insideWater(Float64Array.from(rawEdges),x,z)).toBe(true);
 const serialized=JSON.stringify(raw);expect(supplementWaterRelations({id:routeId},raw,[record])).toEqual([]);expect(JSON.stringify(raw)).toBe(serialized);
});
