// Compile reviewed Highway 1 traversals into station corrections. Negative
// IDs run backwards on a two-way OSM way. Never bridge missing map data.
import {readFileSync, writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {geodesicDistance} from '../../src/world/geodesy.ts';
import {HIGHWAY_1_LEGS} from '../../src/race/generated/highway-1-legs.ts';
import {build} from 'esbuild';
import {packageGround} from './ground.mjs';
import {packColumn,packRuns} from '../../src/world/packed-rows.ts';
const helpers=await build({entryPoints:['src/world/route.ts'],bundle:true,write:false,format:'esm',platform:'node',target:'node24'});
const {prepareHopeCorridor}=await import('data:text/javascript;base64,'+Buffer.from(helpers.outputFiles[0].contents).toString('base64'));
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
const SLIDE=.013;
let STEP=10; // Shortened a little for each span, so that its last cut falls on its end.
function gaussian(values,sigma,odd=false) {
  const n=Math.ceil(sigma*3/STEP),last=values.length-1;
  const read=i=>i<0?(odd?2*values[0]-values[Math.min(last,-i)]:values[0]):i>last?(odd?2*values[last]-values[Math.max(0,2*last-i)]:values[last]):values[i];
  const w=Array.from({length:n+1},(_,k)=>Math.exp(-.5*(k*STEP/sigma)**2)),sum=2*w.reduce((a,b)=>a+b)-w[0];
  return values.map((_,i)=>{let v=w[0]*read(i);for(let k=1;k<=n;k++)v+=w[k]*(read(i-k)+read(i+k));return v/sum;});
}
const table=(values,s)=>{const t=Math.max(0,Math.min(values.length-1.000001,s/STEP)),i=Math.floor(t);return mix(values[i],values[i+1],t-i);};
/** Distances along a line at every STEP, less the station: brought within the slope SLIDE, ends kept. */
function limited(offsets,sigma) {
  const count=offsets.length;
  // Midway between the envelopes of slope SLIDE above and below, inside the reach of both ends.
  const reach=SLIDE*STEP,over=[...offsets],under=[...offsets];
  for(let k=1;k<count;k++){over[k]=Math.min(over[k],over[k-1]+reach);under[k]=Math.max(under[k],under[k-1]-reach);}
  for(let k=count-2;k>=0;k--){over[k]=Math.min(over[k],over[k+1]+reach);under[k]=Math.max(under[k],under[k+1]-reach);}
  const calm=over.map((v,k)=>{
    const m=(v+under[k])/2,i=k*reach,j=(count-1-k)*reach;
    return Math.max(offsets[0]-i,offsets[count-1]-j,Math.min(offsets[0]+i,offsets[count-1]+j,m));
  });
  const eased=gaussian(calm,sigma);
  eased.forEach((v,k)=>{const t=blend(Math.min(k,count-1-k)*STEP,4*sigma);eased[k]=mix(calm[k],v,t);});
  return eased;
}
/** Shares out a finished curve's length so that every station keeps its chainage within the tolerance. */
function respaced(curve,base) {
  const from=base[0].chainage,len=base.at(-1).chainage-from,count=Math.round(len/STEP)+1,offsets=[];
  measure(curve);
  for(let k=0,i=0;k<count;k++){
    const s=Math.min(len,k*STEP);
    while(i<base.length-2&&base[i+1].chainage-from<s)i++;
    offsets.push(mix(curve[i].s,curve[i+1].s,(s-(base[i].chainage-from))/(base[i+1].chainage-base[i].chainage))-s);
  }
  const eased=limited(offsets,40);
  return base.map((p,i)=>i&&i<base.length-1?at(curve,p.chainage-from+table(eased,p.chainage-from)):curve[i]);
}
/** A long span keeps every station abreast of its old place: the map line's distance at each
 * station is its projection there slid along by at most 13 mm a metre, well inside
 * the route validator's tolerance, where the two carriageways part and meet again. */
function abreast(line,base) {
  const from=base[0].chainage,len=base.at(-1).chainage-from,count=Math.round(len/STEP)+1,offsets=[];
  let i=0,near=0;
  for(let k=0;k<count;k++){
    const s=Math.min(len,k*STEP);
    while(i<base.length-2&&base[i+1].chainage-from<s)i++;
    const a=base[i],b=base[i+1],p=interpolate(a,b,(s-(a.chainage-from))/(b.chainage-a.chainage));
    // Only look near the last find: the road doubles back on itself in places.
    const lo=line.findIndex(q=>q.s>=near-300),hi=line.findIndex(q=>q.s>near+(k?300:Infinity));
    near=project(line.slice(Math.max(0,lo-1),hi<0?line.length:hi+1),p);
    offsets.push(near-s);
  }
  const eased=limited(offsets,200);
  let steepest=0;for(let k=1;k<count;k++)steepest=Math.max(steepest,Math.abs(eased[k]-eased[k-1])/STEP);
  console.log('stations slide by at most',Math.max(...eased.map((v,k)=>Math.abs(v-offsets[k]))).toFixed(0),'m, scale within',(steepest*100).toFixed(2)+'%');
  if(steepest>.0135)throw Error('Review stationing');
  return s=>s+table(eased,s);
}
/** How much higher the package's own ground (MRDEM) lies on the map line than on the old line.
 * Decks and bores say nothing about the road: bridged from their approaches. The model has a
 * 30 m grid, so slopes beside the road leak into it: the difference is limited by how far the
 * two lines are apart and its change to 2 cm a metre, as between the two directions. */
function rises(ground,base,curve,len) {
  const from=base[0].chainage,count=Math.round(len/STEP)+1;
  const station=(list,s)=>{let lo=0,hi=list.length-1;while(hi-lo>1){const m=(lo+hi)>>1;if(list[m].chainage-from<=s)lo=m;else hi=m;}const a=list[lo],b=list[hi];return {...interpolate(a,b,(s-(a.chainage-from))/(b.chainage-a.chainage)),height:mix(a.height,b.height,(s-(a.chainage-from))/(b.chainage-a.chainage))};};
  const raw=[],apart=[],firm=[];
  for(let k=0;k<count;k++){
    const s=Math.min(len,k*STEP),p=station(base,s),q=station(curve,s),d=geodesicDistance(p,q);
    const here=ground.at(p.lat,p.lon),there=ground.at(q.lat,q.lon);
    apart.push(d);firm.push(p.structure==='road'&&q.structure===0&&here!==undefined&&there!==undefined);
    // Banks and hollows beside the old road: its own height stands for the ground there.
    raw.push(firm[k]?there-Math.min(Math.max(here,p.height-1),p.height):NaN);
  }
  const held=firm.map((_,k)=>firm.slice(Math.max(0,k-5),k+6).every(Boolean));
  const known=raw.map((v,k)=>held[k]?v:NaN),filled=[...known];
  for(let k=0;k<count;k++)if(!Number.isFinite(known[k])){
    let a=k-1,b=k;while(b<count&&!Number.isFinite(known[b]))b++;
    for(let j=k;j<b;j++)filled[j]=a<0?known[b]:b===count?filled[a]:mix(filled[a],known[b],(j-a)/(b-a));
    k=b;
  }
  const calm=gaussian(filled,65),lift=calm.map((v,k)=>{const limit=Math.min(20,Math.max(0,(apart[k]-6)*.12));return Math.max(-limit,Math.min(limit,v));});
  for(const direction of [1,-1])for(let k=direction===1?1:count-2;k>=0&&k<count;k+=direction){
    const sign=Math.sign(lift[k]),prior=sign*lift[k-direction],bound=prior<0?STEP*.01:prior+STEP*.02;
    lift[k]=sign*Math.min(bound,Math.abs(lift[k]));
  }
  const eased=gaussian(lift,60);
  console.log('height change',Math.min(...eased).toFixed(2),'to',Math.max(...eased).toFixed(2),'m');
  return s=>table(eased,s);
}
/** Rounds the corners of a junction the race turns through: from way `id` on, a car's path at speed, not
 * the two street centre lines meeting at a stop sign. Gaussian over `sigma` metres, let in over 120 m. */
function rounded(line,{id,sigma}) {
  const first=line.find(p=>p.id===id).s-120,end=line.at(-1).s,fine=line.filter(p=>p.s<first),from=fine.length;
  for(let s=first;s<=end;s+=4)fine.push({...at(line,Math.min(s,end-1e-6)),s});
  const out=fine.map((p,i)=>{
    if(i<from)return {...p};
    const reach=sigma*blend(p.s-first,120)*blend(end-p.s,120);
    if(reach<1)return {...p};
    let lat=0,lon=0,w=0;
    for(let k=-Math.ceil(reach*3/4);k<=reach*3/4;k++){const q=at(line,Math.max(0,Math.min(end-1e-6,p.s+k*4))),g=Math.exp(-.5*(k*4/reach)**2);lat+=g*q.lat;lon+=g*q.lon;w+=g;}
    return {...p,lat:lat/w,lon:lon/w};
  });
  measure(out);
  return out;
}
/** Decks and bores of a line that moved to the other carriageway, a number a station. The map's own tags first.
 * Where it draws the crossing road or path as the tunnel instead, the package's deck there stays. A covered
 * stretch holds both directions between shared portals, so it keeps the package's limits. */
function structures(base,curve,ids) {
  const kinds=curve.map(p=>p.structure),under=[],south=Math.min(...curve.map(p=>p.lat))-.001,north=Math.max(...curve.map(p=>p.lat))+.001;
  for(const {tags,points} of ways.values())if((tags.tunnel&&tags.tunnel!=='no'||Number(tags.layer)<0)&&points[0][0]>south&&points[0][0]<north)
    for(let i=1;i<points.length;i++)under.push([points[i-1],points[i]]);
  const cross=(a,b,[c,d])=>{
    const side=(p,q,lat,lon)=>(q.lon-p.lon)*(lat-p.lat)-(q.lat-p.lat)*(lon-p.lon),e={lat:c[0],lon:c[1]},f={lat:d[0],lon:d[1]};
    return side(a,b,c[0],c[1])*side(a,b,d[0],d[1])<0&&side(e,f,a.lat,a.lon)*side(e,f,b.lat,b.lon)<0;
  };
  // What passes under the other direction's deck alone, by the station of ours beside it: both decks are built from the same limits.
  const own=new Set(ids.map(Math.abs)),decks=[],through=[];
  for(const [id,{tags,points}] of ways)if(points[0][0]>south&&points[0][0]<north){
    const into=tags.highway==='motorway'?tags.bridge==='yes'&&!own.has(id)?decks:null:(tags.highway&&tags.highway!=='motorway_link'&&tags.highway!=='proposed'||tags.railway)&&(!tags.bridge||tags.bridge==='no')?through:null;
    if(into)for(let i=1;i<points.length;i++)into.push([points[i-1],points[i]]);
  }
  const flat=(a,b)=>Math.hypot((a.lon-b[1])*Math.cos(a.lat*Math.PI/180),a.lat-b[0])*111195;
  const beneath=decks.flatMap(([a,b])=>through.filter(u=>Math.abs(u[0][0]-a[0])<.01&&cross({lat:a[0],lon:a[1]},{lat:b[0],lon:b[1]},u)).map(([c,d])=>{
    const x=b[1]-a[1],y=b[0]-a[0],u=d[1]-c[1],v=d[0]-c[0],t=((c[1]-a[1])*v-(c[0]-a[0])*u)/(x*v-y*u),at=[a[0]+y*t,a[1]+x*t];
    let k=0,best=Infinity;curve.forEach((p,n)=>{const m=flat(p,at);if(m<best){best=m;k=n;}});
    return best<80?k:-1;
  }));
  for(let i=0;i<base.length;i++){
    const kind=base[i].structure;
    if(kind==='road')continue;
    let j=i;while(j+1<base.length&&base[j+1].structure===kind)j++;
    const code=kind==='tunnel'?2:1;
    // So do the two great bridges, whose trusses, towers and cables are built from the same limits (src/world/highway-structures.ts).
    if(code===2||!i||base[j].chainage-base[i].chainage>1000){
      for(let k=i;k<=j;k++)kinds[k]=code;
      for(let k=i-1;kinds[k]===code;k--)kinds[k]=0;
      for(let k=j+1;kinds[k]===code;k++)kinds[k]=0;
    } else {
      const lo=Math.max(0,i-2),hi=Math.min(base.length-2,j+1);
      for(let k=lo;k<=hi;k++)if(!kinds[k]&&!kinds[k+1]&&under.some(u=>cross(curve[k],curve[k+1],u))){
        for(let n=Math.min(i,k);n<=Math.max(j,k+1);n++)kinds[n]=1;
        break;
      }
      for(const k of beneath)if(k>=i&&k<=j&&!kinds[k]){
        const next=[...kinds.keys()].filter(n=>kinds[n]===1&&n>=i&&n<=j).sort((a,b)=>Math.abs(a-k)-Math.abs(b-k))[0];
        console.log(`deck reaches back over what passes under the other direction at ${base[k].chainage.toFixed(0)} m`);
        for(let n=Math.max(i,Math.min(k-1,next??i));n<=Math.min(j,Math.max(k+1,next??j));n++)kinds[n]=1;
      }
    }
    i=j;
  }
  return kinds;
}
const patches={};
for(const [start,end,ids,options={}] of read('scripts/hwy1/alignments.json')){
  const {routeId,joinOffsetM}=HIGHWAY_1_LEGS.legs.findLast(l=>l.joinOffsetM<=start*1000);
  const root=legs.find(l=>l.routeId===routeId).world+'/';
  const data=read(root+read(root+'route-manifest.json').route.url.split('/').pop()),{points}=data;
  // The game rounds the Hope package's corners before it moves the line.
  if(routeId==='nrn-bc-hope-offline-v1')prepareHopeCorridor(data,false);
  const first=points.findIndex(p=>p.chainage>=start*1000-joinOffsetM);
  const last=points.findLastIndex(p=>p.chainage<=end*1000-joinOffsetM);
  const base=points.slice(first,last+1),from=base[0].chainage,to=base.at(-1).chainage,len=to-from;
  const line=options.round?rounded(mapped(ids),options.round):mapped(ids),a=project(line,base[0]),b=project(line,base.at(-1));
  const finish=last===points.length-1;
  STEP=len/Math.round(len/10);
  // The span from Vancouver to Hope moves from one carriageway to the other, up to 185 m away.
  const along=options.abreast?abreast(line,base):s=>mix(a,b,s/len);
  let curve=base.map(p=>{
    const d=p.chainage-from,q=at(line,along(d));
    const t=blend(d,200)*(finish?1:blend(len-d,200));
    return {...interpolate(p,q,t),id:q.id,structure:q.structure};
  });
  if(options.abreast)curve=respaced(curve,base);
  const length=measure(curve);
  console.log(start,end,'length change', (length-len).toFixed(2),'m',((length/len-1)*100).toFixed(3)+'%');
  if(Math.abs(length/len-1)>.017)throw Error('Review stationing at '+start);
  const kinds=options.abreast&&structures(base,curve,ids);
  // Covered galleries have no reliable bare-ground height samples; retain the
  // existing package grade when the reviewed span explicitly says so.
  const lift=options.abreast&&!options.keepHeight?rises(packageGround(root,data.origin),base,curve.map((q,i)=>({...q,chainage:base[i].chainage})),len):undefined;
  const rows=base.map((p,i)=>{
    // Abreast of the old line every station already has its own point on the curve.
    const s=(p.chainage-from)*length/len,q=options.abreast?curve[i]:at(curve,s);
    const tag=options.abreast?q:at(line,mix(a,b,s/length));
    // A tunnel station here builds a shared physical roof and portal
    // collision for BOTH carriageways. In the pilot keep those tied to
    // the NRN span schedule. westbound.mjs surveys each bore separately.
    const km=(joinOffsetM+p.chainage)/1000;
    const shared=km>=882 && km<=935 && (p.structure==='tunnel'||tag.structure===2);
    const structure=shared ? (p.structure==='tunnel'?2:0) : kinds?kinds[i]:tag.structure;
    return [Math.round((q.lat-p.lat)*1e7),Math.round((q.lon-p.lon)*1e7),tag.id,structure,...(lift?[Math.round(lift(p.chainage-from)*1e3)]:[])];
  });
  const list=patches[routeId]??=[];
  if(options.stitch){
    // Two previously reviewed adjacent spans each tapered off at their old
    // ends. Merge the directed fit across the artificial gap, but preserve
    // the existing rows verbatim away from the explicitly reviewed window.
    const prior=list.filter(p=>p.first<=last&&p.first+p.rows.length-1>=first);
    if(prior.length!==2||prior[0].first!==first||prior.at(-1).first+prior.at(-1).rows.length-1!==last)throw Error('Review stitch source spans');
    const [lo,hi]=options.stitch.map(km=>km*1000-joinOffsetM);
    const edge=250;
    for(let i=0;i<rows.length;i++){
      const station=base[i].chainage,weight=blend(Math.max(0,station-lo),edge)*blend(Math.max(0,hi-station),edge);
      const previous=prior.find(p=>first+i>=p.first&&first+i<p.first+p.rows.length),old=previous?.rows[first+i-previous.first];
      if(!old&&weight<.999)throw Error('Uncovered old alignment outside stitch core');
      if(weight===0){rows[i]=old;continue;}
      // Project the previously stationed point locally onto the connected
      // map line, rather than inherit longitudinal shifts from the long fit.
      const p=base[i],before={...p,lat:p.lat+(old?.[0]??0)/1e7,lon:p.lon+(old?.[1]??0)/1e7},q=at(line,project(line,before));
      const target=[Math.round((q.lat-p.lat)*1e7),Math.round((q.lon-p.lon)*1e7),q.id,old?.[3]??q.structure];
      rows[i]=old?[Math.round(mix(old[0],target[0],weight)),Math.round(mix(old[1],target[1],weight)),weight>.5?target[2]:old[2],old[3]]:target;
    }
    list.splice(list.indexOf(prior[0]),prior.length,{first,from,to,rows});
  }else{
    if(list.some(p=>p.first+p.rows.length>first))throw Error('Overlapping spans');
    list.push({first,from,to,rows});
  }
}
// Written as short strings (src/world/packed-rows.ts): 0.9 MB of plain numbers otherwise, in the page and in its worker.
const packed=Object.fromEntries(Object.entries(patches).map(([id,list])=>[id,list.map(({first,from,to,rows})=>{
  const column=k=>rows.map(r=>r[k]);
  return {first,from,to,lat:packColumn(column(0),2),lon:packColumn(column(1),2),ways:packRuns(column(2)),structures:packRuns(column(3)),...(rows[0].length>4?{rise:packColumn(column(4),2)}:{})};
})]));
const file='src/world/generated/alignments.ts';
const content=`// scripts/hwy1/alignments.mjs · © OpenStreetMap contributors (ODbL 1.0)
import { unpackColumn, unpackRuns } from '../packed-rows.ts';
interface Packed { first: number; from: number; to: number; lat: string; lon: string; ways: [number, number][]; structures: [number, number][]; rise?: string }
/** Station rows [change of latitude and longitude in 1e-7 degrees, OSM way, 1 bridge or 2 tunnel, change of height in mm], read when first asked for. */
export interface AlignmentPatch { first: number; from: number; to: number; readonly rows: number[][] }
const patch = ({ first, from, to, lat, lon, ways, structures, rise }: Packed): AlignmentPatch => {
  let rows: number[][] | undefined;
  return { first, from, to, get rows() {
    if (rows) return rows;
    const columns = [unpackColumn(lat, 2), unpackColumn(lon, 2), unpackRuns(ways), unpackRuns(structures), ...(rise ? [unpackColumn(rise, 2)] : [])];
    return rows = columns[0]!.map((_, i) => columns.map(c => c[i]!));
  } };
};
export const alignments: Record<string, AlignmentPatch[]> = Object.fromEntries(Object.entries(JSON.parse('${JSON.stringify(packed)}') as Record<string, Packed[]>).map(([id, list]) => [id, list.map(patch)]));
`;
if(process.argv.includes('--check')){
  if(readFileSync(file,'utf8')!==content)throw Error('Rebuild '+file);
}else writeFileSync(file,content);
