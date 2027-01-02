/* eslint-disable */
// Runs a browser module worker in a Node worker thread.
import {parentPort,workerData} from 'node:worker_threads';
import {readFile} from 'node:fs/promises';import {existsSync,readFileSync} from 'node:fs';import {join} from 'node:path';
const ROOT=workerData.root,LEGS=JSON.parse(readFileSync(ROOT+'/tools/legs/highway-1-legs.json','utf8')).legs.map(l=>({prefix:l.servedAt,folder:l.world})).sort((a,b)=>b.prefix.length-a.prefix.length);
export const file=u=>{const p=String(u?.url??u).replace(/^https?:\/\/[^/]+/,'').split('?')[0];let f=null;if(p.startsWith('/world/')){const m=LEGS.find(l=>p.startsWith(l.prefix));if(m)f=join(ROOT,m.folder,p.slice(m.prefix.length));}if(!f||!existsSync(f))f=join(ROOT,'public',p);return existsSync(f)?f:null;};
globalThis.fetch=async(u,o)=>{const f=file(u);o?.signal?.throwIfAborted?.();if(!f)return new Response('',{status:404});return new Response(await readFile(f));};
globalThis.self=globalThis;globalThis.location={href:'http://localhost/',origin:'http://localhost'};globalThis.postMessage=(m,t)=>parentPort.postMessage(m,t?.filter?.(x=>!x.stubPicture)??t);
// The map's painter hands over pictures; here they are only as large as they would be.
globalThis.ImageData??=class{constructor(data,width,height){Object.assign(this,{data,width,height});}};globalThis.createImageBitmap??=async(from,o)=>({stubPicture:true,width:from.width??o?.resizeWidth??1,height:from.height??o?.resizeHeight??1});
const early=[];parentPort.on('message',d=>{if(globalThis.onmessage)globalThis.onmessage({data:d});else early.push(d);});
process.on('unhandledRejection',e=>console.error('worker rejection',e));
await import(workerData.file);for(const d of early.splice(0))globalThis.onmessage({data:d});
