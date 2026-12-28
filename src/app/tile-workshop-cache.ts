import {pack4,groundTier} from '../trials/pack-4';
import {trials} from '../trials/pack-3';
import type {WorkshopTile,PlannedPaint} from './tile-workshop';
export function cacheKey(id:string,length:number,paint?:PlannedPaint,revision=""){
  return JSON.stringify(['pack4-v26',revision,length,id,trials,pack4,groundTier(),paint]);
}
let database:Promise<IDBDatabase>|undefined;
function open(){
  return database??=new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open('route-surfaces-pack4',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('tiles').createIndex('age','time');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=req.onblocked=()=>reject(new Error('Storage unavailable'));
  });
}
export async function recall(key:string):Promise<WorkshopTile|undefined>{
  try{
    const db=await open();
    return await new Promise<WorkshopTile|undefined>((resolve,reject)=>{
      const store=db.transaction('tiles','readwrite').objectStore('tiles'),req=store.get(key);
      req.onsuccess=()=>{
        if(req.result){
          // Refresh recency for the return leg, even when there was no rebuild.
          const entry=req.result;
          if(Date.now()-entry.time>60000)store.put({...entry,time:Date.now()},key);
        }
        resolve(req.result?.tile);
      };
      req.onerror=()=>reject(req.error);
    });
  }catch{return undefined;}
}
export async function remember(key:string,tile:WorkshopTile){
  try{
    const db=await open(),store=db.transaction('tiles','readwrite').objectStore('tiles');
    store.put({time:Date.now(),tile},key);
    const keys=store.index('age').getAllKeys();
    keys.onsuccess=()=>{for(const old of keys.result.slice(0,-8))store.delete(old);};
  }catch{/* Storage pressure is a cache miss. */}
}
