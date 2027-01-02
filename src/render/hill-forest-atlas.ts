/** Separate draw-only hill and far mountain atlases use the same eight-cell GPU budget. */
export const HILL_TREE_SHEET=['douglas-fir','western-hemlock','engelmann-spruce','ponderosa-pine','red-alder','trembling-aspen'] as const;
export const HILL_CELL_PX=128,HILL_ATLAS_COLUMNS=8,MOUNTAIN_ROWS_PER_KIND=4;
/** The same composition counts as the old rows, with varied order and crown heights.
 * First four are conifers, last four are mixed leafy stands. */
export const MOUNTAIN_ROWS=[
 {trees:[0,2,1,0,2,1,2],phase:6},
 {trees:[2,1,0,2,1,2,0],phase:1.3},
 {trees:[1,2,0,1,0,2,2],phase:3.7},
 {trees:[2,0,2,1,2,0,1],phase:5.2},
 {trees:[4,5,4,0,5,1],phase:7},
 {trees:[5,0,4,5,1,4],phase:2.1},
 {trees:[4,1,5,4,0,5],phase:4.6},
 {trees:[5,4,1,5,4,0],phase:6.3},
] as const;
/** Reuse the already consumed per-card variant random number: never perturb the placement stream. */
export function mountainRowColumn(leafy:boolean,pick:number):number{
 return (leafy?MOUNTAIN_ROWS_PER_KIND:0)+Math.min(MOUNTAIN_ROWS_PER_KIND-1,Math.floor(pick*MOUNTAIN_ROWS_PER_KIND));
}
export function mountainRowLeafy(column:number):boolean{return column>=MOUNTAIN_ROWS_PER_KIND;}
/** Paint one foliage family's rows from the six original procedural trees. Each
 * row has its own 128px cell, with the same overlapping footprint as before. */
export function paintMountainRows(target:CanvasRenderingContext2D,source:CanvasImageSource,leafy:boolean):void{
 const first=leafy?MOUNTAIN_ROWS_PER_KIND:0;
 for(let column=first;column<first+MOUNTAIN_ROWS_PER_KIND;column++){
  const {trees,phase}=MOUNTAIN_ROWS[column]!,cell=HILL_CELL_PX;
  target.clearRect(column*cell,0,cell,cell);
  trees.forEach((from,k)=>{
   const tall=.6+.4*Math.abs(Math.sin(k*2.3+phase)),w=cell/trees.length*1.7,
    x=column*cell+Math.min(cell-w,Math.max(0,(k+.5)/trees.length*cell-w/2));
   target.drawImage(source,from*cell+cell*.14,0,cell*.72,cell,x,cell*(1-tall),w,cell*tall);
  });
 }
}
