type Listener=(data:ArrayBuffer|null)=>void
type Job={source:string;flip:boolean;listeners:Set<Listener>;cancel?:()=>void}
const jobs:Job[]=[]
let worker:Worker|null=null,active:Job|undefined,timer:ReturnType<typeof setTimeout>|undefined
function release(){
 worker?.terminate()
 worker=null
}
function pump(){
 if(active)return
 clearTimeout(timer)
 const job=jobs.shift()
 if(!job){timer=setTimeout(release,3000);return}
 active=job
 const finish=(data:ArrayBuffer|null)=>{
  if(active!==job)return
  clearTimeout(timer)
  // Recycle a heap grown for a large map immediately.
  if(!data||data.byteLength>=4194304)release()
  active=undefined
  for(const listener of job.listeners){
   job.listeners.delete(listener)
   // A decoder may transfer ownership. Only the last consumer gets the original.
   try{listener(data&&job.listeners.size?data.slice(0):data)}catch{listener(null)}
  }
  queueMicrotask(pump)
 }
 job.cancel=()=>finish(null)
 try{
  worker??=new Worker('/art/ktx2/encoder/pack-worker.js')
  worker.onmessage=e=>finish(e.data instanceof ArrayBuffer?e.data:null)
  worker.onmessageerror=worker.onerror=()=>finish(null)
  timer=setTimeout(()=>finish(null),30000)
  worker.postMessage({source:job.source,flip:job.flip})
 }catch{finish(null)}
}
export function encodeArt(source:string,flip:boolean,signal?:AbortSignal){
 return new Promise<ArrayBuffer|null>(resolve=>{
  if(signal?.aborted){resolve(null);return}
  const matches=(j:Job)=>j.source===source&&j.flip===flip
  let job=active&&matches(active)?active:jobs.find(matches)
  if(!job){
   if(jobs.length>=64){resolve(null);return}
   job={source,flip,listeners:new Set()}
   jobs.push(job)
  }
  const entry=job
  if(entry.listeners.size>=4){resolve(null);return}
  function done(data:ArrayBuffer|null){
   signal?.removeEventListener('abort',abort)
   resolve(data)
  }
  function abort(){
   entry.listeners.delete(done)
   done(null)
   if(entry.listeners.size)return
   if(active===entry)entry.cancel?.()
   else{
    const i=jobs.indexOf(entry)
    if(i>=0)jobs.splice(i,1)
   }
  }
  entry.listeners.add(done)
  signal?.addEventListener('abort',abort,{once:true})
  pump()
 })
}
