import type {SurfaceData} from './car-surfaces';

/** Blade opening in side elevation, relative to the rear arch's forward end. */
export function bladeOpening(z:number){
 return [[z+.072,.36],[z+.206,.345],[z+.288,.68],[z+.119,.714]] as const;
}
export const DUCT_DEPTH=.062;
type Skin=SurfaceData&{normals:number[]};

/** Split just the triangles under the duct. Keep the original UVs at the cut
 * and share the cut edge between the outside and the return into the body. */
export function recessBlade(skin:Skin,z:number,cog:number):Skin{
 const opening=bladeOpening(z),positions=skin.positions.slice(),normals=skin.normals.slice(),uvs=skin.uvs.slice(),indices:number[]=[];
 const x=(i:number)=>positions[i*3]!,y=(i:number)=>positions[i*3+1]!+cog,along=(i:number)=>positions[i*3+2]!;
 function mix(a:number,b:number,t:number){
  const index=positions.length/3;
  for(const array of [positions,normals,uvs]){
   const stride=array===uvs?2:3;
   for(let j=0;j<stride;j++)array.push(array[a*stride+j]!*(1-t)+array[b*stride+j]!*t);
  }
  return index;
 }
 const distance=opening.map(([s,h],j)=>{
  const [end,top]=opening[(j+1)%4]!;
  return (v:number)=>(end-s)*(y(v)-h)-(top-h)*(along(v)-s);
 });
 const fan=(poly:number[])=>{
  for(let j=2;j<poly.length;j++)indices.push(poly[0]!,poly[j-1]!,poly[j]!);
 };
 const inset=new Map<number,number>();
 function sink(v:number){
  const previous=inset.get(v);if(previous!==undefined)return previous;
  const b=mix(v,v,0);positions[b*3]!-=Math.sign(x(v))*DUCT_DEPTH;inset.set(v,b);return b;
 }
 for(let i=0;i<skin.indices.length;i+=3){
  let poly=skin.indices.slice(i,i+3);
  if(poly.every(v=>along(v)<z||Math.abs(x(v))<.64)||poly.every(v=>along(v)>z+.32)||distance.some(d=>poly.every(v=>d(v)<=0))){
   fan(poly);continue;
  }
  for(const d of distance){
   const inside:number[]=[],outside:number[]=[];
   for(const [j,a] of poly.entries()){
    const b=poly[(j+1)%poly.length]!,da=d(a),db=d(b);
    if(da>=0)inside.push(a);
    if(da<=0)outside.push(a);
    if(da*db<0){const hit=mix(a,b,da/(da-db));inside.push(hit);outside.push(hit);}
   }
   fan(outside);poly=inside;
   if(poly.length<3)break;
  }
  if(poly.length<3)continue;
  fan(poly.map(sink));
  for(const [j,a] of poly.entries()){
   const b=poly[(j+1)%poly.length]!;
   if(!distance.some(d=>Math.abs(d(a))+Math.abs(d(b))<1e-8))continue;
   indices.push(a,b,sink(b),a,sink(b),sink(a));
  }
 }
 return {positions,normals,uvs,indices};
}
