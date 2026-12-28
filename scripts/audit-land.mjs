import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';

/** `closed`: each line is a whole ring. The land cells hold the banks as they were mapped, often in parts that only make a ring together. */
export function* waterSamples(rings,step=32,closed=true){
  // Even-odd scanlines respect holes and split channels.
  const zs=rings.flatMap(r=>r.map(p=>p.z));
  if(!zs.length)return;
  const lo=zs.reduce((a,b)=>Math.min(a,b)),hi=zs.reduce((a,b)=>Math.max(a,b));
  for(let z=lo+Math.min(step,hi-lo)/2;z<hi;z+=step){
    const xs=[];
    for(const ring of rings)for(let i=0;i<ring.length-(closed?0:1);i++){
      const a=ring[i],b=ring[(i+1)%ring.length];
      if((a.z>z)!==(b.z>z))xs.push(a.x+(b.x-a.x)*(z-a.z)/(b.z-a.z));
    }
    if(xs.length%2)continue; // a part of the outline is missing
    xs.sort((a,b)=>a-b);
    for(let i=1;i<xs.length;i+=2){
      const n=Math.ceil((xs[i]-xs[i-1])/step);
      for(let k=0;k<n;k++)yield {x:xs[i-1]+(xs[i]-xs[i-1])*(k+.5)/n,z};
    }
  }
}
export function inspectLand(route,folder,course,report){
  const directory=join(folder,'land'),ends=new Map();
  const locate=(p,fault,size,cause,id)=>{
    const at=route.project(p.x,p.z);
    if(at.distance<=1200)report(at.chainage,at.lateral,fault,size,cause,id);
  };
  for(const file of readdirSync(directory).filter(f=>f.endsWith('.json'))){
    const cell=JSON.parse(readFileSync(join(directory,file),'utf8'));
    function points(flat){
      let x=cell.i*4096,z=cell.j*4096;
      const out=[];
      for(let k=0;k<flat.length;k+=2)out.push({x:x+=flat[k]*.5,z:z+=flat[k+1]*.5});
      return out;
    }
    for(const [kind,rings] of cell.land)if(kind===1){
      let first,count=0;
      for(const p of waterSamples(rings.map(points),32,false)){
        const h=course(p.x,p.z);
        if(!Number.isFinite(h?.height)){first??=p;count++;}
      }
      if(first)locate(first,'water samples without level',count,'missing course or sparse bank data',file);
    }
    for(const [kv,flat] of cell.power??[]){
      const line=points(flat);
      if(!line.length)continue;
      if(line.length<2)locate(line[0],'isolated pole',1,'no span',file);
      for(const p of [line[0],line.at(-1)]){
        const edge=Math.min(...[p.x,p.z].map(v=>Math.abs(v-4096*Math.round(v/4096))));
        if(edge>.5)continue;
        const key=[kv,p.x,p.z].join('/');
        const entry=ends.get(key)??{p,files:new Set()};
        entry.files.add(file);ends.set(key,entry);
      }
    }
  }
  for(const [key,{p,files}] of ends)if(files.size===1)
    locate(p,'unpaired wire at cell boundary',1,'check adjacent cell or terminal pole',key);
}
