import {expect,it} from 'vitest';
import {writeFileSync} from 'node:fs';
import {collectTankHillReceipt} from './support/tank-hill-receipt';
import {drawnTiles,raceWorld} from './support/ground-tiles';
import {TANK_HILL} from '../src/world/generated/tank-hill';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {twoWayLaneCentres} from '../src/world/carriageway';
import {eastHasExtra} from '../src/world/lane-survey';
import {tankHillRailOpening} from '../src/world/tank-hill-rail-support';
import {geodesicDistance} from '../src/world/geodesy';
import {THING_STRIDE} from '../src/world/solid-land';
import {tankHillBridgeAt} from '../src/world/tank-hill';
it('draws a connected three-lane Tank Hill deck and retains railway clearance',async()=>{
 const pre=await raceWorld(),sec=pre.sections.find(s=>s.world.route.id===TANK_HILL.routeId)!,offset=sec.offsetM,route=sec.world.route;
 const [from,to]=TANK_HILL.bridge,[scopeFrom,scopeTo]=TANK_HILL.scope;
 const spans=process.env.TANK_HILL_FULL_RECEIPT==='1'?[[offset+117600,offset+124400]] as const:[[offset+TANK_HILL.scope[0]-30,offset+TANK_HILL.scope[1]+30]] as const;
 const {race,tiles}=await drawnTiles(spans),r=race.route;
 const move=route.frame.transformTo(r.frame),native=r.frame.transformTo(route.frame);
 const byKind=(kind:string)=>tiles.flatMap(t=>t.surfaces.filter(s=>s.kind===kind).map(s=>({a:t.anchor,s:new SurfaceSampler([s],8)})));
 const road=byKind('road'),ground=byKind('terrain'),structure=byKind('structure');
 const at=(list:ReturnType<typeof byKind>,x:number,z:number,lo=-Infinity,hi=Infinity)=>{
  const heights=list.map(({a,s})=>{const h=s.sampleHeight(x-a.x,z-a.z,lo-a.y,hi-a.y);return h===undefined?undefined:h+a.y;}).filter((v):v is number=>v!==undefined);
  return heights.length?Math.max(...heights):undefined;
 };
 const violations:string[]=[];let culvertCount=0;let laneHits=0,approachHits=0,railHits=0,minClear=Infinity,maxGrade=0,maxRoadGeodeticGrade=0,maxRailGrade=0,maxRailJoinedGrade=0,railGradeHits=0;const badRailGrades:unknown[]=[];
 for(let s=scopeFrom+1;s<scopeTo;s+=2){
  const p=route.sample(s),q=route.sample(s-1),lanes=twoWayLaneCentres(p.width,eastHasExtra(route,s));
  maxGrade=Math.max(maxGrade,Math.abs(p.y-q.y)/Math.hypot(p.x-q.x,p.z-q.z));maxRoadGeodeticGrade=Math.max(maxRoadGeodeticGrade,Math.abs(p.height-q.height)/Math.max(.001,geodesicDistance(p,q)));
  const deck=s>=from&&s<=to;
  if(deck&&(lanes.ours.length!==1||lanes.theirs.length!==2||tankHillBridgeAt(route,s)!==true))violations.push('lane:'+s);
  for(const l of [...lanes.ours,...lanes.theirs]){
   const pos=move.point({x:p.x+Math.cos(p.heading)*l,y:p.y,z:p.z-Math.sin(p.heading)*l});
   const h=at(road,pos.x,pos.z,pos.y-.7,pos.y+.7);if(h===undefined){violations.push('missing road:'+s+'/'+l);continue;}
   const g=at(ground,pos.x,pos.z);
   if(g===undefined||g>h+(deck?-.05:.04))violations.push('terrain collision:'+s+'/'+l+'/'+g+'/'+h);
   if(deck)laneHits++;else approachHits++;
  }
 }
 // The actual generated rails are native terrain-following draw geometry.
 // Locate those crossing the deck by pavement overhead, then measure nearest
 // physically drawn slab/under-structure against their top. No copied imagery.
 const railway=tiles.flatMap(t=>(t.ground?.things?.rails??[]).map(p=>({p,a:t.anchor})));
 for(const {p,a} of railway){
  for(let i=3;i<p.points.length;i+=3){
   const x0=p.points[i-3]!+a.x,y0=p.points[i-2]!+a.y,z0=p.points[i-1]!+a.z,x1=p.points[i]!+a.x,y1=p.points[i+1]!+a.y,z1=p.points[i+2]!+a.z,d=Math.hypot(x1-x0,z1-z0);
   const middle=native.point({x:(x0+x1)/2,y:(y0+y1)/2,z:(z0+z1)/2});
   let near={distance:Infinity,index:0,t:0};const bed=TANK_HILL.railBed;
   for(let k=1;k<bed.length;k++){const a=bed[k-1]!,b=bed[k]!,dx=b[0]-a[0],dz=b[1]-a[1],t=Math.max(0,Math.min(1,((middle.x-a[0])*dx+(middle.z-a[1])*dz)/(dx*dx+dz*dz||1))),distance=Math.hypot(middle.x-a[0]-dx*t,middle.z-a[1]-dz*t);if(distance<near.distance)near={distance,index:k,t};}
   if(near.distance<1.2&&near.index>1&&near.index<bed.length-1&&d>.5&&p.line===10){
    const aGeo=r.frame.toGlobal({x:x0,y:y0,z:z0}),bGeo=r.frame.toGlobal({x:x1,y:y1,z:z1});
    // The joined race coordinate plane is intentionally fixed at its far
    // western origin, tilted here relative to true gravity. Grade is the
    // actual rendered rail endpoints' geodetic rise / ground distance.
    const g=Math.abs(bGeo.height-aGeo.height)/Math.max(.001,geodesicDistance(aGeo,bGeo));maxRailJoinedGrade=Math.max(maxRailJoinedGrade,Math.abs(y1-y0)/d);railGradeHits++;maxRailGrade=Math.max(maxRailGrade,g);if(g>.035)badRailGrades.push({grade:g,middle,near,aGeo,bGeo});
    const h=at(ground,(x0+x1)/2,(z0+z1)/2);
    const d0=TANK_HILL.railSupportFromM+4*(near.index-1+near.t);
    if(h!==undefined&&((y0+y1)/2-.5-h)>.4&&!tankHillRailOpening(d0))violations.push('unsupported track:'+d0+'/'+((y0+y1)/2-.5-h));
   }
   const n=Math.max(1,Math.ceil(d/.35));
   for(let j=0;j<n;j++)for(const lateral of [-.718,0,.718]){const f=j/n,x=x0+(x1-x0)*f+(z1-z0)/(d||1)*lateral,y=y0+(y1-y0)*f,z=z0+(z1-z0)*f-(x1-x0)/(d||1)*lateral,proj=r.project(x,z,offset+TANK_HILL.railCrossingM,300);
   if(proj.chainage<offset+from||proj.chainage>offset+to||Math.abs(proj.lateral)>7.2)continue;
   const h=at(road,x,z,y+2,y+25);if(h===undefined)continue;
   // The road slab is drawn separately from the running pavement; generic
   // bridge solid uses 1.8m depth, source clearance envelope conservatively
   // reserved 2.2m. Report actual ground/rail vs underside, not deck top.
   const blocked=at(structure,x,z,y-.2,y+7.01-.05);
   if(blocked!==undefined)violations.push('structure in rail clearance:'+proj.chainage+'/'+(blocked-y));
   let underside=at(structure,x,z,y,h-.1);
   // Find the lowest intercept (a higher triangle must not hide a lower cap).
   if(underside!==undefined){let lo=y,hi=underside;for(let j=0;j<12;j++){const mid=(lo+hi)/2;if(at(structure,x,z,y,mid)===undefined)lo=mid;else hi=mid;}underside=hi;}
   if(underside===undefined){violations.push('missing underside:'+proj.chainage);continue;}
   const clearance=underside-y;minClear=Math.min(minClear,clearance);railHits++;
   if(clearance<7.01-.05)violations.push('rail clearance:'+clearance+'/'+proj.chainage);
   }
  }
 }
 const modelBed=(d:number)=>{const t=(d-TANK_HILL.railSupportFromM)/4,i=Math.floor(t),u=t-i,a=TANK_HILL.railBed[i]!,b=TANK_HILL.railBed[i+1]!;return {x:a[0]+(b[0]-a[0])*u,y:a[2]+(b[2]-a[2])*u,z:a[1]+(b[1]-a[1])*u};};
 const boxes=tiles.flatMap(t=>{const a=t.ground?.solidLand?.things??[];return Array.from({length:a.length/THING_STRIDE},(_,i)=>a.slice(i*THING_STRIDE,(i+1)*THING_STRIDE));});
 const waters=tiles.flatMap(t=>t.ground?.inland?[{a:t.anchor,s:new SurfaceSampler([t.ground.inland],8)}]:[]);
 for(const c of TANK_HILL.railCulverts){
  const p=move.point(modelBed(c.sourceCrossingM)),g=at(ground,p.x,p.z);if(g===undefined)continue;
  if(p.y-g<.55)continue; // source crossing already supported by existing formation
  const solids=boxes.filter(b=>Math.abs(b[4]!-2.05)<.02&&Math.abs(b[5]!-.65)<.12).filter(b=>{
   const x=p.x-b[0]!,z=p.z-b[2]!,cos=Math.cos(b[7]!),sin=Math.sin(b[7]!);
   return Math.abs(x*cos+z*sin)<=b[3]!+.08&&Math.abs(z*cos-x*sin)<=b[4]!+.08;
  });
  if(!solids.length){violations.push('missing creek deck support:'+c.way);continue;}
  const upper=Math.max(...solids.map(b=>b[1]!+b[5]!)),under=Math.min(...solids.map(b=>b[1]!-b[6]!)),water=at(waters,p.x,p.z);
  if(Math.abs(upper-(p.y+.1))>.15)violations.push('floating creek rail:'+c.way+'/'+(upper-p.y));
  if(water===undefined||water<g-.03||under-water<.3)violations.push('blocked/missing mapped stream:'+c.way+'/'+water+'/'+g+'/'+under);
  console.log('source culvert',JSON.stringify({way:c.way,g,p:p.y,upper,under,water,solids:solids.length}));culvertCount++;
 }
 expect(culvertCount).toBeGreaterThanOrEqual(2);
 if(process.env.TANK_HILL_RECEIPT)collectTankHillReceipt(race,tiles,process.env.TANK_HILL_RECEIPT);
 const metrics={ids:tiles.map(t=>t.id),offset,laneHits,approachHits,railHits,minClear,maxGrade,maxRoadGeodeticGrade,maxRailGrade,maxRailJoinedGrade,railGradeHits,railway:railway.length,culvertCount,badRailGrades:badRailGrades.slice(0,15),violations:violations.slice(0,30),total:violations.length,kinds:tiles.flatMap(t=>t.surfaces.map(s=>s.kind)).filter((s,i,all)=>all.indexOf(s)===i)};
 if(process.env.TANK_HILL_METRICS)writeFileSync(process.env.TANK_HILL_METRICS,JSON.stringify(metrics,null,2));console.log(metrics);
 expect(laneHits).toBeGreaterThan(400);expect(approachHits).toBeGreaterThan(300);expect(railHits).toBeGreaterThan(180);expect(railGradeHits).toBeGreaterThan(100);expect(maxRailGrade).toBeLessThan(.035);expect(maxGrade).toBeLessThanOrEqual(.075);expect(maxRoadGeodeticGrade).toBeLessThanOrEqual(.075);
 expect(violations).toEqual([]);
},240000);
