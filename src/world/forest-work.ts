import {pivotRadius} from './pivot-fit';
import type {ThingsInput,ThingBuilder} from './land-things';
import {LAND,STREETS} from './land-classes';
import {walk} from './line-plan';
import {cropSpans,forestGap} from './field-layout';
import {wash} from './habitat';
import {landHash} from './land-map';
import {landElevationM} from './land-elevation';

export function forestWork(input:ThingsInput,out:ThingBuilder){
  const {anchor,use,sampler,bounds}=input;
  farmWorks(input,out);
  const mountain=(region:ThingsInput['region'])=>['monashee','rockies','shuswap','selkirk','columbia'].includes(region);
  if(!mountain(input.region)&&
     !input.cells.some(c=>mountain(c.data.region)||c.areas.some(a=>['burn','cut','slide'].includes(a.crop))))return;
  const wooded=(x:number,z:number)=>{
    const k=use.at(x,z);
    return k===LAND.wood||k===LAND.coniferWood||k===LAND.broadleafWood;
  };
  // Ruts stay on mapped forest tracks, never on an adjacent public road.
  for(const cell of input.cells)cell.streets.forEach((line,i)=>{
    if(cell.data.streets[i][0]!==STREETS.track||line.x0>bounds.x1+.76||line.x1<bounds.x0-.76||line.z0>bounds.z1+.76||line.z1<bounds.z0-.76)return;
    for(const sign of [-1,1]){
      let prev:{x:number;y:number;z:number}|undefined;
      for(const p of walk(line,3,0)){
        const x=p.x+sign*p.dz*.76,z=p.z-sign*p.dx*.76;
        const y=sampler.sampleHeight(x-anchor.x,z-anchor.z);
        if(y===undefined||!wooded(p.x+p.dz*sign*8,p.z-p.dx*sign*8)||input.beyondVerge(x,z)<10||input.taken(x,z)||use.waterWithin(x,z,2)){
          prev=undefined;continue;
        }
        const q={x:x-anchor.x,y:y+.033,z:z-anchor.z};
        if(prev&&Math.abs(prev.y-q.y)<.7){
          // The track can cross several tiles; own a completed segment by its
          // midpoint so neighbours neither duplicate it nor cut it at the seam.
          const mx=anchor.x+(prev.x+q.x)/2,mz=anchor.z+(prev.z+q.z)/2;
          if(mx>=bounds.x0&&mx<bounds.x1&&mz>=bounds.z0&&mz<bounds.z1){
            out.begin(q.x,q.z,true);
            out.line(prev,q,.096,[91,76,59],true);
          }
        }
        prev=q;
      }
    }
  });
  // Keep the same disturbance patches as the tree scatter. The stems are
  // inferred scenery, never a claim about historic fire locations.
  for(let i=Math.floor(bounds.x0/11);i<=bounds.x1/11;i++)for(let j=Math.floor(bounds.z0/11);j<=bounds.z1/11;j++){
    const f=landHash(i,j,32),x=(i+f)*11,z=(j+landHash(i,j,33))*11;
    // The shared hashed grid can extend beyond a tile on any edge.
    // Only the tile that owns the centre emits the stem and its collider.
    if(x<bounds.x0||x>=bounds.x1||z<bounds.z0||z>=bounds.z1)continue;
    if(!wooded(x,z)||input.beyondVerge(x,z)>155||input.taken(x,z)||input.built(x,z)||!input.clearing(x,z,0,5))continue;
    const X=x-anchor.x,Z=z-anchor.z,hit=sampler.sample(X,Z);
    if(!hit)continue;
    const gap=use.disturbance(x,z)||forestGap(use.region(x,z)??input.region,x,z,landElevationM(input.route?.frame,x,hit.height+anchor.y,z),Math.sqrt(Math.max(0,1-hit.normal.y**2)),wash(x,z));
    if(gap!==2&&gap!==3)continue;
    const y=hit.height,h=gap===2?.26+f*.29:2+7*f;
    out.begin(X,Z,true,true);
    out.solid(X,y,Z,0,.17,h);
    out.drum(X,y,Z,.17,h,gap===2?[92,71,49]:[49,43,39],gap===2?[166,141,94]:[62,57,53],0,6,-.36);
    if(gap===3)out.line({x:X,y:y+h*.6,z:Z},{x:X+.65,y:y+h*.74,z:Z-.3},.045,[56,46,40]);
  }
}

