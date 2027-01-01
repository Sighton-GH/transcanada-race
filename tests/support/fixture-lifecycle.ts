/** Test-owned asynchronous resources. An early assertion or timeout must not
 * skip cleanup, and a test that closes its own fixture must not close it twice. */
export class FixtureScope {
  private readonly pending = new Set<() => Promise<void>>();
  track(dispose: () => void | Promise<void>): () => Promise<void> {
    let closing:Promise<void>|undefined;
    const close=()=>{
      closing??=Promise.resolve().then(dispose).finally(()=>{this.pending.delete(close);});
      return closing;
    };
    this.pending.add(close);
    return close;
  }
  async close():Promise<void>{
    const outcomes=await Promise.allSettled([...this.pending].map(close=>close()));
    const errors=outcomes.flatMap(r=>r.status==='rejected'?[r.reason]:[]);
    if(errors.length)throw new AggregateError(errors,'Failed to dispose test fixtures');
  }
}
