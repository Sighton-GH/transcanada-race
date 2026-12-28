import type {SurfaceMesh} from '../render/world';
import type {LandCardPart} from '../world/land-scatter';

/** Only decorative batches can outlive the installation promise. Collision
 * data, the complete terrain and all neighbouring seams arrive first. */
export class LateCards{
 private batch:LandCardPart[]=[];
 private consumers=new Set<(part:LandCardPart)=>void>();
 push(part:LandCardPart){
   this.batch.push(part);
   for(const accept of this.consumers)accept(part);
 }
 listen(accept:(part:LandCardPart)=>void){
   for(const part of this.batch)accept(part);
   this.consumers.add(accept);
   return ()=>{this.consumers.delete(accept);};
 }
}
export const delayedCards=new WeakMap<SurfaceMesh,LateCards>();
type Job={run:()=>void;cancelled:boolean};
const queue:Job[]=[];
let scheduled=false;
function drain(){
  const start=performance.now();
  try{
    while(queue.length){
      const job=queue.shift()!;
      if(!job.cancelled)job.run();
      if(performance.now()-start>=1.5)break;
    }
  }finally{
    scheduled=queue.length>0;
    if(scheduled)requestAnimationFrame(drain);
  }
}
export function scheduleCards(feed:LateCards,install:(part:LandCardPart)=>()=>void){
  const jobs:Job[]=[],release:(()=>void)[]=[];
  const unlisten=feed.listen(part=>{
    const job={cancelled:false,run:()=>release.push(install(part))};
    jobs.push(job);queue.push(job);
    if(!scheduled){scheduled=true;requestAnimationFrame(drain);}
  });
  return ()=>{
    unlisten();
    for(const job of jobs)job.cancelled=true;
    for(const dispose of release)dispose();
  };
}
