export interface Profile {
  u:number[]; y:number[]; target:number[]; fixed:boolean[];
  ramp:boolean; low:number[]; high:number[];
}
export function solveNetwork(network:Profile[],mode:string){
  const work=network.map(p=>{
    const {u,y,fixed}=p,n=y.length;
    const bad:number[]=[];
    const curvature=p.ramp?.005:.0075;
    for(let i=1;i<n;i++){
      const d=Math.max(.01,u[i]-u[i-1]),g=(y[i]-y[i-1])/d;
      if(Math.abs(g)>.12||i>1&&Math.abs(g-(y[i-1]-y[i-2])/Math.max(.01,u[i-1]-u[i-2]))>curvature*(u[i]-u[i-2])/2)bad.push(u[i]);
    }
    const free=fixed.map((pin,i)=>!pin&&(mode!=='c'||bad.some(s=>Math.abs(s-u[i])<125)));
    return {p,free,curvature,delta:new Float64Array(n),base:y.slice()};
  });
  // All highway and shared intersection samples are Dirichlet conditions.
  // With these eliminated, each link is one independent diagonal block.
  for(let pass=0;pass<160;pass++)for(const {p,curvature,free,delta,base} of work){
    const {u,y,target,low,high}=p,n=y.length;
    const move=(i:number,d:number)=>{
      if(free[i])y[i]=Math.max(low[i],Math.min(high[i],y[i]+d));
    };
    if(pass<96){
      delta.fill(0);
      for(let i=1;i<n-1;i++){
        const l=Math.max(.01,u[i]-u[i-1]),r=Math.max(.01,u[i+1]-u[i]);
        // Integrated squared second derivative on unequal knot spans.
        const w=mode==='b'?Math.min(2,1000/(l+r)**3):1;
        const a=r/(l+r),b=1-a,e=(y[i]-y[i-1]*a-y[i+1]*b)*w;
        delta[i]-=e;delta[i-1]+=a*e;delta[i+1]+=b*e;
      }
      for(let i=0;i<n;i++)move(i,.12*delta[i]+.003*((mode==='c'?base:target)[i]-y[i]));
    }
    for(let k=1;k<n;k++){
      const i=pass%2?n-k:k,l=Math.max(.01,u[i]-u[i-1]),g=(y[i]-y[i-1])/l;
      const excess=(g-Math.max(-.12,Math.min(.12,g)))*l/(Number(free[i])+Number(free[i-1])||1);
      move(i,-excess);move(i-1,excess);
      if(i===n-1)continue;
      const r=Math.max(.01,u[i+1]-u[i]),a=1/l,b=1/r,c=-a-b;
      const error=y[i-1]*a+y[i]*c+y[i+1]*b,limit=curvature*(l+r)/2;
      const norm=(free[i-1]?a*a:0)+(free[i]?c*c:0)+(free[i+1]?b*b:0);
      if(norm>0&&Math.abs(error)>limit){
        const f=(Math.sign(error)*limit-error)/norm;
        move(i-1,f*a);move(i,f*c);move(i+1,f*b);
      }
    }
  }
}
