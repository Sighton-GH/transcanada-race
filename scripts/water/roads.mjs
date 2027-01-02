// Sample the same carriageway edges as the streamed road. Coordinates in
// each leg frame, packed as little-endian x,z pairs for the offline KD tree.
import {m,fetcher} from '../map-source.mjs';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
const includeHeights=process.argv.includes('--heights');
const only=process.argv.find(a=>a.startsWith('--route-id='))?.slice('--route-id='.length);
const race=await m.loadRaceWorld(fetcher);
for(const sec of race.sections){
  const route=sec.world.route,points=[],heights=[];
  if(only && route.id!==only)continue;
  function point(x,z,y){
    points.push(x,z);
    // Water profiles store ellipsoid heights; a leg's tangent-plane y is not
    // an elevation, especially well away from its origin.
    if(includeHeights)heights.push(route.frame.toGlobal({x,y,z}).height);
  }
  for(let s=0;s<route.length;s+=4){
    const f=m.frameAt(route,s);
    function strip(l,r){
      const count=Math.max(1,Math.ceil(Math.abs(r.paved-l.paved)/4));
      for(let j=0;j<=count;j++){
        const d=l.paved+(r.paved-l.paved)*j/count;
        point(f.x+d*f.nx,f.z+d*f.nz,l.height+(r.height-l.height)*j/count);
      }
    }
    const left=m.highwaySide(route,s,-1),right=m.highwaySide(route,s,1);
    if(route.hasOppositeCarriageway(s)){
      strip(left,m.innerEdge(route,s,-1));
      strip(m.innerEdge(route,s,1),right);
    }else strip(left,right);
  }
  for(const group of m.linkPlans(route))for(const link of group.links)
    for(const r of link.rows)if(!r.bridge&&!r.hideAll)
      for(const d of [r.left,(r.left+r.right)/2,r.right])point(r.x+r.nx*d,r.z+r.nz*d,r.y+r.tilt*d);
  if(!points.length||!points.every(Number.isFinite))throw Error('Invalid pavement '+route.id);
  const data=new DataView(new ArrayBuffer(points.length*8));
  points.forEach((x,i)=>data.setFloat64(8*i,x,true));
  writeFileSync(join(process.argv[2],route.id+'.bin'),data);
  if(includeHeights){
    if(heights.length*2!==points.length||!heights.every(Number.isFinite))throw Error('Invalid pavement elevations '+route.id);
    const elevations=new DataView(new ArrayBuffer(heights.length*8));
    heights.forEach((value,i)=>elevations.setFloat64(i*8,value,true));
    writeFileSync(join(process.argv[2],route.id+'.heights.bin'),elevations);
  }
}
