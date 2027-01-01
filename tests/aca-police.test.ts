import {readFileSync,readdirSync} from 'node:fs';
import {expect,it} from 'vitest';
import {getVehicleDefinition} from '../src/vehicles';

/** The retired force name is a proper name, not the ordinary route-planning
 * word "waypoint". Lowercase hyphenated mesh IDs are still private contracts. */
function retiredPoliceName(text:string):boolean{
 const content=text.replaceAll('waypoint-','');
 return /\b(?:Waypoint|WAYPOINT|WPT)\b/.test(content)||/\bwaypoint (?:police|patrol|pursuit|interceptor|electric|rider)\b/i.test(content);
}
it('distinguishes obsolete public police branding from ordinary navigation terms',()=>{
 for(const name of ['Waypoint','WAYPOINT','WPT','waypoint police','waypoint pursuit','WAYPOINT INTERCEPTOR'])expect(retiredPoliceName(name),name).toBe(true);
 for(const normal of ['the next 13 m waypoint','the waypoint is an existing source vertex','waypoint-red-lamp','waypoint-observation-aircraft'])expect(retiredPoliceName(normal),normal).toBe(false);
});
it('uses Aca Police on the roster and retires the old public name',()=>{
 for(const kind of ['sedan','electric','interceptor','motorcycle'])
  expect(getVehicleDefinition('police-'+kind).name).toMatch(/^Aca Police /);
 for(const dir of ['src','docs','public','.']){
  for(const file of readdirSync(dir,{recursive:dir!=='.',encoding:'utf8'})){
   if(!/\.(ts|html|md|json|vtt|txt)$/.test(file))continue;
   const path=dir+'/'+file;
   // Lowercase hyphenated material and node IDs are part of the renderer contract.
   const content=readFileSync(path,'utf8');
   expect(retiredPoliceName(content),path).toBe(false);
  }
 }
});