function farmWorks(input:ThingsInput,out:ThingBuilder){
  const {region,cells,anchor,bounds:b}=input,dry=region==='dry-thompson';
  if(!dry&&region!=='valley'&&region!=='valley-east')return;
  function foot(x:number,z:number){
    if(input.taken(x,z)||input.beyondVerge(x,z)<9||input.use.waterWithin(x,z,1)||input.built(x,z))return;
    x-=anchor.x;z-=anchor.z;
    const y=input.sampler.sampleHeight(x,z);
    if(y!==undefined)return {x,y,z};
  }
  const owns=(x:number,z:number)=>x>=b.x0&&x<b.x1&&z>=b.z0&&z<b.z1;
  const pivots=new Set<number>();
  for(const c of cells)for(const a of c.areas){
    if(a.kind!==LAND.field&&a.kind!==LAND.pasture)continue;
    if(a.x1<b.x0||a.x0>b.x1||a.z1<b.z0||a.z0>b.z1)continue;
    if(dry){
      const [x0,z0,x1,z1]=a.extent??[a.x0,a.z0,a.x1,a.z1];
      const x=(x0+x1)/2,z=(z0+z1)/2;let r=Math.min(x1-x0,z1-z0)*.46;
      if(pivots.has(a.seed)||x<a.x0||x>a.x1||z<a.z0||z>a.z1)continue;
      pivots.add(a.seed);
      if(r<42||!owns(x,z))continue;
      const id=input.use.field(x,z)?.id;if(id===undefined)continue;
      r=pivotRadius(x,z,r,(u,v)=>input.use.field(u,v)?.id===id&&!input.use.waterWithin(u,v,2)&&!input.built(u,v)&&!!input.clearing(u,v,0,1));
      if(r<42)continue;
      const pipe=[165,164,144] as const;
      const n=Math.ceil(r/14);
      let last;
      for(let i=0;i<=n;i++){
        const X=x+Math.cos(a.bearing)*r*i/n,Z=z+Math.sin(a.bearing)*r*i/n,p=foot(X,Z);
        if(i&&last){
          const spans=cropSpans(last.x+anchor.x,last.z+anchor.z,X,Z,a.edges,
            (u,v)=>!!input.use.field(u,v)&&!input.use.waterWithin(u,v,1)&&!input.taken(u,v));
          if(spans.length!==2||spans[0]!==0||spans[1]!==1)break;
        }
        if(!p||!input.use.field(X,Z)||last&&Math.abs(last.y-p.y-3)>.1*r/n)break;
        out.begin(p.x,p.z,true,true);
        const top={...p,y:p.y+3};
        out.solid(p.x,p.y,p.z,0,.37,3);
        for(const side of [-1,1]){
          const q={x:p.x-side*Math.sin(a.bearing)*.8,y:p.y+.26,z:p.z+side*Math.cos(a.bearing)*.8};
          out.line(q,top,.047,pipe,true);
          out.drum(q.x,p.y,q.z,.23,.43,[50,48,42],pipe,0,8,-.06);
        }
        if(last){
          out.line(last,top,.084,pipe,true);
          for(let j=1;j<6;j++){
            const u=j/6,q={x:last.x+(top.x-last.x)*u,y:last.y+(top.y-last.y)*u,z:last.z+(top.z-last.z)*u};
            out.line(q,{...q,y:q.y-1.1},.022,pipe,true);
          }
        }
        last=top;
      }
    }else{
      for(let k=0;k<a.edges.length;k+=4){
        const x=a.edges[k],z=a.edges[k+1],dx=a.edges[k+2]-x,dz=a.edges[k+3]-z,h=Math.hypot(dx,dz);
        if(h<35||Math.abs(dx*Math.cos(a.bearing)+dz*Math.sin(a.bearing))<.94*h)continue;
        const n=Math.ceil(h/8);
        for(let j=0;j<n;j++){
          const t=(j+.5)/n;
          if(!owns(x+t*dx,z+t*dz))continue;
          const p=foot(x+j*dx/n,z+j*dz/n),q=foot(x+(j+1)*dx/n,z+(j+1)*dz/n);
          if(!p||!q||Math.abs(q.y-p.y)>.9)continue;
          if([.2,.4,.6,.8].some(f=>!foot(x+(j+f)*dx/n,z+(j+f)*dz/n)))continue;
          // A shallow open flume with both banks resting on the field.
          const section=(at:typeof p)=>{
            const cross:[number,number,number][]=[];
            for(const d of [-.86,-.57,-.32,.32,.57,.86]){
              const u=at.x+d*dz/h,v=at.z-d*dx/h,g=foot(u+anchor.x,v+anchor.z);
              if(!g||Math.abs(g.y-at.y)>.21)return;
              cross.push([u,channelHeight(d,at.y,g.y),v]);
            }
            return cross;
          };
          const left=section(p),right=section(q);
          if(!left||!right||!foot(x+t*dx,z+t*dz))continue;
          out.begin(p.x,p.z,true);
          for(let m=1;m<6;m++)out.face([left[m-1],left[m],right[m],right[m-1]],
            m===3?[58,74,66]:m===1||m===5?[95,103,53]:[108,99,78]);
        }
      }
    }
  }
}

export function channelHeight(offset:number,centre:number,ground:number){
 const d=Math.abs(offset);
 if(d>.75)return ground-.045;
 if(d>.45)return Math.max(centre,ground)+.24;
 return Math.max(centre,ground)+.035;
}
