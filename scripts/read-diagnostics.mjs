import {readFileSync} from 'node:fs';
const file=JSON.parse(readFileSync(process.argv[2],'utf8'));
if(file.version!==1)throw new Error('Expected diagnostics v1');
const {entries,fields,causes}=file;
let count=0,total=0,slow=0,detail=0,cost=0;
const byKm=new Map(),why=new Map(),gaps=[],minutes=new Map(),marks=[],errors=[];
const add=(map,key)=>map.set(key,(map.get(key)??0)+1);
for(const e of entries){
  if(e.event==='mark')marks.push([new Date(e.at).toISOString(),e.metres/1000,'km',(e.rows?.length??0)/fields.length,'frames',e.image?'with picture':'without picture'].join(' '));
  if(['error','warning','fatal','rejection','device-lost','failed','pause'].includes(e.event))errors.push([e.at,e.event,e.value]);
  if(!e.summary)continue;
  const s=e.summary;
  total+=s.total;count+=s.count;
  const min=Math.floor((s.at-entries[0].at)/60000);
  const a=minutes.get(min)??{n:0,total:0,heap:0};
  a.n+=s.count;a.total+=s.total;a.heap=s.heap;minutes.set(min,a);
  for(const [,m,,cause] of s.stalls){slow++;add(byKm,Math.floor(m/1000));add(why,causes[cause]);}
  if(e.rows)for(let i=0;i<e.rows.length;i+=fields.length){
    if(e.rows[i+1])gaps.push(e.rows[i+1]);detail++;cost+=e.rows[i+22];
  }
}
const top=map=>Array.from(map).sort((a,b)=>b[1]-a[1]).slice(0,6);
gaps.sort((a,b)=>a-b);
const p=q=>gaps[Math.ceil(gaps.length*q)-1]?.toFixed(2)??'unavailable';
console.log(count,'intervals, mean ms',count?(total/count).toFixed(2):'unavailable','over 20 ms',slow);
console.log('Recent p99 / p99.9 ms',p(.99),p(.999),'mean sampler ms',detail?(cost/detail).toFixed(4):'unavailable');
console.log('Worst km by stall count',top(byKm),'Likely causes',top(why));
console.log('Minute, mean ms, last JS heap MB');
for(const [m,a] of minutes)if(a.n)console.log(m,(a.total/a.n).toFixed(2),a.heap.toFixed(1));
console.log('Failures, warnings and pauses',errors.slice(-10),'Marks',marks);
if(file.truncated)console.log('Older data omitted at size limit.');
