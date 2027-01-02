// @vitest-environment happy-dom
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {Recorder} from '../src/diagnostics/recorder';
import {events} from '../src/diagnostics/events';
class WorkerDouble {
 static made:WorkerDouble[]=[];static failOpening=false;
 onmessage:((event:MessageEvent)=>void)|null=null;onerror:((event:ErrorEvent)=>void)|null=null;
 postMessage=vi.fn();terminate=vi.fn();
 constructor(){WorkerDouble.made.push(this);if(WorkerDouble.failOpening)this.postMessage.mockImplementationOnce(()=>{throw new Error('worker unavailable');});}
 error(){this.onerror?.(new ErrorEvent('error'));}
 answer(data:unknown){this.onmessage?.({data} as MessageEvent);}
}
beforeEach(()=>{localStorage.clear();WorkerDouble.made=[];WorkerDouble.failOpening=false;vi.stubGlobal('Worker',WorkerDouble);vi.stubGlobal('PerformanceObserver',undefined);vi.stubGlobal('devicePixelRatio',1);delete events.record;});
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
it('does not let a synchronous worker post failure escape the optional diagnostics event hook',()=>{
 const lifetime=new AbortController(),notify=vi.fn(),recorder=new Recorder(lifetime.signal,notify);
 try{recorder.toggle(true);const worker=WorkerDouble.made[0]!;worker.postMessage.mockImplementationOnce(()=>{throw new DOMException('worker unavailable','InvalidStateError');});
  expect(()=>events.record?.('driving-event')).not.toThrow();expect(recorder.active).toBe(false);expect(worker.terminate).toHaveBeenCalledOnce();expect(events.record).toBeUndefined();expect(notify).toHaveBeenCalledWith('Diagnostics worker unavailable.');
  recorder.toggle(true);expect(recorder.active).toBe(true);expect(WorkerDouble.made).toHaveLength(2);}
 finally{lifetime.abort();}
});
it('cannot turn a failed diagnostics export into a fatal game action while recording is off',()=>{
 const lifetime=new AbortController(),notify=vi.fn(),recorder=new Recorder(lifetime.signal,notify);
 try{recorder.toggle(true);const worker=WorkerDouble.made[0]!;recorder.toggle(false);worker.postMessage.mockImplementationOnce(()=>{throw new Error('worker stopped');});
  expect(()=>recorder.save()).not.toThrow();expect(worker.terminate).toHaveBeenCalledOnce();expect(notify).toHaveBeenCalledWith('Diagnostics worker unavailable.');
  recorder.save();expect(WorkerDouble.made[1]!.postMessage).toHaveBeenCalledWith('save');}
 finally{lifetime.abort();}
});

it('a failed first diagnostic event cannot leave a half-started recording or prevent a later explicit retry',()=>{
 const lifetime=new AbortController(),notify=vi.fn(),recorder=new Recorder(lifetime.signal,notify);WorkerDouble.failOpening=true;
 try{expect(()=>recorder.toggle(true)).not.toThrow();expect(recorder.active).toBe(false);expect(document.body.textContent).not.toContain('REC');expect(WorkerDouble.made[0]!.terminate).toHaveBeenCalledOnce();
  WorkerDouble.failOpening=false;recorder.toggle(true);expect(recorder.active).toBe(true);expect(WorkerDouble.made).toHaveLength(2);}
 finally{lifetime.abort();}
});
it('retires the shader timing observer when an attach diagnostic event fails mid-sample',()=>{
 const lifetime=new AbortController(),recorder=new Recorder(lifetime.signal,vi.fn());
 const shader={},engine={onBeforeShaderCompilationObservable:{add:vi.fn(()=>shader),remove:vi.fn()},getCaps:()=>({timerQuery:false})};
 const renderer={engine,api:'WebGL 2'} as unknown as Parameters<Recorder['sample']>[1];
 try{recorder.toggle(true);const worker=WorkerDouble.made[0]!;worker.postMessage.mockImplementationOnce(()=>{throw new Error('attach event unavailable');});
  expect(()=>recorder.sample({} as Parameters<Recorder['sample']>[0],renderer,{} as Parameters<Recorder['sample']>[2],0,{} as Parameters<Recorder['sample']>[4],60,'fixture')).not.toThrow();
  expect(engine.onBeforeShaderCompilationObservable.remove).toHaveBeenCalledExactlyOnceWith(shader);expect(recorder.active).toBe(false);expect(worker.terminate).toHaveBeenCalledOnce();}
 finally{lifetime.abort();}
});
it('does not silently export a new partial journal when flushing the requested recording failed',()=>{
 const lifetime=new AbortController(),recorder=new Recorder(lifetime.signal,vi.fn());
 try{recorder.toggle(true);const worker=WorkerDouble.made[0]!;Reflect.set(recorder,'used',25);worker.postMessage.mockImplementationOnce(()=>{throw new Error('buffer unavailable');});
  expect(()=>recorder.save()).not.toThrow();expect(WorkerDouble.made).toHaveLength(1);expect(worker.terminate).toHaveBeenCalledOnce();expect(worker.postMessage).not.toHaveBeenCalledWith('save');}
 finally{lifetime.abort();}
});
