/** World-space centres, matching the near-model and shadow selectors. */
export type TreeBounds={left:number;right:number;bottom:number;top:number};
export function treeBounds(trees:readonly {x:number;z:number}[]):TreeBounds{
  let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity;
  for(const {x,z} of trees){
    left=Math.min(left,x);right=Math.max(right,x);
    bottom=Math.min(bottom,z);top=Math.max(top,z);
  }
  return {left,right,bottom,top};
}
export function withinReach(b:TreeBounds,x:number,z:number,radius:number){
  return x+radius>=b.left&&x-radius<=b.right&&z+radius>=b.bottom&&z-radius<=b.top;
}
