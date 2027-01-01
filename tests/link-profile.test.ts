import {it,expect} from 'vitest';
import {launch,fitProfile,profileFaults} from '../src/world/link-profile';
const rows=[0,0,1,0,0].map((y,i)=>({u:5*i,y}));
it('detects a short crest',()=>expect(profileFaults(rows).length).toBeGreaterThan(0));
it('keeps fixed clearance',()=>expect(fitProfile(rows,[],rows.map(()=>true),'c')).toBeNull());
it('rounds both directions',()=>expect(fitProfile(rows,[],rows.map(()=>false),'c')).not.toBeNull());
import {select} from '../src/trials/pack-3';
it('isolates choices',()=>{const t=select('?try=roads:d,ends:d,seams:a');expect([t.roads,t.ends,t.seams]).toEqual(['d','d','a']);});
it('finds a release in either direction',()=>{
 for(const reverse of [false,true])expect(launch(rows,100,reverse).worst).toBeGreaterThan(.3);
});
it('stays down on level ground',()=>expect(launch(rows.map(r=>({...r,y:1})),100).worst).toBe(0));
import {pathPosts} from '../src/world/road-link-meshes';
it('leaves pedestrian openings narrower than a vehicle',()=>{
 for(const w of [2,3.2,5]){
   const posts=[0,...pathPosts(w),w];
   expect(posts.slice(1).every((p,i)=>p-posts[i]<=1.35)).toBe(true);
 }
});
it('selects original geometry in every switch',()=>{
 expect(Object.values(select('?try=towns:now,lots:now,roads:now,ends:now,rivers:now,seams:now,slopes:now'))).toEqual(Array(7).fill('now'));
});
it('allows fill above a clearance floor and rejects contradictory bounds',()=>{
 const bounds=rows.map(()=>({low:.4,high:1}));
 const solve=()=>fitProfile(rows,rows.map(()=>0),rows.map(()=>false),'e',bounds);
 expect(solve()).toEqual(rows.map(()=>.4));
 bounds[1].high=.3;
 expect(solve()).toBeNull();
});
import {gradeEnvelope} from '../src/world/link-profile';
it('carries both anchors across irregular sampling',()=>{
 const line=[0,2,9].map(u=>({u,y:0}));
 const limits=line.map(()=>({low:-Infinity,high:Infinity}));
 const solve=()=>gradeEnvelope(line,[true,false,true],limits);
 expect(solve()![1].high).toBeCloseTo(.238);
 line[2].y=1.2;
 expect(solve()).toBeNull();
});

it('does not invent takeoff on a straight uphill or downhill entry, or beyond the last row',()=>{
 for(const gradient of [-.15,-.10,-.05,0,.05,.10,.15])for(const reverse of [false,true])for(const speed of [30,70,100,120]){
  const line=[0,2.8,5.4,12,29.75,30.17].map(u=>({u,y:20+gradient*u}));
  expect(launch(line,speed,reverse).worst).toBeLessThan(1e-8);
 }
});
it('keeps detecting a real crest after a constant uphill approach',()=>{
 const crest=[{u:0,y:0},{u:5,y:.6},{u:10,y:1.2},{u:15,y:.6},{u:20,y:0}];
 for(const reverse of [false,true])expect(launch(crest,100,reverse).worst).toBeGreaterThan(.2);
});
