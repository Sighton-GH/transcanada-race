import {fields,stride,summarize,causes} from './journal';

type Entry={at:number; event?:unknown; image?:string; rows?:Float64Array; summary?:ReturnType<typeof summarize>};
const entries:Entry[]=[];
// Events can arrive in bursts during loading. Count frame batches separately
// so a burst cannot remove the last 30 seconds from the next mark.
const detail:{entry:Entry;key:number}[]=[];
let db:IDBDatabase|undefined;
let serial=0;
/** Diagnostics must remain downloadable even if IndexedDB is blocked or stops answering. */
const ready=new Promise<void>(resolve=>{
  let settled=false;
  const finish=()=>{if(settled)return;settled=true;clearTimeout(timer);resolve();};
  const memoryOnly=()=>{if(settled)return;db?.close();db=undefined;postMessage('volatile');finish();};
  const timer=setTimeout(memoryOnly,4000);
  try{
    const request=indexedDB.open('tcr-flight-v1',1);
    request.onupgradeneeded=()=>{if(settled)request.transaction?.abort();else request.result.createObjectStore('journal');};
    request.onerror=memoryOnly;request.onblocked=memoryOnly;
    request.onsuccess=()=>{
      // A late success after our fallback cannot replace or reorder new in-memory events.
      if(settled){request.result.close();return;}
      db=request.result;
      try{
        const read=db.transaction('journal').objectStore('journal').openCursor();
        read.onerror=memoryOnly;
        read.onsuccess=()=>{
          if(settled)return;
          const cursor=read.result;
          if(!cursor){finish();return;}
          serial=Number(cursor.key);
          const entry:Entry=cursor.value;
          entries.push(entry);
          if(entry.summary&&entry.rows)detail.push({entry,key:serial});
          cursor.continue();
        };
      }catch{memoryOnly();}
    };
  }catch{memoryOnly();}
});
/** Once a write fails, the recorder's memory-only indicator stays true for this
 * session. Stop repeatedly queuing writes against the failed database. */
function stopPersistence(){
  const current=db;
  if(!current)return;
  db=undefined;
  current.close();
  postMessage('volatile');
}
function persist(entry:Entry){
  entries.push(entry);
  if(entries.length>12000)entries.shift();
  serial++;
  if(entry.summary)detail.push({entry,key:serial});
  while(detail.length&&detail[0].key<=serial-12000)detail.shift();
  const old=detail.length>240?detail.shift():undefined;
  if(old)delete old.entry.rows;
  // Keep at most four marked windows, even if the player holds a macro key.
  let expired=-1;
  if(entry.image!==undefined){
    let marks=0;
    for(let i=entries.length-1;i>=0;i--){
      if(entries[i].image===undefined)continue;
      if(++marks===5){expired=i;delete entries[i].rows;delete entries[i].image;break;}
    }
  }
  try{
    if(!db)return;
    const tx=db.transaction('journal','readwrite');
    tx.onabort=stopPersistence;
    const store=tx.objectStore('journal');
    store.put(entry,serial);
    store.delete(serial-12000);
    // Older chunks retain their statistics and stalls. Marks own their own copy.
    if(old)store.put(old.entry,old.key);
    if(expired>=0)store.put(entries[expired],serial-entries.length+1+expired);
  }catch{stopPersistence();}
}
function download(){
  const chunks:Uint8Array<ArrayBuffer>[]=[], encoder=new TextEncoder();
  let size=0, truncated=false;
  for(let i=entries.length-1;i>=0;i--){
    const entry=entries[i];
    const chunk=encoder.encode(JSON.stringify({...entry,rows:entry.rows?Array.from(entry.rows,n=>Math.round(n*1000)/1000):undefined})+(chunks.length?',':''));
    if(size+chunk.length>24500000){truncated=true;continue;}
    chunks.push(chunk);size+=chunk.length+1;
  }
  const header=JSON.stringify({version:1,fields,causes,truncated});
  postMessage(new Blob([header.slice(0,-1),',"entries":[',...chunks.reverse(),']}'],{type:'application/json'}));
}
self.onmessage=async({data})=>{
  await ready;
  if(data==='save'){download();return;}
  if(data.rows){
    const rows:Float64Array=data.rows.slice(0,data.used);
    persist({at:rows[0],rows,summary:summarize(rows)});
  }else if(data.image!==undefined){
    const rows:number[]=[];
    for(const entry of entries){
      if(!entry.summary||!entry.rows)continue;
      for(let i=0;i<entry.rows.length;i+=stride)
        if(entry.rows[i]>=data.at-30000)rows.push(...entry.rows.subarray(i,i+stride));
    }
    persist({...data,rows:new Float64Array(rows)});
  }else persist(data);
};
