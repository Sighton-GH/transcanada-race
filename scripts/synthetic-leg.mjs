import {mkdirSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {LocalFrame} from '../src/world/geodesy.ts';
const sha=data=>createHash('sha256').update(data).digest('hex');
const bytes=v=>Buffer.from(JSON.stringify(v));
/** Build the same route, national tile and map input formats as the offline importers. */
export function syntheticLeg(spec){
 const leg=spec.legs[0],cfg=spec.generator,{length,river,tunnel,junction,hill}=cfg.synthetic;
 const {lat,lon,height}=spec.frameOrigin,origin={lat,lon,height},frame=new LocalFrame(origin);
 const sourceId='synthetic',title=leg.title,id=leg.routeId,datum='WGS84 ellipsoidal';
 const roadY=s=>20+Math.max(0,Math.min(s,hill[1])-hill[0])*hill[2];
 const landY=(s,z)=>roadY(s)-.4+(cfg.synthetic.stress?.river&&Math.abs(s-river[0])<52&&z>50&&z<130?32:0)-Math.max(0,1-Math.abs(s-(river[0]+river[1])/2)/30)*11+
   Math.max(0,Math.min(1,(s-tunnel[0])/55,(tunnel[1]-s)/55))*42+Math.min(4,Math.abs(z)*.004);
 const geo=(x,z=0,y=roadY(x))=>frame.toGlobal({x,y,z});
 const points=Array.from({length:length/10+1},(_,i)=>{
   const s=i*10;
   return {...geo(s),chainage:s,width:7.4,sourceId,structure:s>=river[0]&&s<river[1]?'bridge':s>=tunnel[0]&&s<tunnel[1]?'tunnel':'road'};
 });
 const route={schemaVersion:1,id,title,fullRouteComplete:false,elevationStatus:'synthetic',sourceIds:[sourceId],origin,points,undivided:true};
 const positions=[];
 for(let z=-1000;z<=1000;z+=50)for(let x=-500;x<=length+500;x+=50)positions.push(x,landY(x,z),z);
 const terrain={schemaVersion:1,id:id+'-ground',sourceId,origin,columns:(length+1000)/50+1,rows:41,
   positions,waterLevelLocal:-100,heightDatum:datum,nativeResolutionMetres:50,renderGridSpacingMetres:[50,50]};
 const files=new Map(),json=(path,v)=>files.set(path,bytes(v));
 function asset(name,v){
   const data=bytes(v),file=name+'.json';
   files.set(join(leg.world,file),data);
   return {url:'/world/'+file,bytes:data.length,sha256:sha(data)};
 }
 const manifest={schemaVersion:1,id,title,fullRouteComplete:false,totalLength:length,coverage:title,attribution:spec.licences,
   knownLimitations:[spec.note],route:{id,startChainage:0,endChainage:length,...asset('route',route)},terrain:asset('terrain',terrain)};
 json(join(leg.world,'route-manifest.json'),manifest);
 json(spec.survey,{routeFile:join(leg.world,'route.json'),routeId:id});
 const common={schemaVersion:1,pilotMeshSchema:2,fullRouteComplete:false,productionReady:false,
   candidateContentSha256:sha(bytes(spec)),maximumGeometrySpacingMetres:12};
 const tiles=[];
 for(let start=0;start<length;start+=1000){
   const end=Math.min(start+1000,length),rows=points.slice(start/10,end/10+1);
   const pilotMeshOrigin=geo((start+end)/2),tileFrame=new LocalFrame(pilotMeshOrigin);
   function surface(kind,across){
     const positions=[],indices=[],uvs=[],stride=across.length;
     for(const {chainage:s} of rows)for(let j=0;j<stride;j++){
       const z=across[j],i=positions.length/3;
       const p=tileFrame.toLocal(geo(s,z,kind==='terrain'?landY(s,z):roadY(s)-(kind==='shoulder'?.035:0)));
       positions.push(p.x,p.y,p.z);uvs.push((z-across[0])/3,s/3);
       if(j&&i>=stride)indices.push(i-stride-1,i-1,i,i-stride-1,i,i-stride);
     }
     return {kind,positions,indices,uvs};
   }
   const road=surface('road',[3.7,-3.7]),shoulder=surface('shoulder',[5.5,-5.5]);
   const edge=m=>({start:m.positions.slice(0,6),end:m.positions.slice(-6)});
   const samples=rows.map(p=>[p.lon,p.lat,p.chainage,landY(p.chainage,0),geo(p.chainage,0,landY(p.chainage,0)).height,p.height]);
   const section={startChainage:start,endChainage:end,sourceId,sourceLaneCount:2,direction:'Both'};
   const base={id:leg.id+'-'+start,startChainage:start,endChainage:end,productionReady:false,collisionReady:false};
   const data={...common,...base,kind:'development-national-world-tile',roadSurfaceReady:false,
     coordinateReferenceSystem:'EPSG:4979',heightDatum:datum,blockers:[],pilotMeshOrigin,samples,
     sampleFields:['longitude','latitude','canonicalChainageMetres','groundCGVD2013Metres','groundWGS84EllipsoidalMetres','roadSurfaceWGS84EllipsoidalMetres'],
     sourceSections:[section],pilotRoadEdges:edge(road),pilotShoulderEdges:edge(shoulder),
     pilotSurfaces:[road,surface('terrain',[800,400,200,100,60,30,15,6,0,-6,-15,-30,-60,-100,-200,-400,-800]),shoulder],
     laneEvidence:[{...section,laneCount:2,permitStatus:'unverified'}],measuredSourceIds:[sourceId],estimates:[spec.note]};
   const raw=bytes(data),compressed=gzipSync(raw),digest=sha(compressed),file='tile-'+digest+'.bin';
   files.set(join(leg.world,'stream-pilot',file),compressed);
   tiles.push({...base,path:'world/stream-pilot/'+file,sampleCount:samples.length,sourceSectionCount:1,bytes:compressed.length,
     sha256:digest,contentSha256:sha(raw),contentBytes:raw.length,encoding:'gzip'});
 }
 json(join(leg.world,'stream-pilot/manifest.json'),{...common,kind:'development-national-world-manifest',publicRuntimeManifest:false,
   canonicalLengthMetres:length,nationalChainageOffsetMetres:0,pilotRouteSha256:manifest.route.sha256,pilotTerrainSha256:manifest.terrain.sha256,
   pilotRoadObservationsSha256:common.candidateContentSha256,tileCount:tiles.length,tiles,totalPackageBytes:tiles.reduce((s,t)=>s+t.bytes,0),
   generatedMeshMetres:length,collisionVerifiedMetres:0,continuouslyPlayableMetres:0,attribution:spec.licences,knownLimitations:[spec.note]});
 const groups={land:[],water:[],streets:[],buildings:[],points:[],rail:[],power:[]};
 let serial=0;
 function add(group,tags,pts){
   let a=0,b=0;
   const steps=pts.flatMap(([x,z])=>{
     const g=geo(x,z),u=Math.round(g.lat*1e6),v=Math.round(g.lon*1e6),pair=[u-a,v-b];a=u;b=v;return pair;
   });
   groups[group].push(['w'+(++serial),tags,[steps]]);
 }
 const rect=(x,z,w,h)=>[[x,z],[x+w,z],[x+w,z+h],[x,z+h],[x,z]];
 add('land',{landuse:'residential'},rect(junction-400,-350,800,700));
 add('land',{natural:'water',water:'river'},rect(river[0]+12,-650,river[1]-river[0]-24,1300));
 add('water',{waterway:'river',width:'36'},[[(river[0]+river[1])/2,-640],[(river[0]+river[1])/2,640]]);
 const stress=cfg.synthetic.stress;
 if(stress?.town){
   const total=stress.town;
   if(!Number.isInteger(total)||total<1||total>50000)throw Error('Invalid synthetic town count');
   for(let i=0;i<total;i++){
     const x=junction+(i%100-50)*19,z=(i%2?-1:1)*(38+Math.floor(i/100)*17);
     add('buildings',{building:i%11?'house':'apartments'},rect(x,z,13,12));
   }
 }else for(let i=0;i<18;i++)add('buildings',{building:i%3?'house':'retail'},rect(junction-310+i*36,50,18,14));
 const cross=Array.from({length:21},(_,i)=>[junction,(i-10)*30]);
 add('streets',{highway:'secondary'},cross);
 add('points',{highway:'traffic_signals'},[[junction,23]]);
 json(cfg.extract,{schema:'tcr-surroundings/1',source:[sourceId],made:spec.checked,groups});
 const way=(id,tags,list)=>({id,tags,nodes:list.map(([x,z],i)=>x===junction&&!z?1:id*10000+i),
   points:list.map(([x,z])=>{const p=geo(x,z);return [p.lat,p.lon,p.height];})});
 const ways=[way(1,{highway:'primary',ref:cfg.mainRefs[0]},points.map(p=>[p.chainage,0])),way(2,{highway:'secondary',name:'Birch Street'},cross)];
 if(stress?.border)ways.push(way(3,{highway:'tertiary'},[[length-90,26],[length,26],[length+80,27]]));
 if(stress?.bridges)for(const layer of [1,2]){
   const span=way(10+layer,{highway:'secondary',bridge:'yes',layer:String(layer)},
     Array.from({length:21},(_,i)=>[junction+180+(i-10)*(layer===1?8:-8),(i-10)*21]));
   for(const p of span.points)p[2]+=layer*8;
   ways.push(span);
 }
 if(stress?.missing)ways[1].points[4][2]=null;
 files.set(cfg.roads,gzipSync(bytes({ways,nodes:[],land:{[id]:points.filter(p=>p.chainage%200===0).map(p=>p.height)}})));
 return files;
}
export function writeSynthetic(spec){
 for(const [path,data] of syntheticLeg(spec)){mkdirSync(dirname(path),{recursive:true});writeFileSync(path,data);}
}
