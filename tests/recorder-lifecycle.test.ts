// @vitest-environment happy-dom
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {Recorder} from '../src/diagnostics/recorder';
import {events} from '../src/diagnostics/events';
class WorkerDouble {
 static made:WorkerDouble[]=[];
 onmessage:((event:MessageEvent)=>void)|null=null;onerror:((event:ErrorEvent)=>void)|null=null;
 postMessage=vi.fn();terminate=vi.fn();
 constructor(){WorkerDouble.made.push(this);}
 error(){this.onerror?.(new ErrorEvent('error'));}
 answer(data:unknown){this.onmessage?.({data} as MessageEvent);}
}
beforeEach(()=>{localStorage.clear();WorkerDouble.made=[];vi.stubGlobal('Worker',WorkerDouble);vi.stubGlobal('PerformanceObserver',undefined);vi.stubGlobal('devicePixelRatio',1);delete events.record;});
afterEach(()=>{localStorage.clear();document.body.innerHTML='';delete events.record;vi.restoreAllMocks();vi.unstubAllGlobals();});
it('terminates a failed diagnostics worker and ignores its obsolete callbacks after recording restarts',()=>{
 const lifetime=new AbortController(),notify=vi.fn(),recorder=new Recorder(lifetime.signal,notify),click=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>undefined),url=vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:obsolete');
 try{recorder.toggle(true);const old=WorkerDouble.made[0]!,lateError=old.onerror!,lateMessage=old.onmessage!;old.answer('volatile');expect(document.body.textContent).toContain('memory only');old.error();expect(recorder.active).toBe(false);
  expect(old.terminate).toHaveBeenCalledOnce();recorder.toggle(true);const current=WorkerDouble.made[1]!;expect(recorder.active).toBe(true);expect(document.body.textContent).not.toContain('memory only');
  lateError(new ErrorEvent('error'));lateMessage({data:new Blob(['old export'])} as MessageEvent);events.record?.('current-event');expect(url).not.toHaveBeenCalled();expect(click).not.toHaveBeenCalled();expect(recorder.active).toBe(true);expect(current.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({event:'current-event'}));
 }finally{lifetime.abort();}
});
it('cannot let a disposed recorder steal a newer game session event hook or deliver a stale export',()=>{
 const oldLife=new AbortController(),oldNotice=vi.fn(),old=new Recorder(oldLife.signal,oldNotice),click=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>undefined),url=vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:obsolete');
 old.toggle(true);const previous=WorkerDouble.made[0]!,lateError=previous.onerror!,lateMessage=previous.onmessage!;oldLife.abort();const newLife=new AbortController(),current=new Recorder(newLife.signal,vi.fn()),worker=WorkerDouble.made[1]!;
 try{expect(current.active).toBe(true);lateError(new ErrorEvent('error'));lateMessage({data:new Blob(['old export'])} as MessageEvent);events.record?.('new-session');
  expect(worker.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({event:'new-session'}));expect(oldNotice).not.toHaveBeenCalled();expect(url).not.toHaveBeenCalled();expect(click).not.toHaveBeenCalled();expect(previous.terminate).toHaveBeenCalledOnce();
 }finally{newLife.abort();}
});
it('allows an explicitly requested current export while recording is off and never revives a retired recorder',()=>{
 vi.useFakeTimers();const lifetime=new AbortController(),recorder=new Recorder(lifetime.signal,vi.fn()),click=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>undefined),url=vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:current'),revoke=vi.spyOn(URL,'revokeObjectURL');
 try{recorder.toggle(true);const current=WorkerDouble.made[0]!;recorder.toggle(false);recorder.save();expect(current.postMessage).toHaveBeenLastCalledWith('save');current.answer(new Blob(['current export']));expect(click).toHaveBeenCalledOnce();expect(url).toHaveBeenCalledOnce();vi.runAllTimers();expect(revoke).toHaveBeenCalledWith('blob:current');
  lifetime.abort();recorder.toggle(true);recorder.save();expect(WorkerDouble.made).toHaveLength(1);expect(current.terminate).toHaveBeenCalledOnce();}
 finally{lifetime.abort();vi.useRealTimers();}
});
it('does not remove a newer event hook when ending its own still-active recording',()=>{
 const firstLife=new AbortController(),first=new Recorder(firstLife.signal,vi.fn());first.toggle(true);const secondLife=new AbortController(),second=new Recorder(secondLife.signal,vi.fn()),current=WorkerDouble.made[1]!;
 try{expect(second.active).toBe(true);firstLife.abort();events.record?.('second-session');expect(current.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({event:'second-session'}));}
 finally{firstLife.abort();secondLife.abort();}
});
