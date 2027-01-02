// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { GameUI } from '../src/ui/interface';
import { roadDownload } from '../src/ui/road-download';
import type { NationalTileDescriptor } from '../src/world/national-data';

afterEach(()=>{ vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); document.body.innerHTML=''; });
it('a stalled explicit road download restores the controls with a truthful failure status',async()=>{
  vi.stubGlobal('Option',function(text:string,value:string){const option=document.createElement('option');option.textContent=text;option.value=value;return option;});
  document.body.innerHTML='<button data-action="save-log">Save diagnostics</button>';
  vi.stubGlobal('caches',{open:async()=>({match:async()=>undefined,put:vi.fn()})});
  const fetcher=vi.fn(()=>new Promise<Response>(()=>undefined));vi.stubGlobal('fetch',fetcher);
  vi.useFakeTimers();
  roadDownload([{ id:'fixture', bytes:3, sha256:'0'.repeat(64), path:'world/road.bin', startChainage:0, endChainage:1000 } as NationalTileDescriptor]);
  const button=[...document.querySelectorAll('button')].find(b=>b.textContent==='Download the road now')!;
  const list=document.querySelector('select')!, status=document.querySelector('[role=status]')!;
  button.click();await vi.advanceTimersByTimeAsync(1);
  expect(fetcher).toHaveBeenCalledOnce();expect(list.disabled).toBe(true);expect(button.textContent).toBe('Cancel download');
  await vi.advanceTimersByTimeAsync(20_100);
  expect(list.disabled).toBe(false);expect(button.textContent).toBe('Download the road now');
  expect(status.textContent).toContain('It did not finish.');expect(status.textContent).toContain('0 of 1 pieces are kept');
});

it.each(['replaced','closed','disposed'] as const)('cancels an in-flight road download immediately when its settings dialog is %s',async(kind)=>{
  vi.stubGlobal('Option',function(text:string,value:string){const option=document.createElement('option');option.textContent=text;option.value=value;return option;});
  document.body.innerHTML='<div id="app"></div>';const ui=new GameUI(()=>undefined);ui.showModal('settings','Settings','<button data-action="save-log">Save diagnostics</button>');
  const put=vi.fn();vi.stubGlobal('caches',{open:async()=>({match:async()=>undefined,put})});
  const signals:AbortSignal[]=[],fetcher=vi.fn((_input:RequestInfo|URL,options?:RequestInit)=>{signals.push(options!.signal!);return new Promise<Response>(()=>undefined);});vi.stubGlobal('fetch',fetcher);
  const tile={id:'fixture',bytes:3,sha256:'0'.repeat(64),path:'world/road.bin',startChainage:0,endChainage:1000} as NationalTileDescriptor;
  roadDownload([tile],ui.dialogSignal);const button=[...document.querySelectorAll('button')].find(b=>b.textContent==='Download the road now')!;button.click();
  await vi.waitFor(()=>expect(fetcher).toHaveBeenCalledOnce());
  if(kind==='replaced')ui.showModal('controls','Controls','');else if(kind==='closed')ui.closeModal();else ui.dispose();
  try{await vi.waitFor(()=>expect(signals[0]!.aborted).toBe(true),{timeout:500});expect(put).not.toHaveBeenCalled();}
  finally{ui.dispose();}
});
