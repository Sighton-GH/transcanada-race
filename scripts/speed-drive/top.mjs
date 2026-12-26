// node top.mjs profile [n] [root function filter] : self and inclusive time
import fs from 'fs';const [,,f,n=30,under]=process.argv;const p=JSON.parse(fs.readFileSync(f));const by=new Map(p.nodes.map(n=>[n.id,n])),par=new Map();p.nodes.forEach(n=>n.children?.forEach(c=>par.set(c,n.id)));
const self={},inc={};let tot=0;const key=c=>(c.functionName||'()')+(c.url.startsWith('node')||!c.url?'':':'+c.lineNumber);
p.samples.forEach((id,i)=>{const d=p.timeDeltas[i]/1000;let q=id;const seen=new Set();let ok=!under;while(q){const c=by.get(q).callFrame;seen.add(key(c));if(under&&c.functionName===under)ok=true;q=par.get(q);}if(!ok)return;tot+=d;const k=key(by.get(id).callFrame);self[k]=(self[k]||0)+d;for(const k of seen)inc[k]=(inc[k]||0)+d;});
const pr=o=>Object.entries(o).sort((a,b)=>b[1]-a[1]).slice(0,+n).map(([k,v])=>(v/tot*100).toFixed(1).padStart(5)+'% '+k);const a=pr(self),b=pr(inc);console.log('total ms',tot.toFixed(0));a.forEach((x,i)=>console.log(x.padEnd(55),b[i]));
