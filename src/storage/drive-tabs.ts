/** Which tabs have a drive under way. A tab holds a shared Web Lock for as long as it does; the browser drops it with the tab. */
const LOCK = 'transcanada-race:drive';
interface Locks { request(name: string, options: { mode: 'shared' }, held: () => Promise<void>): Promise<unknown>; query(): Promise<{ held?: ReadonlyArray<{ name?: string }> }> }
const locks = (): Locks | undefined => typeof navigator === 'undefined' ? undefined : (navigator as unknown as { locks?: Locks }).locks;

export class DriveTab {
  private release: (() => void) | null = null;
  private asked = false;
  /** Says whether this tab has a drive under way. Does nothing where the browser has no Web Locks. */
  set(driving: boolean): void {
    if (driving === this.asked) return;
    this.asked = driving;
    if (!driving) { this.release?.(); this.release = null; return; }
    void locks()?.request(LOCK, { mode: 'shared' }, () => new Promise<void>(resolve => {
      // Given back before the browser had granted it.
      if (!this.asked) { resolve(); return; }
      this.release?.(); this.release = resolve;
    })).catch(() => undefined);
  }
  /** Another tab has a drive under way. False where the browser cannot tell. */
  async another(): Promise<boolean> {
    try {
      const held = (await locks()?.query())?.held ?? [];
      return held.filter(lock => lock.name === LOCK).length > (this.release ? 1 : 0);
    } catch { return false; }
  }
}
