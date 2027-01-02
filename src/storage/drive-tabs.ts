/** Which tabs have a drive under way. A tab holds a shared Web Lock for as long as it does; the browser drops it with the tab. */
const LOCK = 'transcanada-race:drive';
interface Locks { request(name: string, options: { mode: 'shared'; signal?: AbortSignal }, held: () => Promise<void>): Promise<unknown>; query(): Promise<{ held?: ReadonlyArray<{ name?: string }> }> }
const locks = (): Locks | undefined => typeof navigator === 'undefined' ? undefined : (navigator as unknown as { locks?: Locks }).locks;

export class DriveTab {
  private release: (() => void) | null = null;
  private asked = false;
  private pending: AbortController|null = null;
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
  async another(): Promise<boolean> {
    try {
      const held = (await locks()?.query())?.held ?? [];
      return held.filter(lock => lock.name === LOCK).length > (this.release ? 1 : 0);
    } catch { return false; }
  }
}
