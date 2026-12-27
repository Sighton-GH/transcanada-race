// Sample the same carriageway edges as the streamed road. Coordinates in
// each leg frame, packed as little-endian x,z pairs for the offline KD tree.
import {m,fetcher} from '../map-source.mjs';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
const race=await m.loadRaceWorld(fetcher);
for(const sec of race.sections){
  const route=sec.world.route,points=[];
  for(let s=0;s<route.length;s+=4){
    const f=m.frameAt(route,s);
    function strip(l,r){
      const count=Math.max(1,Math.ceil(Math.abs(r-l)/4));
      for(let j=0;j<=count;j++){
        const d=l+(r-l)*j/count;
        points.push(f.x+d*f.nx,f.z+d*f.nz);
      }
    }
    const left=m.highwaySide(route,s,-1).paved,right=m.highwaySide(route,s,1).paved;
    if(route.hasOppositeCarriageway(s)){
      strip(left,m.innerEdge(route,s,-1).paved);
      strip(m.innerEdge(route,s,1).paved,right);
    }else strip(left,right);
  }
  for(const group of m.linkPlans(route))for(const link of group.links)
    for(const r of link.rows)if(!r.bridge&&!r.hideAll)
      for(const d of [r.left,(r.left+r.right)/2,r.right])points.push(r.x+r.nx*d,r.z+r.nz*d);
  if(!points.length||!points.every(Number.isFinite))throw Error('Invalid pavement '+route.id);
  const data=new DataView(new ArrayBuffer(points.length*8));
  points.forEach((x,i)=>data.setFloat64(8*i,x,true));
  writeFileSync(join(process.argv[2],route.id+'.bin'),data);
}
