/** Which tabs have a drive under way. A tab holds a shared Web Lock for as long as it does; the browser drops it with the tab. */
const LOCK = 'transcanada-race:drive';
const QUERY_MS=1500;
interface LockSnapshot{held?:ReadonlyArray<{name?:string}>}
interface Locks { request(name: string, options: { mode: 'shared'; signal?: AbortSignal }, held: () => Promise<void>): Promise<unknown>; query(): Promise<LockSnapshot> }
const locks = (): Locks | undefined => typeof navigator === 'undefined' ? undefined : (navigator as unknown as { locks?: Locks }).locks;

export class DriveTab {
  private release: (() => void) | null = null;
  private asked = false;
  private pending: AbortController|null = null;
  private querying:Promise<LockSnapshot|null>|null=null;
  /** Says whether this tab has a drive under way. Does nothing where the browser has no Web Locks. */
  set(driving: boolean): void {
    if (driving === this.asked) return;
    this.asked = driving;
    if (!driving) { const pending=this.pending;this.pending=null;pending?.abort();this.release?.();this.release=null;return; }
    const request=new AbortController();this.pending=request;
    const retired=()=>{if(this.pending===request)this.pending=null;};
    try {
      const service=locks();if(!service){retired();return;}
      void service.request(LOCK, { mode: 'shared',signal:request.signal }, () => new Promise<void>(resolve => {
        // A late grant cannot hold the lock on behalf of a different drive.
        if (!this.asked||this.pending!==request||request.signal.aborted) { resolve();return; }
        this.pending=null;this.release?.();this.release=resolve;
      })).catch(() => undefined).finally(retired);
    }catch{retired();} // Advisory only, including partially implemented Web Locks.

  }
  /** Another tab has a drive under way. False where the browser cannot tell. */
  async another(signal?:AbortSignal): Promise<boolean> {
    if(signal?.aborted)return false;
    let timer:ReturnType<typeof setTimeout>|undefined,cancel=()=>{};
    try {
      // query() cannot be aborted. Share one outstanding native request and bound each advisory caller independently.
      if(!this.querying){
        const service=locks();if(!service)return false;
        const query=service.query().catch(()=>null);this.querying=query;
        void query.then(()=>{if(this.querying===query)this.querying=null;});
      }
      const stop=new Promise<null>(resolve=>{cancel=()=>resolve(null);timer=setTimeout(cancel,QUERY_MS);signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();});
      const snapshot=await Promise.race([this.querying,stop]);if(signal?.aborted)return false;
      const held=snapshot?.held??[];
      return held.filter(lock => lock.name === LOCK).length > (this.release ? 1 : 0);
    }catch{return false;}finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
  }
}
