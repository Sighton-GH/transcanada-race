// Exact actual prior/current obstruction support. No reconstruction from tags.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const args=process.argv.slice(2).filter(a=>a!=='--check');
if(args.length!==3)throw Error('Usage: node scripts/hwy1/tank-hill-obstacle-receipts.mjs old-full-obstacles.json new-full-obstacles.json expanded-sparse.json [--check]');
const offset=[7400,0,13800],hash=b=>createHash('sha256').update(b).digest('hex');
const rawHashes=['fadedd5a43dce3154aa71af8ba676b4087b17c5f5f03c00cd4d332ca0baeb2f6','5da5f969ff8a6fe752a95f3e2c1324516144af874e3907670199a2bf5fd0bc9c'];
function load(path,i){const bytes=readFileSync(path),sha=hash(bytes);if(sha!==rawHashes[i])throw Error('Tank Hill exact full obstruction receipt changed: '+sha);return {sha,data:JSON.parse(bytes)};}
function surface(s){
 const indexBytes=s.positions.length/3>65535?4:2,p=Buffer.alloc(s.positions.length*4),f=Buffer.alloc(s.indices.length*indexBytes);
 for(const [k,v] of s.positions.entries()){
  const n=Math.round((v-offset[k%3])*1000);if(Math.abs(n/1000+offset[k%3]-v)>1e-8)throw Error('Unexpected receipt precision');p.writeInt32LE(n,k*4);
 }
 for(const [k,v] of s.indices.entries()){if(!Number.isInteger(v)||v<0||v>=s.positions.length/3)throw Error('Invalid packed receipt index');if(indexBytes===2)f.writeUInt16LE(v,k*2);else f.writeUInt32LE(v,k*4);}
 return {p:p.toString('base64'),f:f.toString('base64'),indexBytes};
}
const old=load(args[0],0),next=load(args[1],1),a=old.data,b=next.data;
if(a.routeId!==b.routeId||a.routeSha256!==b.routeSha256||JSON.stringify(a.origin)!==JSON.stringify(b.origin))throw Error('Unequal receipt source/frame');
const sparse=JSON.parse(readFileSync(args[2],'utf8')),bounds=sparse.bounds;
if(sparse.routeId!==a.routeId||sparse.routeSha256!==a.routeSha256||sparse.fullReceipt.oldFullObstructionSha256!==old.sha||sparse.fullReceipt.newFullObstructionSha256!==next.sha)throw Error('Expanded support mask does not prove these exact obstruction sources');
const near=new Set();
for(const key of sparse.activeCells){const [x,z]=key.split(',').map(Number);for(let i=x-1;i<=x+1;i++)for(let j=z-1;j<=z+1;j++)near.add(i+','+j);}
function contains(x0,x1,z0,z1){
 const cell=sparse.activeCellM;
 for(let x=Math.floor(x0/cell);x<=Math.floor(x1/cell);x++)for(let z=Math.floor(z0/cell);z<=Math.floor(z1/cell);z++)if(near.has(x+','+z))return true;
 return false;
}
function crop(s){
 const positions=[],indices=[],remap=new Map();
 const add=i=>{let j=remap.get(i);if(j===undefined){j=positions.length/3;positions.push(...s.positions.slice(i*3,i*3+3));remap.set(i,j);}return j;};
 for(let i=0;i<s.indices.length;i+=3){const ids=s.indices.slice(i,i+3),p=ids.map(k=>s.positions.slice(k*3,k*3+3)),xs=p.map(v=>v[0]),zs=p.map(v=>v[2]);
  if(!contains(Math.min(...xs),Math.max(...xs),Math.min(...zs),Math.max(...zs)))continue;
  indices.push(...ids.map(add));
 }
 return {positions,indices};
}
const allSolids=[];
for(const rows of [b.solids,b.trunks])for(let i=0;i<rows.length;i+=8){const q=rows.slice(i,i+8),r=Math.hypot(q[3],q[4]);if(contains(q[0]-r,q[0]+r,q[2]-r,q[2]+r))allSolids.push(...q);}
const solids=Buffer.alloc(allSolids.length*4);for(const [i,v] of allSolids.entries()){const n=Math.round(v*1000);if(Math.abs(n/1000-v)>1e-8)throw Error('Unexpected solid precision');solids.writeInt32LE(n,i*4);}
const packed={oldRawSha256:old.sha,newRawSha256:next.sha,routeId:a.routeId,routeSha256:a.routeSha256,origin:a.origin,bounds,offset,oldStructure:surface(crop(a.structure)),newStructure:surface(crop(b.structure)),obstacles:surface(crop(b.obstacles)),water:surface(crop(b.water)),solids:solids.toString('base64')};
const output='src/world/generated/tank-hill-obstacle-receipts.ts',content='// Exact prior/current actual streamed structure and obstruction receipts.\nexport const TANK_HILL_OBSTACLE_RECEIPTS = '+JSON.stringify(packed)+' as const;\n';
if(process.argv.includes('--check')){if(readFileSync(output,'utf8')!==content)throw Error('Rebuild '+output);}else writeFileSync(output,content);
console.log({oldRawSha256:old.sha,newRawSha256:next.sha,packedBytes:Buffer.byteLength(content)});
