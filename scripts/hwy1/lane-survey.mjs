// Lane counts from the owner's Highway 1 OSM extract (ODbL 1.0).
// Work on package stations before runtime easing, using the same horizontal
// corrections as the game. Project onto directed edges, including ways digitised
// against the eastbound direction on a shared road.
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { alignments } from '../../src/world/generated/alignments.ts';
import { canyon } from '../../src/world/generated/canyon.ts';

const read = file => JSON.parse(readFileSync(file, 'utf8'));
const hope = read('tools/corridor/hope-highway-1.json');
const { ways } = JSON.parse(gunzipSync(readFileSync('tools/road-links/highway-1-roads.json.gz')));
const westSections=hope.westLaneSections??[];
for(const [i,span] of westSections.entries()){if(!Number.isFinite(span.fromM)||!Number.isFinite(span.toM)||span.fromM>=span.toM||i>0&&span.fromM<westSections[i-1].toM||!Number.isInteger(span.lanes)||span.lanes<2||span.lanes>5||!span.osmWays?.length||!span.osmWays.every(id=>ways.some(w=>w.id===id&&Number(w.tags.lanes)===span.lanes)))throw Error('Invalid source westbound lane section '+i);}
// A through-lane transfer is represented separately from ordinary lane count
// changes: the collector is drawn as a link, so its lanes must not be counted
// again in the main carriageway. Validate connected source ways.
const eastTransfers=hope.eastLaneTransfers??[];
for(const [i,t] of eastTransfers.entries()){
 const find=id=>ways.find(w=>w.id===id),approach=find(t.approachWay),through=find(t.throughWay),collector=find(t.collectorWay);
 const same=(a,b)=>a&&b&&a[0]===b[0]&&a[1]===b[1];
 const joining=t.connection==='joins',leaving=t.connection==='leaves',throughOnly=t.connection==='through';
 const n=Number(collector?.tags.lanes);
 if(!Number.isFinite(t.fromM)||!Number.isFinite(t.toM)||t.fromM>=t.toM||(i&&(t.fromM<eastTransfers[i-1].toM||t.fromLanes!==eastTransfers[i-1].toLanes))||!Number.isInteger(t.fromLanes)||!Number.isInteger(t.toLanes)||Math.min(t.toLanes,t.fromLanes)<2||Number(approach?.tags.lanes)!==t.fromLanes||Number(through?.tags.lanes)!==t.toLanes||!same(approach?.points.at(-1),through?.points[0])||leaving&&(!same(approach?.points.at(-1),collector?.points[0])||t.fromLanes-t.toLanes!==n)||joining&&(!same(approach?.points.at(-1),collector?.points.at(-1))||t.toLanes-t.fromLanes!==n)||throughOnly&&t.collectorWay!==undefined||!joining&&!leaving&&!throughOnly)throw Error('Invalid source eastbound lane transfer '+i);
}
const cells = new Map();
const connectors = new Set([402743065, 379462010, 479260234, 479260238]);
for (const {id, tags, points} of ways) {
  const ref = (tags.ref ?? '').split(/[;,/]/).some(r => /^(TCH |BC |AB )?1$/.test(r.trim()));
  if (!connectors.has(id) && !(ref && /^(motorway|trunk|primary)$/.test(tags.highway))) continue;
  const divided = tags.oneway === 'yes' || tags.highway === 'motorway';
  for (let i=1;i<points.length;i++) {
    const a=points[i-1], b=points[i];
    const edge={a,b,tags,divided,id};
    // Cells span about 350 m at these latitudes. Include both ends of each edge.
    const ax=Math.floor(a[1]*200), bx=Math.floor(b[1]*200), ay=Math.floor(a[0]*300), by=Math.floor(b[0]*300);
    for (let x=Math.min(ax,bx);x<=Math.max(ax,bx);x++) for(let y=Math.min(ay,by); y<=Math.max(ay,by);y++) {
      const k=x*100000+y;
      if (!cells.has(k)) cells.set(k,[]);
      cells.get(k).push(edge);
    }
  }
}
function match(a,b,t) {
  const lat=a.lat+(b.lat-a.lat)*t, lon=a.lon+(b.lon-a.lon)*t;
  const scale=111320*Math.cos(lat*Math.PI/180), dx=(b.lon-a.lon)*scale, dy=(b.lat-a.lat)*111250;
  const h=Math.hypot(dx,dy), key=Math.floor(lon*200)*100000+Math.floor(lat*300);
  let east,west;
  for(let j=-1;j<=1;j++) for(let i=-1;i<=1;i++) for(const e of cells.get(key+i*100000+j)??[]) {
    const x=(e.a[1]-lon)*scale, y=(e.a[0]-lat)*111250, u=(e.b[1]-e.a[1])*scale, v=(e.b[0]-e.a[0])*111250, n=u*u+v*v;
    if (!n) continue;
    const dir=(dx*u+dy*v)/(h*Math.sqrt(n));
    if(Math.abs(dir)<.5)continue;
    const f=Math.max(0,Math.min(1,-(x*u+y*v)/n)), d=(x+u*f)**2+(y+v*f)**2;
    if(e.divided && dir<0) {
      if(d<200**2 && (!west||west.d>d)) west={...e,d,dir};
    } else if (!east||east.d>d) east={...e,d,dir};
  }
  return {east,west};
}

