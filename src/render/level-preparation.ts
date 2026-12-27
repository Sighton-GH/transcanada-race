/** A single queue for neighbour and urgent model preparation. */
export class LevelPreparation {
 private ready=new Set<number>()
 private waiting:number[]=[]
 private retryAt=new Map<number,number>()
 private busy=-1
 private stopped=false
 constructor(private readonly prepare:(level:number)=>Promise<void>){}
 request(level:number,urgent=false){
  if(this.ready.has(level))return true
  if(this.stopped||performance.now()<(this.retryAt.get(level)??0))return false
  if(this.busy!==level&&!this.waiting.includes(level)){
   if(urgent)this.waiting.unshift(level)
   else this.waiting.push(level)
   this.pump()
  }
  return false
 }
 private pump(){
  if(this.stopped||this.busy!==-1||!this.waiting.length)return
  const next=this.busy=this.waiting.shift()!
  this.prepare(next).then(()=>this.ready.add(next),error=>{
   this.retryAt.set(next,performance.now()+15000)
   console.warn('Auto preparation failed, keeping current quality',error)
  }).finally(()=>{this.busy=-1;this.pump()})
 }
 stop(){this.stopped=true;this.waiting.length=0}
}
