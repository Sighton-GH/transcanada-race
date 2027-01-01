import {expect,it,vi} from 'vitest';
import {linkPavementAt,linkPlans,roadLinkGroups,type Hit} from '../src/world/road-links';
import {WorldRoute} from '../src/world/route';
import {trials} from '../src/trials/pack-3';
import {raceWorld} from './support/ground-tiles';

const comparable=(hits:readonly Hit[])=>hits.map(h=>[h.plan.spec.id,h.row.s,h.y,h.o,h.lane]);
it('rejects distant roadside queries without fitting unrelated nearby road groups',async()=>{
 const {world:{route}}=(await raceWorld()).sections[0]!;
 const a=new WorldRoute(route.data,route.source,[],route.verifiedPackageSha),b=new WorldRoute(route.data,route.source);
 // Select an actual nearby terrain point outside every source envelope,
 // rather than presuming a given lateral distance clears a large interchange.
 let query:{s:number,x:number,z:number}|undefined;
 for(let s=3000;s<60000&&!query;s+=100){
  const from=s-700,to=s+800,groups=roadLinkGroups(route).filter(g=>g.fromM-400<=to&&g.toM+400>=from);
  if(!groups.length||groups.some(g=>g.bounds===undefined||g.toM>=route.length-40))continue;
  const p=route.sample(s);
  for(const o of [-250,250]){const x=p.x+Math.cos(p.heading)*o,z=p.z-Math.sin(p.heading)*o;
   if(groups.every(g=>!g.bounds||x<g.bounds[0]-5||x>g.bounds[1]+5||z<g.bounds[2]-5||z>g.bounds[3]+5)){query={s,x,z};break;}
  }
 }
 expect(query).toBeDefined(); const {s,x,z}=query!;
 const lazy=vi.spyOn(a,'sample'),eager=vi.spyOn(b,'sample');
 const start=performance.now();expect(linkPavementAt(a,x,z,s,5)).toEqual([]);const lazyMs=performance.now()-start;expect(lazy).not.toHaveBeenCalled();
 const eagerStart=performance.now();expect(linkPavementAt(b,x,z,s,5)).toEqual([]);const eagerMs=performance.now()-eagerStart;expect(eager).toHaveBeenCalled();
 console.log({s,lazyMs,eagerMs,eagerSamples:eager.mock.calls.length});
 lazy.mockRestore();eager.mockRestore();
},120000);

it('contains every actual fitted pavement edge and returns the same hits as eager planning',async()=>{
 const world=await raceWorld();let rows=0,queries=0,groups=0;
 for(const {world:{route}} of world.sections){
  const plans=linkPlans(route),specs=roadLinkGroups(route),exact=new WorldRoute(route.data,route.source,[],route.verifiedPackageSha),eager=new WorldRoute(route.data,route.source);
  for(const [i,spec] of specs.entries()){
   const plan=plans.find(p=>p.spec===spec),b=spec.bounds;
   expect(b).not.toBeUndefined();groups++;
   // Terminal runout and ferry are expressly excluded from lazy indexing.
   if(spec.toM>=route.length-40)continue;
   if(!plan?.links.length){expect(b).toBeNull();continue;}
   expect(b).not.toBeNull();if(!b)continue;
   for(const l of plan.links)for(const r of l.rows)for(const o of [r.left,r.right]){
    const x=r.x+r.nx*o,z=r.z+r.nz*o;rows++;
    if(x<b[0]||x>b[1]||z<b[2]||z>b[3])throw Error(`inadequate bounds for ${route.id}/${spec.id}/${l.spec.id} at ${r.s}`);
   }
   if(i%5!==0)continue;
   const link=plan.links[0]!,r=link.rows[link.rows.length>>1]!;
   for(const o of [0,r.left-.5,r.right+3,1000])for(const margin of [0,.3,5]){
    const x=r.x+r.nx*o,z=r.z+r.nz*o;
    expect(comparable(linkPavementAt(exact,x,z,r.s,margin))).toEqual(comparable(linkPavementAt(eager,x,z,r.s,margin)));
    queries++;
   }
  }
 }
 console.log({groups,rows,queries});expect(groups).toBeGreaterThan(900);expect(rows).toBeGreaterThan(100000);expect(queries).toBeGreaterThan(1500);
},180000);


it('retains eager pavement planning for alternate profiles and runtime terminal roads',async()=>{
 const world=await raceWorld(),route=world.sections[0]!.world.route;
 const p=route.sample(3000),alternate=new WorldRoute(route.data,route.source,[],route.verifiedPackageSha),probe=vi.spyOn(alternate,'sample'),old=trials.roads;
 try{trials.roads='now';linkPavementAt(alternate,p.x+250,p.z,3000,5);expect(probe).toHaveBeenCalled();}finally{trials.roads=old;probe.mockRestore();}
 for(const s of [10,route.length-5]){
  const exact=new WorldRoute(route.data,route.source,[],route.verifiedPackageSha),eager=new WorldRoute(route.data,route.source),q=route.sample(s);
  for(const o of [-30,-5,0,5,30]){const x=q.x+Math.cos(q.heading)*o,z=q.z-Math.sin(q.heading)*o;
   expect(comparable(linkPavementAt(exact,x,z,s,5))).toEqual(comparable(linkPavementAt(eager,x,z,s,5)));
  }
 }
},120000);