const STEP=10;
function survey(leg) {
  const readLocal=file=>read(leg.world+'/'+file.split('/').pop());
  const data=readLocal(readLocal('route-manifest.json').route.url);
  const points=data.points, length=points.at(-1).chainage;
  if (data.id==='hwy1-golden-banff-dev-v1') for(let i=1;i<canyon.length-1;i++){
    points[i].lat=canyon[i][0]/1e7;
    points[i].lon=canyon[i][1]/1e7;
  }
  for(const patch of alignments[data.id]??[]) patch.rows.forEach(([lat,lon],i)=>{
    points[patch.first+i].lat+=lat/1e7;
    points[patch.first+i].lon+=lon/1e7;
  });
  const samples=[];
  let index=1,unknown=0;
  for(let s=0;s<length;s+=STEP){
    while(points[index].chainage<s)index++;
    const a=points[index-1], b=points[index];
    const {east,west}=match(a,b,(s-a.chainage)/(b.chainage-a.chainage));
    const opening=data.id===hope.routeId;
    const mapped=east && east.d<(opening?200:25)**2;
    const divided=opening || (mapped ? east.divided : data.dividedSpans?.some(([u,v])=>s>=u&&s<=v)??false);
    const tags=mapped?east.tags:{};
    const forward=Number(tags['lanes:forward']),backward=Number(tags['lanes:backward']);
    let n=Number(tags.lanes);
    if (!divided && forward && backward && !n) n=forward+backward;
    if (!n) unknown++;
    const checked=opening && hope.laneSections.find(section=>s>=section.fromM&&s<section.toM);
    // The survey excludes exit-only lanes and includes the Langley HOV extension.
    const count=checked?.lanes || n || Math.round((a.width-1.8)/3.6);
    const extra=!divided && n===3 && forward+backward===3 && (east.dir>0?backward:forward)===2;
    // Where the corridor survey was checked by hand it speaks for both directions: the map counts exit lanes too.
    const westChecked=opening&&westSections.find(span=>s>=span.fromM&&s<span.toM);
    const oldWestThrough=opening&&eastTransfers.length&&s>=eastTransfers[0].fromM-720&&s<westSections[0].fromM?4:undefined;
    const opposite=westChecked?.lanes??oldWestThrough??(divided && west && !checked ? Number(west.tags.lanes) || count : count);
    samples.push({divided, count, opposite, extra,westPinned:!!westChecked});
  }
  const runs=(key)=>{
    const spans=[];
    for(const [i,p] of samples.entries()) {
      if(i===0||p[key]!==samples[i-1][key])spans.push({a:i,b:i+1,val:p[key]});
      else spans.at(-1).b++;
    }
    return spans;
  };
  // West of Hope the ramps draw their own speed-change lanes: leave the map's short third lanes there out.
  // A pair of 100 m median openings must fit on each split road. Suppress
  // isolated intersection islands and short fragments between adjoining ways.
  for(const [key,m] of [['divided',200],['count',90],['opposite',data.id===hope.routeId?500:90]]) {
    const spans=runs(key);
    spans.forEach(({a,b},i)=>{
      if ((b-a)*STEP>=m||key==='opposite'&&samples.slice(a,b).some(p=>p.westPinned)) return;
      const before=spans[i-1],after=spans[i+1];
      const adjacent=before && (!after||before.b-before.a>after.b-after.a)?before:after;
      if(adjacent)for(let k=a;k<b;k++)samples[k][key]=adjacent.val;
    });
  }
  const start=i=>Math.max(0,i*STEP-STEP/2);
  const divided=runs('divided').filter(r=>r.val).map(({a,b})=>[start(a),b===samples.length?length:start(b)]);
  // End a westbound passing lane only after its width has tapered out.
  // Two consecutive westbound sections share the intervening taper.
  const pass=[];
  for (const {a,b} of runs('extra')) {
    if (!samples[a].extra || b-a<9) continue;
    let u=a,v=b;
    while(u>a-18 && u>0 && samples[u-1].count===2 && !samples[u-1].divided) u--;
    while(v<b+18 && v<samples.length && samples[v].count===2 && !samples[v].divided) v++;
    if(pass.length && start(u)<=pass.at(-1)[1]) pass.at(-1)[1]=start(v);
    else pass.push([start(u),start(v)]);
  }
  const totals=runs('count').filter(r=>r.val===1).map(({a,b})=>[start(a),start(b)]);
  console.log(leg.id,'untagged',unknown*STEP,'one lane',JSON.stringify(totals),'west passing',JSON.stringify(pass),'divided',JSON.stringify(divided));
  const count=key=>runs(key).map(({a,val})=>[start(a),Math.min(5,Math.max(samples[a].divided&&data.id!==hope.routeId?1:2,val))]);
  return {divided,east:count('count'),west:count('opposite'),pass,...(data.id===hope.routeId&&eastTransfers.length?{eastTransfers:eastTransfers.map(t=>[t.fromM,t.toM,t.fromLanes,t.toLanes,t.connection,t.collectorWay??0])}:{})};
}
const table=Object.fromEntries(read('tools/legs/highway-1-legs.json').legs.map(leg=>[leg.routeId,survey(leg)]));
const file='src/world/generated/lane-survey.ts';
const content='// scripts/hwy1/lane-survey.mjs · © OpenStreetMap contributors (ODbL 1.0)\n'+
 'type Pair = [number, number];\nexport const SURVEY: Record<string, { divided: Pair[]; east: Pair[]; west: Pair[]; pass: Pair[]; eastTransfers?: [number,number,number,number,"joins"|"leaves"|"through",number][] }> = '+JSON.stringify(table)+';\n';
if(process.argv.includes('--check')) {
  if(readFileSync(file,'utf8')!==content) throw Error('Rebuild '+file);
} else writeFileSync(file,content);
