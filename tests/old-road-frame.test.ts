import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { oldRoad } from '../src/world/canyon-migration';
import { WorldRoute, type RoutePackage } from '../src/world/route';

it('builds the legacy road in the actual target frame even if a package is shared or rebased',()=>{
 const data=JSON.parse(readFileSync('assets/geodata/hwy1-golden-banff/world/route-dd9c25c9feb9eb19.json','utf8')) as RoutePackage;
 const source=new WorldRoute(data),one=new WorldRoute(data,source),two=new WorldRoute({...data,origin:{...data.origin,lon:data.origin.lon+.02}},source);
 const initial=oldRoad(one,source);
 expect(oldRoad(one,source)).toBe(initial);
 const alternate=oldRoad(two,source);
 expect(alternate.frame.origin).toEqual(two.frame.origin);
 expect(alternate).not.toBe(initial);
 const a=initial.sample(500),b=alternate.sample(500),p=one.frame.transformTo(two.frame).point(a);
 expect(Math.hypot(p.x-b.x,p.y-b.y,p.z-b.z)).toBeLessThan(.01);
 two.rebase({...two.frame.origin,lat:two.frame.origin.lat+.01});
 const next=oldRoad(two,source);
 expect(next.frame.origin).toEqual(two.frame.origin);
 expect(next).not.toBe(alternate);
 const c=next.sample(500),q=one.frame.transformTo(two.frame).point(a);
 expect(Math.hypot(q.x-c.x,q.y-c.y,q.z-c.z)).toBeLessThan(.01);
});

it('does not change the verified package start approach while constructing a legacy road',()=>{
 const data=JSON.parse(readFileSync('assets/geodata/hope-drive/world/route-b49a78331277f987.json','utf8')) as RoutePackage;
 const source=new WorldRoute(data),target=new WorldRoute(data,source);
 const before=structuredClone(source.data.startApproach);
 oldRoad(target,source);
 expect(source.data.startApproach).toEqual(before);
});
