import {it,expect} from 'vitest';
import {fitProfile,profileFaults} from '../src/world/link-profile';
const rows=[0,0,1,0,0].map((y,i)=>({u:5*i,y}));
it('detects a short crest',()=>expect(profileFaults(rows).length).toBeGreaterThan(0));
it('keeps fixed clearance',()=>expect(fitProfile(rows,[],rows.map(()=>true),'c')).toBeNull());
it('rounds both directions',()=>expect(fitProfile(rows,[],rows.map(()=>false),'c')).not.toBeNull());
import {select} from '../src/trials/pack-3';
it('isolates choices',()=>{const t=select('?try=roads:d,ends:d,seams:a');expect([t.roads,t.ends,t.seams]).toEqual(['d','now','a']);});
