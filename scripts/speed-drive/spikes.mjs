// node spikes.mjs profile out.json [n] : what the worst gaps were made of (excess over the usual share)
import fs from 'fs';const [,,f,o,n=10]=process.argv;const p=JSON.parse(fs.readFileSync(f)),{F,EV,start}=JSON.parse(fs.readFileSync(o));const by=new Map(p.nodes.map(n=>[n.id,n])),par=new Map();p.nodes.forEach(n=>n.children?.forEach(c=>par.set(c,n.id)));
// profile clock (us) to performance.now: startTime is monotonic us; align with first frame through performance.timeOrigin difference stored
const off=JSON.parse(fs.readFileSync(o)).off;let t=p.startTime/1000-off;const S=p.samples.map((id,i)=>{t+=p.timeDeltas[i]/1000;return [t,id,p.timeDeltas[i]/1000];});
const key=c=>(c.functionName||'()')+(c.url.startsWith('node')||!c.url?'':':'+c.lineNumber);
const inc=(a,b)=>{const m={};for(const [t,id,d] of S){if(t<a||t>b)continue;const seen=new Set();let q=id;while(q){seen.add(key(by.get(q).callFrame));q=par.get(q);}for(const k of seen)m[k]=(m[k]||0)+d;}return m;};
const T0=F[0].at,T1=F.at(-1).at,all=inc(T0,T1),fr=F.length;for(const k in all)all[k]/=fr;
const worst=F.map((f,i)=>({i,gap:f.gap,at:f.at})).sort((a,b)=>b.gap-a.gap).slice(0,+n);
for(const w of worst){const a=w.at-w.gap,b=w.at,m=inc(a,b);const x=Object.entries(m).map(([k,v])=>[k,v-(all[k]??0)]).filter(e=>e[1]>w.gap*.12).sort((x,y)=>y[1]-x[1]);
 console.log(`\n#${w.i} at ${((a-start)/1000).toFixed(2)}s gap ${w.gap.toFixed(0)} ms | `+EV.filter(e=>e[0]>=a-1&&e[0]<=b).map(e=>e[1]+' '+String(e[2]).slice(0,60)).join('; '));console.log(x.slice(0,26).map(([k,v])=>v.toFixed(0)+' '+k).join(', '));}
