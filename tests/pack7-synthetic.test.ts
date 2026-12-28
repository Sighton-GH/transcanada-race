import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {syntheticLeg} from '../scripts/synthetic-leg.mjs';
import {repairHeights} from '../scripts/leg-guard.mjs';
type Way={points:(number|null)[][];tags:Record<string,string>};
function fixture(length:number,stress:Record<string,unknown>){
 const spec=JSON.parse(readFileSync('tools/legs/birch.json','utf8'));
 const cfg=spec.generator;
 cfg.synthetic={length,stress,river:[530,590],tunnel:[850,1030],junction:1500,hill:[2090,2600,.08]};
 const files=syntheticLeg(spec);
 return {files,groups:JSON.parse(String(files.get(cfg.extract))).groups,ways:JSON.parse(String(gunzipSync(files.get(cfg.roads)!))).ways as Way[]};
}
it('creates a dense town and a border continuation',()=>{
 const {groups,ways}=fixture(3000,{town:5000,border:true});
 expect(groups.buildings).toHaveLength(5000);
 expect(ways.at(-1)!.points.length).toBe(3);
});
it('keeps both bridge levels and repairs one missing sample',()=>{
 const {ways}=fixture(3000,{bridges:true,missing:true});
 expect(ways.slice(-2).map(w=>w.tags.layer)).toEqual(['1','2']);
 expect(repairHeights(ways[1]!.points)).toBe(1);
});
it('can emit 300 km with a biased river survey',()=>{
 const {files,groups}=fixture(300000,{river:true});
 expect([...files.keys()].filter(p=>p.endsWith('.bin'))).toHaveLength(300);
 expect(groups.water.length).toBe(1);
});
