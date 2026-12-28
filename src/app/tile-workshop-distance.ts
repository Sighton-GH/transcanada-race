import type {LandCardPart} from '../world/land-scatter';

type Transform=(positions:Float32Array)=>void;
export class DistantPass {
 private transforms:Transform[]=[];
 constructor(private scatter:()=>LandCardPart[],private bands?:()=>Iterable<LandCardPart[]>){}
 async *stream(signal:AbortSignal){
   signal.throwIfAborted();
   if(!this.bands){yield* this.parts(signal);return;}
   let start=performance.now();
   for(const batch of this.bands()){
     for(const part of batch){
       signal.throwIfAborted();
       for(const move of this.transforms)move(part.positions);
       yield part;
     }
     if(performance.now()-start>=2){
       await new Promise<void>(resolve=>setTimeout(resolve,0));
       signal.throwIfAborted();
       start=performance.now();
     }
   }
 }
 transform(apply:Transform){this.transforms.push(apply);}
 *parts(signal:AbortSignal){
   signal.throwIfAborted();
   for(const part of this.scatter()){
     signal.throwIfAborted();
     for(const move of this.transforms)move(part.positions);
     yield part;
   }
 }
}
export const distantPasses=new WeakMap<object,DistantPass>();
/** Bound individual GPU uploads. Card vertices are four consecutive corners. */
export function* uploads(part:LandCardPart,limit=512){
 const count=part.positions.length/12;
 if(count<=limit){yield part;return;}
 for(let start=0;start<count;start+=limit){
   const end=Math.min(count,start+limit),indices=new Uint16Array((end-start)*6);
   for(let i=0;i<indices.length;i++)indices[i]=part.indices[start*6+i]-4*start;
   yield {key:part.key+'/'+start,positions:part.positions.slice(start*12,end*12),
     shape:part.shape.slice(start*16,end*16),kind:part.kind.slice(start*16,end*16),indices};
 }
}
