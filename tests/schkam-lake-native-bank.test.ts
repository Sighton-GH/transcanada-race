import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {LocalFrame,type Geodetic} from '../src/world/geodesy';
import {schkamLakeBank} from '../src/world/schkam-lake-bank';

const origin=(JSON.parse(readFileSync('assets/geodata/hwy1-hope-cache-creek/world/route-7a93ebd7e113db98.json','utf8')) as {origin:Geodetic}).origin;
const frame=new LocalFrame(origin);
function heightAt(x:number,z:number,height:number){
 let y=height-frame.toGlobal({x,y:0,z}).height;
 y+=height-frame.toGlobal({x,y,z}).height;
 return y;
}
it('caps only excavation where native Schkam dry hillside supports elevated ground',()=>{
 const cap=schkamLakeBank(origin),x=8210,z=-79730,y=heightAt(x,z,181.6057122685);
 // Actual stage-only candidate carved almost 29m off this native dry
 // hillside; native 30m interpolated ellipsoid height measured187.55m.
 expect(cap(x,z,y,28.94495979)).toBeCloseTo(0,5);
 expect(cap(x,z,y,0)).toBe(0);
 expect(cap(x,z,y,-1)).toBe(-1); // never changes an existing raise either
 const above=heightAt(x,z,210),allowed=cap(x,z,above,35);
 expect(allowed).toBeGreaterThan(20);expect(allowed).toBeLessThan(35);
 expect(cap(x+3000,z,above,35)).toBe(35);
 expect(schkamLakeBank(origin)).toBe(cap);
});
