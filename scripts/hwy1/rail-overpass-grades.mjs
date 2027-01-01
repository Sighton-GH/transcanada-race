// Model checked rail approaches from the pinned baked MRDEM and exact mapped
// railway/bridge geometry. The elevation clearance is a labelled game model,
// not an engineering survey. Never move stationing or horizontal alignment.
import {readFileSync,writeFileSync} from 'node:fs';
import {basename,join} from 'node:path';
import {build} from 'esbuild';
import {packageGround} from './ground.mjs';
import {directionalBridges} from '../../src/world/generated/river-structures.ts';
const compiled=await build({stdin:{contents:`export {WorldRoute,easeCorridor} from './src/world/route.ts';export {crossSection} from './src/world/carriageway.ts';export {westboundAt,westboundProfile} from './src/world/westbound.ts';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,write:false,platform:'node',format:'esm',target:'node22'});
const {WorldRoute,easeCorridor,crossSection,westboundAt,westboundProfile}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'));
const json=p=>JSON.parse(readFileSync(p,'utf8'));
const MEDIAN_CLEARANCE=6.7,RAIL_TOP_ABOVE_BED=.3,GIRDER_DEPTH=2.2,EXTRA=.4;
const MAX_RISE=12,MAX_RAIL_GRADE=.022,STEP=4;
const smooth=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};
const median=values=>{const a=values.slice().sort((a,b)=>a-b);return a[Math.floor(a.length/2)];};
const same=(a,b)=>a[0]===b[0]&&a[1]===b[1];
function lines(segments){
 const remaining=segments.map(([ax,az,bx,bz])=>[[ax,az],[bx,bz]]),out=[];
 while(remaining.length){const run=remaining.shift();for(;;){const i=remaining.findIndex(s=>same(s[0],run[0])||same(s[1],run[0])||same(s[0],run.at(-1))||same(s[1],run.at(-1)));if(i<0)break;const [a,b]=remaining.splice(i,1)[0];if(same(a,run.at(-1)))run.push(b);else if(same(b,run.at(-1)))run.push(a);else if(same(a,run[0]))run.unshift(b);else run.unshift(a);}out.push(run);}return out;
}
function stations(line){const out=[{x:line[0][0],z:line[0][1],d:0}];let d=0;for(let i=1;i<line.length;i++){const a=line[i-1],b=line[i],len=Math.hypot(b[0]-a[0],b[1]-a[1]),n=Math.ceil(len/STEP);for(let j=1;j<=n;j++){const t=j/n;out.push({x:a[0]+(b[0]-a[0])*t,z:a[1]+(b[1]-a[1])*t,d:d+len*t});}d+=len;}return out;}
const result={};
for(const leg of json('tools/legs/highway-1-legs.json').legs){
 const scoped=directionalBridges[leg.routeId]?.filter(p=>p.rail.length);if(!scoped?.length)continue;
 const data=json(join(leg.world,basename(json(join(leg.world,'route-manifest.json')).route.url))),ground=packageGround(leg.world,data.origin);
 // The caller omits this new grade when rebuilding the source model.
 easeCorridor(data,'lake-rail-v10');const route=new WorldRoute(data),out=[];
 const height=(x,z)=>{const geo=route.frame.toGlobal({x,y:0,z}),h=ground.at(geo.lat,geo.lon);return h===undefined?undefined:route.frame.toLocal({...geo,height:h}).y;};
 for(const pair of scoped){
  const beds=[],constraints=[];
  for(const line of lines(pair.rail)){
   const samples=stations(line).map(p=>{
    const at=route.project(p.x,p.z,(pair.from+pair.to)/2,600),s=at.chainage,d=at.lateral,c=crossSection(at.sample.width),w=westboundProfile(route.id,s,at.sample.width);
    const east=s>=pair.east.from&&s<=pair.east.to&&d>=c.vergeLeftM-2&&d<=c.vergeRightM+2;
    const west=s>=pair.west.from&&s<=pair.west.to&&w&&d>=w.vergeOuterM-2&&d<=w.pavedInnerM+2;
    const eastY=east?at.sample.y:Infinity,westY=west?(westboundAt(route,s)?.y??Infinity):Infinity,deck=Math.min(eastY,westY);
    return {...p,s,distance:d,height:height(p.x,p.z),deck:Number.isFinite(deck)?deck:undefined};
   });
   const cross=samples.filter(p=>p.deck!==undefined);if(!cross.length)continue;
   const a=cross[0].d,b=cross.at(-1).d,approach=(lo,hi)=>samples.filter(p=>p.d>=lo&&p.d<=hi&&p.height!==undefined);
   const left=approach(a-120,a-30),right=approach(b+30,b+120);
   if(left.length<3||right.length<3)throw Error('Insufficient mapped rail approaches '+pair.east.way);
   const l={d:median(left.map(p=>p.d)),y:median(left.map(p=>p.height))},r={d:median(right.map(p=>p.d)),y:median(right.map(p=>p.height))};
   const slope=Math.max(-MAX_RAIL_GRADE,Math.min(MAX_RAIL_GRADE,(r.y-l.y)/(r.d-l.d))),mid=(l.d+r.d)/2,level=(l.y+r.y)/2,fit=d=>level+slope*(d-mid);
   const bedRows=samples.filter(p=>p.d>=a-120&&p.d<=b+120).map(p=>{
    const weight=smooth((p.d-a+120)/75)*smooth((b+120-p.d)/75),y=p.height===undefined?fit(p.d):p.height+(fit(p.d)-p.height)*weight;
    return {...p,y};
   });
   // Fix the central track grade and limit both approach transitions. A
   // noisy 30m terrain sample must not introduce a railway-sized staircase.
   const centreLeft=bedRows.findIndex(p=>p.d>=a-20),centreRight=bedRows.findLastIndex(p=>p.d<=b+20);
   for(let j=centreLeft;j<=centreRight;j++)bedRows[j].y=fit(bedRows[j].d);
   for(const direction of [-1,1]){
    for(let j=direction<0?centreLeft-1:centreRight+1;j>=0&&j<bedRows.length;j+=direction){
     const row=bedRows[j],prev=bedRows[j-direction],range=MAX_RAIL_GRADE*Math.abs(row.d-prev.d);
     row.y=Math.max(prev.y-range,Math.min(prev.y+range,row.y));
    }
   }
   const bed=bedRows.map(p=>{
    if(p.deck!==undefined)constraints.push({s:p.s,needed:p.y+MEDIAN_CLEARANCE+RAIL_TOP_ABOVE_BED+GIRDER_DEPTH+EXTRA+.25-p.deck});
    return [Math.round(p.x*100)/100,Math.round(p.z*100)/100,Math.round(p.y*100)/100];
   });
   beds.push(bed);
   console.log('rail approach model',pair.east.way,{left:l,right:r,slope,from:a,to:b,fitFrom:fit(a),fitTo:fit(b),points:bed.length});
  }
  if(!constraints.length)throw Error('No mapped rail intersects bridge '+pair.east.way);
  const rise=Math.ceil(Math.max(0,...constraints.map(p=>p.needed))*100)/100;
  if(rise>MAX_RISE)throw Error('Review large modelled bridge rise '+pair.east.way+': '+rise);
  const from=Math.floor(Math.min(...constraints.map(p=>p.s))-5),to=Math.ceil(Math.max(...constraints.map(p=>p.s))+5),taper=Math.max(300,Math.ceil(rise*65));
  const record={eastWay:pair.east.way,westWay:pair.west.way,from,to,taper,rise,beds};out.push(record);console.log('rail clearance rise',JSON.stringify({...record,beds:beds.map(b=>b.length)}));
 }
 result[route.id]=out;
}
const content=`// scripts/hwy1/rail-overpass-grades.mjs • OSM ODbL 1.0, NRCan MRDEM as packaged. Modelled clearance, not surveyed.\nexport const railOverpassGrades: Readonly<Record<string,readonly {eastWay:number;westWay:number;from:number;to:number;taper:number;rise:number;beds:readonly (readonly (readonly [number,number,number])[])[]}[]>> = ${JSON.stringify(result,null,2)};\n`;
const path='src/world/generated/rail-overpass-grades.ts';if(process.argv.includes('--check')){if(readFileSync(path,'utf8')!==content)throw Error('Rebuild '+path);}else writeFileSync(path,content);
