import {readFileSync,readdirSync} from 'node:fs';
import {expect,it} from 'vitest';
import {getVehicleDefinition} from '../src/vehicles';

it('uses Aca Police on the roster and retires the old public name',()=>{
 for(const kind of ['sedan','electric','interceptor','motorcycle'])
  expect(getVehicleDefinition('police-'+kind).name).toMatch(/^Aca Police /);
 for(const dir of ['src','docs','public','.']){
  for(const file of readdirSync(dir,{recursive:dir!=='.',encoding:'utf8'})){
   if(!/\.(ts|html|md|json|vtt|txt)$/.test(file))continue;
   const path=dir+'/'+file;
   // Lowercase hyphenated material and node IDs are part of the renderer contract.
   const content=readFileSync(path,'utf8').replaceAll('waypoint-','').replace('the waypoint is an existing source vertex','');
   expect(/\b(?:Waypoint|WAYPOINT|WPT)\b|\bwaypoint (patrol|pursuit|interceptor|electric|rider)\b/i.test(content),path).toBe(false);
  }
 }
});
