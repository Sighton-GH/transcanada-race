/** Prioritize the two immediate neighbours. Never request a richer tier than
 * the device ceiling or a shadow allocation larger than the hardware limit. */
export function rehearsalOrder(start:number,ceiling:number,profiles:readonly {shadows:number}[],maxTexture:number){
 const order:number[]=[]
 for(let offset=1;offset<profiles.length;offset++){
  for(const i of [start+offset,start-offset]){
   if(i>=ceiling&&i<profiles.length&&profiles[i]!.shadows<=maxTexture)order.push(i)
  }
 }
 return order
}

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
  const queued=this.waiting.indexOf(level)
  if(urgent&&queued>0){this.waiting.splice(queued,1);this.waiting.unshift(level)}
  if(this.busy!==level&&queued<0){
   if(urgent)this.waiting.unshift(level)
   else this.waiting.push(level)
   this.pump()
  }
  return false
 }
 private pump(){
  if(this.stopped||this.busy!==-1||!this.waiting.length)return
  const next=this.busy=this.waiting.shift()!
  let work:Promise<void>
  try{work=this.prepare(next)}catch(error){work=Promise.reject(error)}
  work.then(()=>{if(!this.stopped){this.retryAt.delete(next);this.ready.add(next)}},error=>{
   if(this.stopped)return
   this.retryAt.set(next,performance.now()+15000)
   console.warn('Auto preparation failed, keeping current quality',error)
  }).finally(()=>{this.busy=-1;this.pump()})
 }
 stop(){this.stopped=true;this.waiting.length=0}
}
