type Job={source:string;flip:boolean;resolve:(bytes:ArrayBuffer|null)=>void}
const jobs:Job[]=[]
let worker:Worker|null=null,active=false,timer:ReturnType<typeof setTimeout>|undefined
function release(){
 worker?.terminate()
 worker=null
}
function pump(){
 if(active)return
 clearTimeout(timer)
 const job=jobs.shift()
 if(!job){timer=setTimeout(release,3000);return}
 active=true
 let settled=false
 function finish(data:ArrayBuffer|null){
  if(settled)return
  settled=true
  clearTimeout(timer)
  if(!data)release()
  active=false
  job!.resolve(data)
  queueMicrotask(pump)
 }
 try{
  worker??=new Worker('/art/ktx2/encoder/pack-worker.js')
  worker.onmessage=e=>finish(e.data instanceof ArrayBuffer?e.data:null)
  worker.onmessageerror=worker.onerror=()=>finish(null)
  timer=setTimeout(()=>finish(null),30000)
  worker.postMessage({source:job.source,flip:job.flip})
 }catch{finish(null)}
}
export function encodeArt(source:string,flip:boolean){
 return new Promise<ArrayBuffer|null>(resolve=>{jobs.push({source,flip,resolve});pump()})
}
