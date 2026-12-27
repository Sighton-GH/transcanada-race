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
  for(const group of nodes.values())for(const p of group)for(const q of group)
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
