import {it,expect} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {VegetationSelection} from '../src/render/vegetation-selection';
it.skipIf(process.env.TCR_BENCH_VEGETATION!=='1')('measures exact nearest-tree selection on actual streamed populations',async()=>{
 for(const at of [46630,195700,701780]){
  const {tiles}=await drawnTiles([[at,at+500]]);const points=tiles.flatMap(tile=>(tile.ground?.trees??[]).map(p=>({x:p.x,z:p.z})));
  if(points.length<151){console.log({at,count:points.length});continue;}
  const cx=points[Math.floor(points.length/2)]!,eyes=Array.from({length:80},(_,i)=>({x:cx.x+i*31,z:cx.z+Math.sin(i)*80}));
  for(const budget of [150,600,1600].filter(k=>k<points.length)){
   let oldSelection:readonly number[]=[];const away=new Float64Array(points.length),rank=new Float64Array(points.length),old=(focus:{x:number;z:number})=>{
    for(let i=0;i<points.length;i++)away[i]=Math.hypot(points[i]!.x-focus.x,points[i]!.z-focus.z);rank.set(away);const limit=rank.sort()[budget-1]!;
    let level=0;for(const d of away)if(d<limit)level++;const next:number[]=[];
    for(let j=0;j<away.length;j++)if(away[j]!<limit)next.push(j);else if(away[j]===limit&&level<budget){level++;next.push(j);}
    if(next.length!==oldSelection.length||!next.every((v,i)=>v===oldSelection[i]))oldSelection=Object.freeze(next);return oldSelection;
   };
   const selection=new VegetationSelection(points,1);let last:readonly number[]=[];
   for(const eye of eyes){const expected=old(eye);last=selection.update(eye,budget)??last;expect(last).toEqual(expected);}
   const runs=5,oldTimes:number[]=[],newTimes:number[]=[];
   const sample=(fn:(eye:{x:number;z:number})=>unknown)=>{const t=performance.now();for(let run=0;run<runs;run++)for(const eye of eyes)fn(eye);return performance.now()-t;};
   for(let i=0;i<3;i++){if(i%2){newTimes.push(sample(eye=>selection.update(eye,budget)));oldTimes.push(sample(old));}else{oldTimes.push(sample(old));newTimes.push(sample(eye=>selection.update(eye,budget)));}}
   const median=(a:number[])=>a.sort((a,b)=>a-b)[1]!;
   console.log(JSON.stringify({at,population:points.length,budget,refreshCount:eyes.length*runs,oldMs:median(oldTimes),newMs:median(newTimes),speedup:median(oldTimes)/median(newTimes)}));
  }
 }
},180000);
