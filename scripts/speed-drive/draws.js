/* eslint-disable */
// Run by drive.mjs (js=...) with game, r (its renderer) and log: ten frames, drawing calls by mesh and material.
const c={},pass={};const sc=r.scene,eng=r.engine;
const od=eng.drawElementsType.bind(eng),oa=eng.drawArraysType.bind(eng);const hook=o=>(...a)=>{const m=globalThis.__mesh,k=(m?.name??'?').replace(/[-:\d.,/]+/g,'#').slice(0,44)+' | '+(m?.material?.name??'').replace(/[-\d]+/g,'#').slice(0,30);const ps=eng.currentRenderPassId;(c[k]??={n:0,t:0});c[k].n++;c[k].t+=a[2]*(a[3]||1)/3;pass[ps]=(pass[ps]??0)+1;return o(...a);};
eng.drawElementsType=hook(od);eng.drawArraysType=hook(oa);const N=10;const df=r.drawFrame;let n=0;await new Promise(q=>{r.drawFrame=(...a)=>{df.apply(r,a);if(++n===N)q();};});r.drawFrame=df;eng.drawElementsType=od;eng.drawArraysType=oa;
const E=Object.entries(c).sort((a,b)=>b[1].n-a[1].n);log('draws a frame',(E.reduce((s,[,v])=>s+v.n,0)/N).toFixed(0),'ktris',(E.reduce((s,[,v])=>s+v.t,0)/N/1000).toFixed(0),'meshes',sc.meshes.length,'active',sc.getActiveMeshes().length,'materials',sc.materials.length,'passes',JSON.stringify(pass));log(E.slice(0,70).map(([k,v])=>(v.n/N).toFixed(1)+' '+(v.t/N/1000).toFixed(1)+'k '+k).join('\n'));
