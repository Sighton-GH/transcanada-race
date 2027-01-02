// Compare full ACTUAL previous/corrected streamed terrain and pavement
// support triangle sets. Keep both complete surfaces over all changed
// spatial cells, including identical triangles neighboring a changed one.
// The discarded triangles are geometrically identical at recorded mm
// precision, not guessed remote terrain.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const [oldPath,newPath,oldOut,newOut,oldObstaclePath,newObstaclePath]=process.argv.slice(2);
if(!newOut||!!oldObstaclePath!==!!newObstaclePath)throw Error('Usage: node scripts/hwy1/tank-hill-sparse-receipts.mjs old-full.json new-full.json old-sparse.json new-sparse.json [old-full-obstacles.json new-full-obstacles.json]');
const hash=b=>createHash('sha256').update(b).digest('hex'),read=p=>{const raw=readFileSync(p);return {sha:hash(raw),data:JSON.parse(raw)};},old=read(oldPath),next=read(newPath);
if(old.data.routeSha256!==next.data.routeSha256||old.data.routeId!==next.data.routeId||JSON.stringify(old.data.origin)!==JSON.stringify(next.data.origin))throw Error('Incompatible actual source receipts');
const kinds=['terrain','road','shoulder'],tiles=Object.keys(old.data.fullTileDigests??{}).sort();
if(JSON.stringify(tiles)!==JSON.stringify(Object.keys(next.data.fullTileDigests??{}).sort())||tiles.length<4)throw Error('Capture matching full witness tiles');
const changedTiles=tiles.filter(id=>kinds.some(k=>old.data.fullTileDigests[id]?.[k]!==next.data.fullTileDigests[id]?.[k]));
if(changedTiles.includes(tiles[0])||changedTiles.includes(tiles.at(-1)))throw Error('Boundary witness tile changed; expand actual captures before migration: '+changedTiles.join(','));
const cellM=16,active=new Set;
function point(mesh,i){return mesh.positions.slice(i*3,i*3+3);}
function signature(points){return points.map(p=>p.map(v=>Math.round(v*1000)).join(',')).sort().join(';');}
function scan(mesh,fn){for(let i=0;i<mesh.indices.length;i+=3){const ids=mesh.indices.slice(i,i+3),points=ids.map(k=>point(mesh,k));fn(ids,points,signature(points));}}
function cells(points,fn,margin=0){
 const x=points.map(p=>p[0]),z=points.map(p=>p[2]);
 for(let i=Math.floor(Math.min(...x)/cellM)-margin;i<=Math.floor(Math.max(...x)/cellM)+margin;i++)for(let j=Math.floor(Math.min(...z)/cellM)-margin;j<=Math.floor(Math.max(...z)/cellM)+margin;j++)fn(i+','+j);
}
const changes={};
function changedSurface(a,b){
 const counts=new Map();
 scan(a,(_ids,_pts,sig)=>counts.set(sig,(counts.get(sig)??0)+1));
 scan(b,(_ids,_pts,sig)=>counts.set(sig,(counts.get(sig)??0)-1));
 let removed=0,added=0;
 scan(a,(_ids,pts,sig)=>{if((counts.get(sig)??0)>0){removed++;cells(pts,k=>active.add(k),1);}});
 scan(b,(_ids,pts,sig)=>{if((counts.get(sig)??0)<0){added++;cells(pts,k=>active.add(k),1);}});
 return {removed,added};
}
for(const kind of kinds)changes[kind]=changedSurface(old.data.surfaces[kind],next.data.surfaces[kind]);
let obstructionSummary;
if(oldObstaclePath&&newObstaclePath){
 const a=read(oldObstaclePath),b=read(newObstaclePath),types=['structure','obstacles','water','solids','trunks'];
 for(const q of [a.data,b.data])if(q.routeSha256!==old.data.routeSha256||q.routeId!==old.data.routeId||JSON.stringify(q.origin)!==JSON.stringify(old.data.origin)||JSON.stringify(Object.keys(q.fullObstructionTileDigests??{}).sort())!==JSON.stringify(tiles))throw Error('Incompatible full obstruction receipt');
 const changedObstructionTiles=tiles.filter(id=>types.some(k=>a.data.fullObstructionTileDigests[id]?.[k]!==b.data.fullObstructionTileDigests[id]?.[k]));
 if(changedObstructionTiles.includes(tiles[0])||changedObstructionTiles.includes(tiles.at(-1)))throw Error('Boundary obstruction witness changed; expand actual captures: '+changedObstructionTiles.join(','));
 const supportCellCount=active.size,obstructionChanges={};
 for(const kind of ['structure','obstacles','water'])obstructionChanges[kind]=changedSurface(a.data[kind],b.data[kind]);
 // In an affected cell keep all exact old/new support. The one 16m
 // neighboring cell covers the entire conservative maximum straight
 // combination half-length + width (25m B-train reference midpoint).
 for(const kind of ['solids','trunks']){
  const rows=d=>{const out=[];for(let i=0;i<d[kind].length;i+=8)out.push(d[kind].slice(i,i+8));return out;},p=rows(a.data),q=rows(b.data),counts=new Map(),sig=row=>row.map(v=>Math.round(v*1000)).join(',');
  for(const row of p)counts.set(sig(row),(counts.get(sig(row))??0)+1);for(const row of q)counts.set(sig(row),(counts.get(sig(row))??0)-1);
  let removed=0,added=0;const footprint=row=>{const radius=Math.hypot(row[3],row[4]);cells([[row[0]-radius,0,row[2]-radius],[row[0]+radius,0,row[2]+radius]],k=>active.add(k),1);};
  for(const row of p)if((counts.get(sig(row))??0)>0){removed++;footprint(row);}
  for(const row of q)if((counts.get(sig(row))??0)<0){added++;footprint(row);}
  obstructionChanges[kind]={removed,added};
 }
 obstructionSummary={oldFullObstructionSha256:a.sha,newFullObstructionSha256:b.sha,obstructionOuterUnchanged:[tiles[0],tiles.at(-1)],changedObstructionTiles,obstructionChanges,supportCellCount,addedObstructionCells:active.size-supportCellCount};
}
if(!active.size)throw Error('No changes found in actual source receipts');
const activeCells=[...active].sort(),xy=activeCells.map(v=>v.split(',').map(Number)),
 bounds=[Math.min(...xy.map(q=>q[0]))*cellM,(Math.max(...xy.map(q=>q[0]))+1)*cellM,Math.min(...xy.map(q=>q[1]))*cellM,(Math.max(...xy.map(q=>q[1]))+1)*cellM];
