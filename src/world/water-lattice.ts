type Point={x:number;z:number};
const spacing=2;
/** Each section has one fixed diagonal per square. Independent tile builds
 * interpolate the same plane even if only one tile subdivides a shared edge. */
export function waterLattice(read:(x:number,z:number)=>number|undefined){
  const rows=new Map<number,Map<number,number|undefined>>();
  function node(i:number,j:number){
    let row=rows.get(j);
    if(!row)rows.set(j,row=new Map());
    if(!row.has(i))row.set(i,read(i*spacing,j*spacing));
    return row.get(i);
  }
  return (x:number,z:number)=>{
    const i=Math.floor(x/spacing),j=Math.floor(z/spacing),u=x/spacing-i,v=z/spacing-j;
    const a=node(i+1,j),b=node(i,j+1),low=u+v<=1,c=low?node(i,j):node(i+1,j+1);
    if(a===undefined||b===undefined||c===undefined)return;
    return c+(a-c)*(low?u:1-v)+(b-c)*(low?v:1-u);
  };
}
const axes=[(p:Point)=>p.x,(p:Point)=>p.z,(p:Point)=>p.x+p.z];
export function cutLattice(poly:Point[],emit:(points:Point[])=>void,axis=0):void{
  if(axis===3){emit(poly);return;}
  const at=axes[axis];
  let min=Infinity,max=-Infinity;
  for(const p of poly){const t=at(p);min=Math.min(min,t);max=Math.max(max,t);}
  for(let cut=spacing*(1+Math.floor((min+1e-8)/spacing));cut<max-1e-8;cut+=spacing){
    const left:Point[]=[],right:Point[]=[];
    let a=poly[poly.length-1],d=at(a)-cut;
    for(const b of poly){
      const e=at(b)-cut;
      if(d*e<0){
        const f=d/(d-e),hit={x:a.x+f*(b.x-a.x),z:a.z+f*(b.z-a.z)};
        left.push(hit);right.push(hit);
      }
      if(e<=0)left.push(b);
      if(e>=0)right.push(b);
      a=b;d=e;
    }
    if(left.length>=3)cutLattice(left,emit,axis+1);
    poly=right;
  }
  if(poly.length>=3)cutLattice(poly,emit,axis+1);
}
