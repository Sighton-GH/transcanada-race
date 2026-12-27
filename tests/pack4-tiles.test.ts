import {it,expect} from 'vitest';
import {cacheKey} from '../src/app/tile-workshop-cache';
import {TileTimer} from '../src/app/tile-workshop-timing';
import {owner} from '../src/app/tile-workshop-pool';
it('accumulates repeated phases',()=>{
 let t=0;const timer=new TileTimer(()=>t++);
 timer.mark('read');timer.mark('read');expect(timer.times.read).toBe(2);
});
it('separates route revisions',()=>expect(cacheKey('1',20)).not.toBe(cacheKey('1',30)));
it('distributes neighbouring tiles',()=>expect(owner('t1')).not.toBe(owner('t2')));
import {slices,attach} from '../src/app/tile-workshop-pieces';
import type {WorkshopSurface} from '../src/app/tile-workshop';
it('preserves material partition order on reassembly',()=>{
 const surface:WorkshopSurface={kind:'terrain',anchor:{x:0,y:0,z:0},solid:true,uvs:[],
 mesh:{positions:new Float32Array(),indices:new Uint32Array(),prepared:{cover:{rock:['a','b'].map(key=>({key,positions:[],normals:[],indices:[],colors:[],uvs:[]}))}}}};
 const parts=Array.from(slices(surface.mesh));
 expect(surface.mesh.prepared?.cover?.rock).toHaveLength(0);
 for(const part of parts)attach(surface,part);
 expect(surface.mesh.prepared?.cover?.rock.map(p=>p.key)).toEqual(['a','b']);
});