const summary={oldFullSha256:old.sha,newFullSha256:next.sha,outerUnchanged:[tiles[0],tiles.at(-1)],changedTiles,changes,...obstructionSummary,activeCells:activeCells.length,bounds,cellM,activeCellSha256:hash(JSON.stringify(activeCells))};
function keep(data,out){
 const surfaces={};
 for(const kind of kinds){
  const mesh=data.surfaces[kind],positions=[],indices=[],remap=new Map();
  const add=i=>{let k=remap.get(i);if(k===undefined){k=positions.length/3;positions.push(...point(mesh,i));remap.set(i,k);}return k;};
  scan(mesh,(ids,pts)=>{let include=false;cells(pts,k=>{if(active.has(k))include=true;});if(include)indices.push(...ids.map(add));});
  if(!indices.length)throw Error('Missing affected '+kind+' receipt');
  surfaces[kind]={positions,indices};
 }
 const meta={...data};delete meta.fullTileDigests;const content=JSON.stringify({...meta,bounds,activeCellM:cellM,activeCells,surfaces,fullReceipt:summary});writeFileSync(out,content);
 return {sha256:hash(content),bytes:Buffer.byteLength(content),triangles:Object.fromEntries(kinds.map(k=>[k,surfaces[k].indices.length/3]))};
}
console.log(JSON.stringify({...summary,oldSparse:keep(old.data,oldOut),newSparse:keep(next.data,newOut)},null,2));
