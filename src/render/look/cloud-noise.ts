/**
 * The pattern the clouds are cut from: one small tileable picture made once in the browser, no download.
 * Red: where clouds stand (large, soft). Green: their lumps (rounded cells in three sizes). Blue: wisps at their edges.
 * Alpha: long streaks for the high thin cloud.
 */
export const CLOUD_NOISE_PX=256;
function lattice(period:number,seed:number):Float32Array{const n=new Float32Array(period*period);let s=seed>>>0;for(let i=0;i<n.length;i++){s=(Math.imul(s,1664525)+1013904223)>>>0;n[i]=s/4294967296;}return n;}
/** Smooth noise that repeats after `period` cells. */
export function smooth(table:Float32Array,period:number,x:number,y:number,width=period):number{
 const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy,u=fx*fx*fx*(fx*(fx*6-15)+10),v=fy*fy*fy*(fy*(fy*6-15)+10),at=(a:number,b:number)=>table[(((b%period)+period)%period)*period+(((a%width)+width)%width)]!;
 return (at(ix,iy)*(1-u)+at(ix+1,iy)*u)*(1-v)+(at(ix,iy+1)*(1-u)+at(ix+1,iy+1)*u)*v;
}
/** Rounded cells: 1 at a cell's middle, 0 between cells. */
function cells(jx:Float32Array,jy:Float32Array,period:number,x:number,y:number):number{
 const ix=Math.floor(x),iy=Math.floor(y);let best=9;
 for(let b=-1;b<=1;b++)for(let a=-1;a<=1;a++){const cx=ix+a,cy=iy+b,k=(((cy%period)+period)%period)*period+(((cx%period)+period)%period),dx=cx+jx[k]!-x,dy=cy+jy[k]!-y,d=dx*dx+dy*dy;if(d<best)best=d;}
 return Math.max(0,1-Math.sqrt(best));
}
let painted:Uint8Array|null=null;
export function cloudNoise(size=CLOUD_NOISE_PX):Uint8Array{
 if(painted&&size===CLOUD_NOISE_PX)return painted;
 const out=new Uint8Array(size*size*4),soft=[4,8,16,32].map((p,i)=>[p,lattice(p,71+i*37)] as const),lump=[8,16,32].map((p,i)=>[p,lattice(p,911+i*53),lattice(p,407+i*29)] as const),wisp=[24,48,96].map((p,i)=>[p,lattice(p,3301+i*97)] as const),streak=[2,4,8].map((p,i)=>[p,p*8,lattice(p*8,5003+i*61)] as const);
 const raw=[new Float32Array(size*size),new Float32Array(size*size),new Float32Array(size*size),new Float32Array(size*size)] as const;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const u=x/size,v=y/size,i=y*size+x;
  raw[0][i]=soft.reduce((n,[p,t],k)=>n+smooth(t,p,u*p,v*p)*[.52,.27,.14,.07][k]!,0);
  raw[1][i]=lump.reduce((n,[p,a,b],k)=>n+cells(a,b,p,u*p,v*p)*[.6,.27,.13][k]!,0);
  raw[2][i]=wisp.reduce((n,[p,t],k)=>n+smooth(t,p,u*p,v*p)*[.5,.3,.2][k]!,0);
  // Streaks: stretched eight to one and bent by the soft pattern, still repeating.
  const bend=(raw[0][i]!-.5)*2.2;raw[3][i]=streak.reduce((n,[a,b,t],k)=>n+smooth(t,b,u*a+bend*.5,v*b+bend*b*.12,a)*[.5,.3,.2][k]!,0);
 }
 for(let c=0;c<4;c++){const from=raw[c]!;let low=Infinity,high=-Infinity;for(const n of from){if(n<low)low=n;if(n>high)high=n;}for(let i=0;i<from.length;i++)out[i*4+c]=Math.round((from[i]!-low)/(high-low)*255);}
 if(size===CLOUD_NOISE_PX)painted=out;return out;
}
