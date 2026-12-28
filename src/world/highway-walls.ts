import {sites} from './generated/protection-sites';
import {HIGHWAY_1_SIGNS} from './generated/highway-1-signs';
import {pack4} from '../trials/pack-4';
import { walls } from './generated/highway-walls';
import { roadside,strip } from './canyon';
import { linkPavementAt } from './road-links';
import type { MeshBuilder } from './interchanges';
import type { WorldRoute } from './route';

/** Fit to the actual slope, only on the recorded side. Check the midpoint
 * against a buffered link footprint large enough to cover the entire panel. */
export function buildWalls(route:WorldRoute,start:number,end:number,mesh:MeshBuilder,
  ground:(x:number,z:number)=>number|undefined) {
  if(pack4.protection==="a")snowDefences(route,start,end,mesh,ground);
  for(const wall of walls[route.id]??[]){
    if(wall.to<=start || wall.from>=end) continue;
    for(let s=Math.max(start,wall.from);s<Math.min(end,wall.to);s+=5){
      const t=Math.min(s+5,end,wall.to), mid=(s+t)/2;
      const at=roadside(route,mid,wall.side);
      const [x,y,z]=at(1.5,0), probe=at(5,0), level=ground(probe[0],probe[2]);
      if(level===undefined || (wall.above?level-y:y-level)<1.2)continue;
      if(linkPavementAt(route,x,z,mid,5).length)continue;
      const height=Math.min(12,Math.abs(level-y));
      const a=roadside(route,s,wall.side), b=roadside(route,t,wall.side);
      const top=wall.above?height+.25:.1;
      strip(mesh,a,b,1.2,1.9,wall.above?-1:-height-1,top);
      strip(mesh,a,b,1.1,2,top,top+.2);
      if(pack4.protection==='a'){
        const base=wall.above?-1:-height-1;
        strip(mesh,a,b,1,2.35,base-.32,base+.24);
        const joint=roadside(route,Math.min(t,s+.085),wall.side);
        strip(mesh,a,joint,1.145,1.21,base,top);
        if(wall.above&&height>4){
          // A supported catch fence over tall cuts. Tie the net back to the cap.
          strip(mesh,a,joint,1.33,1.45,top+.16,top+2.6);
          const terminal=roadside(route,Math.max(s,t-.085),wall.side);
          strip(mesh,terminal,b,1.33,1.45,top+.16,top+2.6);
          strip(mesh,a,b,1.325,1.46,top+2.52,top+2.62);
          for(let k=1;k<=6;k++)strip(mesh,a,b,1.37,1.405,top+.16+k*.39,top+.195+k*.39);
          for(let u=s+.5;u<t;u+=.5)
            strip(mesh,roadside(route,u,wall.side),roadside(route,Math.min(t,u+.034),wall.side),1.37,1.405,top+.17,top+2.53);
        }
      }
    }
  }
}

/** Modelled catch works on the rising side of an inventoried avalanche path.
 * A failed terrain probe drops that bay rather than hanging it in the air. */
function snowDefences(route:WorldRoute,start:number,end:number,mesh:MeshBuilder,ground:(x:number,z:number)=>number|undefined){
  const paths=mergePaths(HIGHWAY_1_SIGNS[route.id]?.avalanchePaths??[],sites[route.id]??[]);
  for(const [centre,width] of paths){
    const half=Math.max(6,Math.ceil(width/24)),spacing=width/(2*half);
    if(centre+half*spacing<start||centre-half*spacing>end)continue;
    for(const side of [-1,1]){
      const at=roadside(route,centre,side),base=at(5,0),summit=at(55,0);
      const high=ground(summit[0],summit[2]),low=ground(base[0],base[2]);
      if(high===undefined||low===undefined||high-low<13)continue;
      for(let k=-half;k<half;k++){
        const s=Math.max(start,centre+spacing*k),t=Math.min(end,centre+spacing*(k+1));
        if(t-s<.12)continue;
        const a=roadside(route,s,side),b=roadside(route,t,side);
        for(const d of [18,42,54]){
          const u=a(d,0),v=b(d,0),y=ground(u[0],u[2]),z=ground(v[0],v[2]);
          if(y===undefined||z===undefined||Math.abs(y-z)>5||linkPavementAt(route,u[0],u[2],s,7).length||linkPavementAt(route,v[0],v[2],t,7).length)continue;
          const A=(x:number,h:number)=>a(x,y-u[1]+h),B=(x:number,h:number)=>b(x,z-v[1]+h);
          if(d===18){
            // Leave the middle open for drainage, taper the end sections.
            if(k===-1||k===0)continue;
            const top=damHeight(k*6/half),next=damHeight((k+1)*6/half);
            const feet=[a(d-2,0),b(d-2,0),b(d+2,0),a(d+2,0)];
            const levels=feet.map(p=>ground(p[0],p[2]));
            if(levels.some(h=>h===undefined))continue;
            const foot=(i:number):[number,number,number]=>[feet[i][0],levels[i]!-.65,feet[i][2]];
            mesh.box([foot(0),foot(1),foot(2),foot(3),
              A(d-.55,top),B(d-.55,next),B(d+.55,next),A(d+.55,top)]);
          }else{
            const endPost=(x:number,h:number)=>{
              const p=A(x,h),q=B(x,h),f=Math.min(1,.17/(t-s));
              return [p[0]+(q[0]-p[0])*f,p[1]+(q[1]-p[1])*f,p[2]+(q[2]-p[2])*f] as [number,number,number];
            };
            strip(mesh,A,endPost,d-.12,d+.12,-1,3.25);
            const foot=roadside(route,Math.max(s,t-.17),side);
            const footY=foot(d,0),level=ground(footY[0],footY[2])??z;
            strip(mesh,(x,h)=>foot(x,level-footY[1]+h),B,d-.12,d+.12,-1,3.25);
            for(let j=0;j<6;j++)strip(mesh,A,B,d-.2,d-.08,.3+j*.5,.56+j*.5);
          }
        }
      }
    }
  }
}
export function damHeight(k:number){return Math.max(.3,Math.min(2.65,(6-Math.abs(k))*1.2));}

export function mergePaths(fallback:readonly number[],records:readonly [string,number,number][]){
 const spans: [number,number][]=[];
 for(const [kind,s,w] of records)if(kind==='avalanche'&&w>0&&Number.isFinite(s+w)){
   let low=s-w/2,high=s+w/2;
   for(let i=spans.length-1;i>=0;i--){
     const [centre,length]=spans[i],a=centre-length/2,b=centre+length/2;
     if(b<low||a>high)continue;
     low=Math.min(low,a);high=Math.max(high,b);spans.splice(i,1);
   }
   spans.push([(low+high)/2,high-low]);
 }
 for(const s of fallback)if(!spans.some(([p,w])=>Math.abs(p-s)<w/2+8))spans.push([s,72]);
 return spans;
}
