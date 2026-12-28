import {pack4} from '../trials/pack-4';
type Node={x:number;z:number;height:number};
export function network(edges:[Node,Node][]){
  const nodes=new Map<string,Node[]>(),next=new Map<Node,Node[]>();
  for(const [a,b] of edges){
    const list=next.get(a)??[];list.push(b);next.set(a,list);
    for(const p of [a,b]){
      const key=Math.round(p.x/4)+','+Math.round(p.z/4);
      const group=nodes.get(key)??[];
      if(!group.includes(p))group.push(p);
      nodes.set(key,group);
    }
  }
  // A tributary may enter across a bucket edge. Use actual distance,
  // avoid coupling a parallel course three metres away on a separate bench.
  if(pack4.review==='a'){
    for(const group of nodes.values())for(const p of group){
      const x=Math.round(p.x/4),z=Math.round(p.z/4);
      for(let i=x-1;i<=x+1;i++)for(let j=z-1;j<=z+1;j++){
        const other=nodes.get(i+','+j);
        if(other)for(const q of other)if(q!==p&&Math.abs(p.height-q.height)<3&&Math.hypot(p.x-q.x,p.z-q.z)<2.1){
          const list=next.get(p)??[];
          if(!list.includes(q))list.push(q);
          next.set(p,list);
        }
      }
    }
  }else for(const group of nodes.values())for(const p of group)for(const q of group)
    if(q!==p&&Math.abs(p.height-q.height)<3)next.set(p,[...(next.get(p)??[]),q]);
  // Propagate lowest feasible upstream caps, including around cycles.
  const queue=[...next.keys()].sort((a,b)=>a.height-b.height),done=new Set<Node>();
  for(const source of queue){
    const stack=[source];
    while(stack.length){
      const p=stack.pop()!;
      if(done.has(p))continue;
      done.add(p);
      for(const q of next.get(p)??[])if(q.height>=p.height){
        q.height=p.height;stack.push(q);
      }
    }
  }
}
export function lowChannel(h:number[]){
  const result:number[]=[];
  for(let i=0;i<h.length;i++){
    const window=h.slice(Math.max(0,i-3),i+4).sort((a,b)=>a-b);
    const low=window[Math.floor(window.length*.25)];
    result.push(Math.min(result.at(-1)??Infinity,(2*h[i]+low)/3));
  }
  return result;
}

// Clip noisy high banks without selecting the single lowest DEM outlier.
export function channelDatum(level:number|undefined,samples:number[],fallback:number){
  const sorted=samples.filter(Number.isFinite).sort((a,b)=>a-b);
  const low=sorted[Math.floor(.2*sorted.length)]??fallback;
  if(level===undefined||!Number.isFinite(level)||level>low+5||level<low-18)return low;
  return level;
}
export function sheetArea(p:ArrayLike<number>,i:ArrayLike<number>){
  let total=0;
  for(let k=0;k<i.length;k+=3){
    const a=i[k]*3,b=i[k+1]*3,c=i[k+2]*3;
    total+=Math.abs((p[b]-p[a])*(p[c+2]-p[a+2])-(p[c]-p[a])*(p[b+2]-p[a+2]))*.5;
  }
  return total;
}

// Fit a non-increasing profile by pooling adjacent violations. Remove isolated
// survey spikes first so a single deep return cannot drain the entire reach.
export function poolChannel(heights:readonly number[]){
  const blocks:{sum:number;count:number}[]=[];
  for(let i=0;i<heights.length;i++){
    const window=heights.slice(Math.max(0,i-1),i+2).sort((a,b)=>a-b);
    let sum=window.length===3?window[1]:heights[i],count=1;
    while(blocks.length){
      const prev=blocks[blocks.length-1];
      if(prev.sum*count>=sum*prev.count)break;
      sum+=prev.sum;
      count+=prev.count;
      blocks.pop();
    }
    blocks.push({sum,count});
  }
  return blocks.flatMap(b=>Array<number>(b.count).fill(b.sum/b.count));
}
