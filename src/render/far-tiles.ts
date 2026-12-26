/** One coarse elevation tile of the far land (scripts/far-terrain.mjs packages them). */
export interface FarTileInfo {
 readonly west:number;readonly south:number;readonly columns:number;readonly rows:number;
 readonly url:string;readonly bytes:number;readonly maxHeightM:number;
 /**
  * Geoid height (metres to add to sea-level heights) at the south-west, south-east, north-west and
  * north-east corners. The tiles west of Banff have none: their one offset is measured on the road
  * (heightOffset), as it always was, and null stands for it on the edge the next tiles share with them.
  */
 readonly geoid?:FarGeoid;
}
export type FarGeoid=readonly [number|null,number|null,number|null,number|null];
/** The offset at a place inside a tile (0..1 east and north of its south-west corner), even along shared edges. */
export function farOffset(geoid:FarGeoid|undefined,measured:()=>number,east:number,north:number):number{
 if(!geoid)return measured();
 const [sw,se,nw,ne]=geoid.map(n=>n??measured()) as [number,number,number,number];
 return (sw*(1-east)+se*east)*(1-north)+(nw*(1-east)+ne*east)*north;
}
interface FarTileLattice {readonly id:string;readonly columns:number;readonly rows:number}
const degrees=(value:number)=>value.toFixed(2).replace('.','p');
/** The tiles named by the generated module's rows. */
export function farTileRows(lattice:FarTileLattice,rows:string):readonly FarTileInfo[]{
 return rows.trim().split('\n').map(row=>{
  const [south,west,hash,max,...corners]=row.split(' '),geoid=corners.map(c=>c==='w'?null:Number(c)/10);
  return {west:Number(west),south:Number(south),columns:lattice.columns,rows:lattice.rows,url:`/art/far-terrain/${lattice.id}-${degrees(Number(south))}n-${degrees(-Number(west))}w-${hash}.bin`,
   bytes:lattice.columns*lattice.rows*2,maxHeightM:Number(max),...(geoid.length===4?{geoid:geoid as unknown as FarGeoid}:{})};
 });
}
