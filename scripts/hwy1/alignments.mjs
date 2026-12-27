// Compile reviewed Highway 1 traversals into station corrections. Negative
// IDs run backwards on a two-way OSM way. Never bridge missing map data.
import {readFileSync, writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {geodesicDistance} from '../../src/world/geodesy.ts';
import {HIGHWAY_1_LEGS} from '../../src/race/generated/highway-1-legs.ts';
const read = file => JSON.parse(readFileSync(file,'utf8'));
const ways = new Map(JSON.parse(gunzipSync(readFileSync('tools/road-links/highway-1-roads.json.gz'))).ways.map(w=>[w.id,w]));
const legs = read('tools/legs/highway-1-legs.json').legs;
const mix = (a,b,t)=>a+(b-a)*t;
function interpolate(a,b,t) {
  return {...a, lat:mix(a.lat,b.lat,t),lon:mix(a.lon,b.lon,t)};
}
function measure(line) {
  line[0].s=0;
  for(let i=1;i<line.length;i++) line[i].s=line[i-1].s+geodesicDistance(line[i-1],line[i]);
  return line.at(-1).s;
}
function mapped(ids) {
  const line=[];
  for(const id of ids) {
    const {points,tags}=ways.get(Math.abs(id));
    if(id<0 && (tags.oneway==='yes'||tags.highway==='motorway')) throw Error('Wrong direction '+id);
    const coords=id<0?points.toReversed():points;
    for(const [i,[lat,lon]] of coords.entries()) {
      const p={lat,lon,id:Math.abs(id),structure:tags.bridge==='yes'?1:tags.tunnel && tags.tunnel!=='no'?2:0};
      if(!i && line.length && geodesicDistance(line.pop(),p)>.1) throw Error('Disconnected '+id);
      line.push(p);
    }
  }
  measure(line);
  return line;
}
// Closest point on an approach. Work in local metres, retaining WGS84
// distances for stationing. Endpoints need not coincide with OSM nodes.
function project(line,p) {
  let best=Infinity,s;
  const c=Math.cos(p.lat*Math.PI/180);
  for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i],x=(p.lon-a.lon)*c,y=p.lat-a.lat,u=(b.lon-a.lon)*c,v=b.lat-a.lat;
    const t=Math.max(0,Math.min(1,(x*u+y*v)/(u*u+v*v)));
    const d=Math.hypot(x-t*u,y-t*v);
    if(d<best){best=d;s=mix(a.s,b.s,t);}
  }
  return s;
}
function at(line,s) {
  let lo=0,hi=line.length-1;
  while(hi-lo>1){const m=(lo+hi)>>1;if(line[m].s<=s)lo=m;else hi=m;}
  const a=line[lo],b=line[hi];
  return interpolate(a,b,(s-a.s)/(b.s-a.s));
}
function blend(d,n) {
  const t=Math.min(1,d/n);
  return t*t*(3-2*t);
}
const patches={};
for(const [start,end,ids] of read('scripts/hwy1/alignments.json')){
  const {routeId,joinOffsetM}=HIGHWAY_1_LEGS.legs.findLast(l=>l.joinOffsetM<=start*1000);
  const root=legs.find(l=>l.routeId===routeId).world+'/';
  const {points}=read(root+read(root+'route-manifest.json').route.url.split('/').pop());
  const first=points.findIndex(p=>p.chainage>=start*1000-joinOffsetM);
  const last=points.findLastIndex(p=>p.chainage<=end*1000-joinOffsetM);
  const base=points.slice(first,last+1),from=base[0].chainage,to=base.at(-1).chainage,len=to-from;
  const line=mapped(ids),a=project(line,base[0]),b=project(line,base.at(-1));
  const finish=last===points.length-1;
  const curve=base.map(p=>{
    const d=p.chainage-from,q=at(line,mix(a,b,d/len));
    const t=blend(d,200)*(finish?1:blend(len-d,200));
    return {...interpolate(p,q,t),id:q.id,structure:q.structure};
  });
  const length=measure(curve);
  console.log(start,end,'length change', (length-len).toFixed(2),'m',((length/len-1)*100).toFixed(3)+'%');
  if(Math.abs(length/len-1)>.017)throw Error('Review stationing at '+start);
  const rows=base.map(p=>{
    const s=(p.chainage-from)*length/len,q=at(curve,s);
    const tag=at(line,mix(a,b,s/length));
    // A tunnel station here builds a shared physical roof and portal
    // collision for BOTH carriageways. In the pilot keep those tied to
    // the NRN span schedule. westbound.mjs surveys each bore separately.
    const km=(joinOffsetM+p.chainage)/1000;
    const shared=km>=882 && km<=935 && (p.structure==='tunnel'||tag.structure===2);
    const structure=shared ? (p.structure==='tunnel'?2:0) : tag.structure;
    return [Math.round((q.lat-p.lat)*1e7),Math.round((q.lon-p.lon)*1e7),tag.id,structure];
  });
  const list=patches[routeId]??=[];
  if(list.some(p=>p.first+p.rows.length>first))throw Error('Overlapping spans');
  list.push({first,from,to,rows});
}
const file='src/world/generated/alignments.ts';
const content='// scripts/hwy1/alignments.mjs · © OpenStreetMap contributors (ODbL 1.0)\n'+
  'export const alignments: Record<string, {first:number;from:number;to:number;rows:number[][]}[]> = JSON.parse(\''+JSON.stringify(patches)+'\');\n';
if(process.argv.includes('--check')){
  if(readFileSync(file,'utf8')!==content)throw Error('Rebuild '+file);
}else writeFileSync(file,content);
