/* eslint-disable */
// The real game in real time, no browser. node drive.mjs <build dir> km=300 s=60 quality=Extreme api=webgpu|webgl2 season= hour= weather= traffic=1 view=watch|chase|cockpit prof=file out=file
import { shaderGuard } from './shader-guard.mjs';
process.on('unhandledRejection',e=>console.error('REJ',e?.stack??e));
import {Worker as NW} from 'node:worker_threads';import {pathToFileURL} from 'node:url';import {writeFileSync,existsSync,readFileSync} from 'node:fs';import {readFile} from 'node:fs/promises';import {join,resolve} from 'node:path';import inspector from 'node:inspector';import {PerformanceObserver} from 'node:perf_hooks';
const dir=resolve(process.argv[2]),arg=Object.fromEntries(process.argv.slice(3).map(a=>a.split('=')));
const HZ=Number(arg.hz??75),api=arg.api??'webgpu',quality=arg.quality??'Extreme';
const env=await import('./env.mjs');await import('./card.mjs');
{const LEGS=JSON.parse(readFileSync(env.ROOT+'/tools/legs/highway-1-legs.json','utf8')).legs.map(l=>({prefix:l.servedAt,folder:l.world})).sort((a,b)=>b.prefix.length-a.prefix.length);
globalThis.fetch=async(u,o)=>{const p=String(u?.url??u).replace(/^https?:\/\/[^/]+/,'').split('?')[0];let f=null;if(p.startsWith('/world/')){const m=LEGS.find(l=>p.startsWith(l.prefix));if(m)f=join(env.ROOT,m.folder,p.slice(m.prefix.length));}if(!f||!existsSync(f))f=join(env.ROOT,'public',p);if(!existsSync(f))return new Response('',{status:404});return new Response(await readFile(f));};}
const workers=[];
let mapSquares=0;if(!arg.noworker)globalThis.Worker=class{constructor(u,o){const f=dir+(o.name==='land'?'/land.mjs':o.name==='map'?'/map.mjs':'/tile.mjs');this.w=new NW(new URL('./worker.mjs',import.meta.url),{workerData:{root:env.ROOT,file:pathToFileURL(f).href},name:o.name});workers.push(this.w);this.w.on('message',d=>{if(d?.picture)d.picture.close=()=>{};if(o.name==='map')mapSquares++;this.onmessage?.({data:d});});this.w.on('error',e=>{console.error('worker',e);this.onerror?.({message:String(e)});});}postMessage(m,t){this.w.postMessage(m,Array.isArray(t)?t:t?.transfer);}terminate(){void this.w.terminate();}};
Object.defineProperty(navigator,'hardwareConcurrency',{value:28,configurable:true});Object.defineProperty(navigator,'deviceMemory',{value:8,configurable:true});
Object.defineProperty(document,'visibilityState',{value:'visible',configurable:true});Object.defineProperty(document,'hidden',{value:false,configurable:true});document.hasFocus=()=>true;
// A display: callbacks on a fixed beat, late if the page is busy.
const now=()=>performance.now();const beat=1000/HZ;let id=0,queue=new Map(),armed=false,lastDue=0,lastAt=now();const F=[];let rec=false,cur=null;
const arm=()=>{if(armed)return;armed=true;const t=now(),due=Math.max(Math.floor(t/beat+1)*beat,lastDue+beat);lastDue=due;const go=()=>{const n=now();if(n<due-.3){n<due-2?setTimeout(go,due-n-1.5):setImmediate(go);return;}armed=false;const q=queue;queue=new Map();const t0=now();cur={at:t0,gap:t0-lastAt,late:t0-due,ev:[]};for(const f of q.values()){try{f(t0);}catch(e){console.error('raf',e);}}cur.ms=now()-t0;if(rec)F.push(cur);lastAt=t0;};setImmediate(go);};
globalThis.requestAnimationFrame=f=>{queue.set(++id,f);arm();return id;};globalThis.cancelAnimationFrame=i=>{queue.delete(i);};
let shaderCheck;
const EV=[],ev=(k,d)=>{shaderCheck?.record(k,d);if(rec)EV.push([now(),k,d]);};
new PerformanceObserver(l=>{for(const e of l.getEntries())if(rec)EV.push([e.startTime,'gc'+e.detail.kind,+e.duration.toFixed(1)]);}).observe({entryTypes:['gc']});
// Graphics objects: what is made mid-drive, and how much of it is held.
let bundles=0;const mem={buf:0,tex:0,bufs:0,texs:0};const up={bytes:0,tex:0};
const BPP={rgba8unorm:4,'rgba8unorm-srgb':4,bgra8unorm:4,'bgra8unorm-srgb':4,rgba16float:8,rgba32float:16,r8unorm:1,rg8unorm:2,r32float:4,depth32float:4,'depth24plus-stencil8':4,'depth32float-stencil8':8,depth24plus:4,rg11b10ufloat:4,r16float:2,rg16float:4,'bc7-rgba-unorm':1,'bc1-rgba-unorm':.5};
globalThis.__gpuHook=dev=>{
 const wrap=(k,f)=>{const o=dev[k].bind(dev);dev[k]=(...a)=>{const t=now(),r=o(...a);f(a[0],r,now()-t);return r;};};
 wrap('createBuffer',(d,r)=>{mem.buf+=d.size;mem.bufs++;const x=r.destroy.bind(r);let g=false;r.destroy=()=>{if(!g){g=true;mem.buf-=d.size;mem.bufs--;}x();};if(d.size>4e6)ev('bigbuffer',d.size);});
 wrap('createTexture',(d,r)=>{const s=d.size,w=s.width??s[0],h=s.height??s[1]??1,l=s.depthOrArrayLayers??s[2]??1,b=w*h*l*(BPP[d.format]??4)*(d.sampleCount??1)*(d.mipLevelCount>1?1.33:1);mem.tex+=b;mem.texs++;const x=r.destroy.bind(r);let g=false;r.destroy=()=>{if(!g){g=true;mem.tex-=b;mem.texs--;}x();};ev('texture',`${w}x${h}x${l} ${d.format} ${d.label??''}`);});
 wrap('createRenderPipeline',(d,r,ms)=>ev('pipeline',`MESH ${globalThis.__mesh?.name} MAT ${globalThis.__mesh?.material?.name} pass ${globalThis.game?.renderer?.scene?.getEngine().currentRenderPassId} `+`${(d.label??'').replace(/RenderPipeline_|depth32float_/g,'')} ${d.vertex?.module?.__n??''}|${d.fragment?.module?.__n??''} ${d.fragment?.targets?.map(t=>t?.format+(t?.blend?'+b':'')).join(',')??'depth'} x${d.multisample?.count??1} ${d.primitive?.topology}/${d.primitive?.cullMode} ${d.depthStencil?.depthCompare} bias${d.depthStencil?.depthBias??0}`));
 wrap('createRenderBundleEncoder',()=>{if(rec)bundles++;});
 wrap('createRenderPipelineAsync',(d)=>ev('pipelineAsync',`MESH ${globalThis.__mesh?.name} MAT ${globalThis.__mesh?.material?.name} ${d.label}`));
 wrap('createShaderModule',(d,r,ms)=>{const c=d.code,n=(c.match(/#define (?:SHADER_NAME|SHADERNAME) ?([^\n]*)/)??c.match(/\/\/ ?#?name:? ?(.*)/i)??[])[1]??'';r.__n=n+c.length;ev('shader',`MESH ${globalThis.__mesh?.name} ${n} len${c.length}`);});
 const q=dev.queue;for(const k of ['writeBuffer','writeTexture']){const o=q[k].bind(q);q[k]=(...a)=>{const d=a[k==='writeBuffer'?2:1],n=k==='writeBuffer'?(a[4]??d.byteLength):d.byteLength;up.bytes+=n;if(cur)cur.up=(cur.up??0)+n;return o(...a);};}
};
if(api==='webgpu'){const rq=navigator.gpu.requestAdapter;navigator.gpu.requestAdapter=async o=>{const a=await rq(o);const rd=a.requestDevice.bind(a);a.requestDevice=async d=>{const v=await rd(d);__gpuHook(v);return v;};return a;};}
localStorage.setItem('transcanada-race:settings:v1',JSON.stringify({version:1,quality,targetFps:0,api,muted:true,...JSON.parse(arg.settings??'{}')}));
const log=console.log;console.log=()=>{};console.info=()=>{};{const seen=new Set();for(const k of ['warn','error']){console[k]=(...a)=>{const s=a.map(x=>x?.stack??x?.message??String(x)).join(' ').slice(0,900);if(!seen.has(s)&&seen.size<40){seen.add(s);log('!!',s);}};}}
let seed=1;Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const S=await import(pathToFileURL(dir+'/seed.mjs').href),{TransCanadaGame}=await import(pathToFileURL(dir+'/game.mjs').href);
const T0=now(),game=new TransCanadaGame();globalThis.game=game;await game.initialize();const r=game.renderer;log('init',Math.round(now()-T0),r.api,r.fallbackReason,r.engine.getRenderWidth(),r.engine.getRenderHeight());
game.store={save:async()=>{},load:async()=>null,changedElsewhere:async()=>false,close(){}};
const s={km:Number(arg.km??300),hour:Number(arg.hour??11),season:arg.season??'summer',weather:arg.weather??'clear',traffic:arg.traffic!=='0'};
const route=game.route,quat=(a,b)=>({x:a.w*b.x+a.x*b.w+a.y*b.z-a.z*b.y,y:a.w*b.y-a.x*b.z+a.y*b.w+a.z*b.x,z:a.w*b.z+a.x*b.y-a.y*b.x+a.z*b.w,w:a.w*b.w-a.x*b.x-a.y*b.y-a.z*b.z});
function save(){const def=S.getVehicleDefinition(arg.car??'atlas-v16'),at=s.km*1000,p=route.sample(at),lane=Math.min(2.2,p.width*.23);
 const v=S.createVehicleState(def,{x:p.x+Math.cos(p.heading)*lane,y:p.y+S.ROAD_SURFACE_RISE_M+.05+def.cogHeightM,z:p.z-Math.sin(p.heading)*lane});v.heading=p.heading;const {rotation}=S.localVerticalAt(route.frame,v.position),pitch=Math.atan(p.grade);v.rotation=quat(quat(rotation,{x:0,y:Math.sin(v.heading/2),z:0,w:Math.cos(v.heading/2)}),{x:Math.sin(-pitch/2),y:0,z:0,w:Math.cos(pitch/2)});
 const month={spring:4,summer:7,autumn:10,winter:1}[s.season]??12,startUtcMs=Date.UTC(2026,month-1,15,0)+(s.hour+7)*3600e3,c=S.createCampaign({carId:def.id,vehicleIds:S.VEHICLES.map(v=>v.id),mode:arg.mode??'free-drive',seed:0xaca2026,season:s.season==='christmas'?'winter':s.season,startUtcMs,initialWeather:s.weather,canonicalChainageOffsetM:route.data.nationalChainageOffsetMetres??0});
 if(s.season==='christmas')c.scenery='christmas';if(!s.traffic)c.traffic.density=0;const every=c.nextCheckpointM||10000;Object.assign(c,{paused:true,elapsedS:40,worldUtcMs:startUtcMs+40000,progressM:at,validatedProgressM:at,datasetId:route.id,routeHash:game.manifest.route.sha256,checkpointM:Math.floor(at/every)*every,nextCheckpointM:(Math.floor(at/every)+1)*every});
 return S.encodeSave({schemaVersion:1,releaseId:'development-v0.1',datasetId:route.id,routeHash:game.manifest.route.sha256,campaign:c,vehicle:v,globalPosition:route.frame.toGlobal(v.position),settingsRef:'settings:v1',runtime:{performanceMode:false,camera:'chase'}});}
const wait=ms=>new Promise(q=>setTimeout(q,ms));
const t1=now();const snap=await game.decodeSaveFile(await save());await game.restore(snap);log('restore',Math.round(now()-t1),game.mode,'paused',game.campaign.paused);
if(game.campaign.paused||game.mode!=='driving')await game.resume(Promise.resolve(true),true);log('driving',Math.round(now()-t1),game.mode,game.campaign.paused);
if(arg.shaders==='1'){
 if(api!=='webgpu')throw new Error('The shader guard needs the WebGPU hooks');
 shaderCheck=shaderGuard();
}
if(arg.view!=='chase'||arg.auto==='1')await game.setAutopilot(true);if(arg.view==='cockpit')await game.action('camera');
await wait(Number(arg.warm??6)*1000);
const off=Number(process.hrtime.bigint())/1e6-performance.now();if(arg.js){const A=Object.getPrototypeOf(async function(){}).constructor;await new A('game','r','log',readFileSync(arg.js,'utf8'))(game,r,log);}
let ses;if(arg.prof){ses=new inspector.Session();ses.connect();await new Promise(q=>ses.post('Profiler.enable',q));await new Promise(q=>ses.post('Profiler.setSamplingInterval',{interval:300},q));await new Promise(q=>ses.post('Profiler.start',q));}
const W={step:0,steps:0,upd:0,draw:0,hud:0,n:0};{const w=(o,k,f)=>{const g=o[k].bind(o);o[k]=(...a)=>{const t=now();try{return g(...a);}finally{if(rec)f(now()-t);}};};
 w(game.clock,'step',d=>{W.step+=d;W.steps++;});w(r,'applyVisualUpdates',d=>{W.upd+=d;});w(r,'drawFrame',d=>{W.draw+=d;W.n++;});w(game.ui,'hudUpdate',d=>{W.hud+=d;});}
const check=arg.check==='1'?(await import('./check.mjs')).checkDrive(game,S):null;
rec=true;const start=now(),secs=Number(arg.s??60),mark=now();const road=[];
for(let i=0;i<secs;i++){await wait(1000);if(game.mode!=='driving'){log('STOPPED',game.mode,game.pauseReason,JSON.stringify(game.clock.lastStall),JSON.stringify(game.stallContext));break;}const d=game.streamingPilot?.diagnostics?.(game.campaign.progressM);
 // Road drawn ahead of the car.
 let end=0;try{const P=game.campaign.progressM;for(let a=0;a<12000;a+=100){if(!game.streamingPilot.hasInstalledCollision({startChainage:P+a,endChainage:P+a+50,...{}}))break;end=a+100;}}catch{end=-1;}
 road.push([+(game.campaign.progressM/1000).toFixed(2),Math.round(game.vehicle.speedMps*3.6),end,d?.ids?.length??0,Math.round(mem.buf/1e6),Math.round(mem.tex/1e6),Math.round(process.memoryUsage().heapUsed/1e6),r.npc.size]);
 if(arg.cam&&i%Number(arg.cam)===2){const a=now(),st=game.clock.totalSteps;await game.action('camera');ev('camera',`${game.renderer.cameraMode} action ${(now()-a).toFixed(0)}ms steps ${game.clock.totalSteps-st}`);}
}
rec=false;let profile;if(ses){profile=await new Promise(q=>ses.post('Profiler.stop',(e,x)=>q(x.profile)));writeFileSync(arg.prof,JSON.stringify(profile));}
const ms=F.map(f=>f.ms).sort((a,b)=>a-b),gap=F.map(f=>f.gap).sort((a,b)=>a-b),q=(a,p)=>a[Math.min(a.length-1,Math.floor(a.length*p))]?.toFixed(1);
log(JSON.stringify({quality,api,km:s.km,frames:F.length,secs:((now()-start)/1000).toFixed(0),script:{p50:q(ms,.5),p95:q(ms,.95),p99:q(ms,.99),max:q(ms,1)},gap:{p50:q(gap,.5),p95:q(gap,.95),p99:q(gap,.99),max:q(gap,1)},over25:gap.filter(x=>x>25).length,over50:gap.filter(x=>x>50).length,over100:gap.filter(x=>x>100).length,dropped:game.clock.hitches+'/'+Math.round(game.clock.droppedMs)+'ms',rate:game.simulationRate.diagnostics().drive.toFixed(3),level:r.adaptive?.tier}));
log('draws recorded anew',(bundles/Math.max(1,W.n)).toFixed(1),'a picture');
if(arg.check==='1'&&api==='webgpu'&&bundles/Math.max(1,W.n)>12)throw new Error('Too many draws are recorded anew in every picture (src/render/keep-bundles.ts)');
const kinds={};for(const [,k] of EV)kinds[k]=(kinds[k]??0)+1;log(`step ${(W.step/W.steps).toFixed(2)} ms x${(W.steps/W.n).toFixed(2)} a frame, update ${(W.upd/W.n).toFixed(2)}, draw ${(W.draw/W.n).toFixed(2)}, hud ${(W.hud/W.n).toFixed(2)}, all at 75 Hz ${(W.step/W.steps*1.6+(W.upd+W.draw+W.hud)/W.n).toFixed(1)} ms`);log('events',JSON.stringify(kinds),'map squares',mapSquares);
log('road km,kmh,ahead,tiles,bufMB,texMB,heapMB,cars');log(road.filter((_,i)=>i%Math.max(1,Math.round(secs/12))===0).map(x=>x.join(' ')).join('\n'),'\nleast ahead',Math.min(...road.map(x=>x[2])));
if(arg.out)writeFileSync(arg.out,JSON.stringify({F,EV,road,start,mark,off}));
if(arg.list)log(EV.filter(e=>new RegExp(arg.list).test(e[1])).map(e=>((e[0]-start)/1000).toFixed(2)+' '+e[1]+' '+e[2]).join('\n'));
if(check)log('work check',check(EV));
if(arg.work){
 const {countFrames}=await import('./work.mjs');
 const counts=await countFrames(game,Number(arg.work));
 log('WORK '+JSON.stringify(counts));
}
if(shaderCheck){shaderCheck.verify(F.length,road.length,secs);log('shader check passed',s,quality);}
process.exit(0);
