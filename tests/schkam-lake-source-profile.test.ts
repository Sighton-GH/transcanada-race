import {expect,it} from 'vitest';
import {courseAt} from '../src/world/water-course';
const route='hwy1-hope-cache-creek-dev-v1';
const sourceWet=[[7980,-80050],[8050,-80050],[8120,-80050],[8020,-80020],[8090,-80020],[8160,-80020],[8280,-79970],[8370,-79970]] as const;
it('uses one source-supported still body across the restored western lake and existing east',()=>{
 const course=courseAt(route);
 for(const [x,z] of sourceWet){
  const body=course(x,z,undefined,true);
  expect(body).toBeDefined();expect(body!.kind).toBe(0);expect(body!.height).toBeCloseTo(141.40,5);expect(body!.grade).toBe(0);expect(Math.hypot(body!.vx,body!.vz)).toBe(0);
 }
});
