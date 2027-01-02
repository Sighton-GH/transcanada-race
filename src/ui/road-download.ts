import type {NationalTileDescriptor} from '../world/national-data';
import {roadBytes} from '../world/road-cache';
import {stallLimited} from '../world/steady-fetch';

type Tile=Readonly<NationalTileDescriptor>;
export function roadChoices(tiles:readonly Tile[]){
  const choices=new Map<string,Tile[]>([['Whole route',[...tiles]]]);
  for(const tile of tiles){
    const start=Math.floor(tile.startChainage/50000)*50;
    for(let km=start;km*1000<tile.endChainage;km+=50){
      const key=`Km ${km}–${Math.min(km+50,Math.ceil(tiles.at(-1)!.endChainage/1000))}`;
      if(!choices.has(key))choices.set(key,[]);
      choices.get(key)!.push(tile);
    }
  }
  return choices;
}
/** No service worker or manifest override. These are the exact checked
 * packages used by the current game, including overlapped boundary tiles. */
export function roadDownload(tiles:readonly Tile[]){
  const anchor=document.querySelector('[data-action="save-log"]');
  if(!anchor||!tiles.length||typeof caches==='undefined')return;
  const choices=roadChoices(tiles);
  const list=document.createElement('select'),button=document.createElement('button'),status=document.createElement('p');
  list.setAttribute('aria-label','Road section');
  for(const [key,section] of choices){
    const bytes=section.reduce((n,t)=>n+t.bytes,0);
    list.add(new Option(`${key} · ${(bytes/1e6).toFixed(2)} MB`,key));
  }
  // Start with the first section. Download only on explicit request.
  list.selectedIndex=1;
  const title='Download the road now';
  button.type='button';button.className='secondary';button.textContent=title;
  status.setAttribute('role','status');
  // The road's files are named by their own checksum, and an update brings new ones: what is kept now is dropped
  // by the next build (road-cache.ts pruneRoads). Say so here rather than let a player find out at the roadside.
  status.textContent='Keeps the road of this section on this device, so a slow connection cannot hold you up there. The scenery and starting the game still need a connection. A game update brings a new road, so download it again after one.';
  const box=document.createElement('div'),head=document.createElement('h3');
  head.textContent='Slow connection';box.style.cssText='display:grid;gap:10px;justify-items:start;margin-top:18px';
  box.append(head,list,button,status);anchor.after(box);
  let job:AbortController|undefined;
  button.onclick=async()=>{
    if(job){job.abort();return;}
    const section=choices.get(list.value)!;
    job=new AbortController();
    const {signal}=job,fetchRoad=stallLimited(fetch);
    list.disabled=true;button.textContent='Cancel download';
    let done=0;
    try{
      for(const tile of section){
        if(!button.isConnected){job.abort();return;}
        status.textContent=`Piece ${done+1} of ${section.length}…`;
        await roadBytes(tile,()=>fetchRoad('/'+tile.path,{signal,redirect:'error',mode:'same-origin'}),signal,'download');
        done++;
      }
      status.textContent=`Done. All ${done} pieces are on this device.`;
    }catch{
      status.textContent=(signal.aborted?'Stopped.':'It did not finish. Check your connection and the free space on this device.')+` ${done} of ${section.length} pieces are kept, and the next download goes on from there.`;
    }finally{job=undefined;button.textContent=title;list.disabled=false;}
  };
}
