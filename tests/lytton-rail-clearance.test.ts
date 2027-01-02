import {it,expect} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {checkTile} from './support/solid-check';
import {THING_STRIDE} from '../src/world/solid-land';
import {linkPlans,linkPoint} from '../src/world/road-links';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {LYTTON_CLEARANCE} from '../src/world/lytton-rail-clearance';

it('keeps both actual BC12 lanes clear under the mapped Lytton rail bridge',async()=>{
  const {race,tiles}=await drawnTiles([[278600,280200]]),r=race.route,
    section=race.sections.find(s=>s.world.route.id==='hwy1-hope-cache-creek-dev-v1')!,route=section.world.route;
  const tile=tiles.find(t=>t.id==='hwy1-hope-cache-creek-049')!,g=tile.ground!;
  const solid=checkTile(r,tile,tiles.filter(t=>t!==tile),()=>240);
  expect(solid.onPavement).toEqual([]);expect(solid.passable).toEqual([]);
  const things=g.solidLand!.things,boxes=Array.from({length:things.length/THING_STRIDE},(_,i)=>things.subarray(i*THING_STRIDE,(i+1)*THING_STRIDE))
    .filter(b=>Math.abs(b[4]!-1.3)<.01&&Math.abs(b[5]!-2.4)<.01&&b[3]!>.5)
    .filter(b=>{const at=r.project(b[0]!,b[2]!,279220,1000);return at.chainage>279120&&at.chainage<279300&&at.lateral<-160&&at.lateral>-240;});
  expect(boxes.length).toBeGreaterThan(8);
  // The south main-line source endpoint has safe clearance from Main Street.
  // Its actual support must reach the ground, rather than leave a floating deck.
  const sourceEnd=r.frame.toLocal({lat:50.2270364,lon:-121.5806893,height:193});
  const abutment=Array.from({length:things.length/THING_STRIDE},(_,i)=>things.subarray(i*THING_STRIDE,(i+1)*THING_STRIDE))
    .find(b=>Math.hypot(b[0]!-sourceEnd.x,b[2]!-sourceEnd.z)<1.25&&Math.abs(b[3]!-.9)<.01&&Math.abs(b[4]!-2.1)<.01);
  expect(abutment).toBeDefined();
  expect(abutment![5]).toBeGreaterThan(.15);

  const pavement=tiles.flatMap(t=>t.surfaces.filter(s=>s.kind==='road').map(s=>({at:t.anchor,sampler:new SurfaceSampler([s],16)})));
  const move=route.frame.transformTo(r.frame);
  const group=linkPlans(route,107700,108200).find(p=>p.spec.id==='x-108490')!,link=group.links.find(l=>l.spec.id==='c174.0')!;
  // The lanes are sampled on the actual rendered pavement, not a synthetic
  // clearance plane. The provincial CVRT reports 5.25m W and 5.16m E.
  for(const reverse of [false,true]){
    const lane=link.rows.map(row=>{const q=linkPoint(row,reverse?row.laneLeft+1.8:row.laneRight-1.8);return {u:row.u,...move.point({x:q[0],y:q[1],z:q[2]})};});
    let min=Infinity,hits=0;
    for(let i=1;i<lane.length;i++){
      const a=lane[i-1]!,b=lane[i]!;
      if(a.u<550||a.u>590)continue;
      const count=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/.35));
      for(let k=0;k<count;k++){
        const f=k/count,x=a.x+(b.x-a.x)*f,y=a.y+(b.y-a.y)*f,z=a.z+(b.z-a.z)*f;
        let roadY:number|undefined;
        for(const road of pavement){const h=road.sampler.sampleHeight(x-road.at.x,z-road.at.z,y-1-road.at.y,y+1-road.at.y);if(h!==undefined){roadY=h+road.at.y;break;}}
        expect(roadY).toBeDefined();
        for(const box of boxes){
          const dx=x-box[0]!,dz=z-box[2]!,c=Math.cos(box[7]!),s=Math.sin(box[7]!);
          if(Math.abs(dx*c+dz*s)>box[3]!||Math.abs(dz*c-dx*s)>box[4]!)continue;
          const H=r.frame.toGlobal({x,y:roadY!,z}).height,underside=r.frame.toGlobal({x,y:box[1]!-box[6]!,z}).height;
          min=Math.min(min,underside-H);hits++;
        }
      }
    }
    const published=reverse?LYTTON_CLEARANCE.eastM:LYTTON_CLEARANCE.westM;
    expect(hits).toBeGreaterThan(10);
    expect(min).toBeGreaterThanOrEqual(published-.03);
    expect(min).toBeLessThan(published+.6);
  }
  // Both parallel source tracks continue onto the modeled bridge without the
  // previous 10+% trough beside it. The outer tie-in and wider rail network
  // remain a separate modeling task.
  const grades:number[]=[];
  for(const piece of g.things?.rails??[]){
    const points=piece.points;
    for(let i=3;i<points.length;i+=3){
      const x=(points[i]!+points[i-3]!)/2+tile.anchor.x,z=(points[i+2]!+points[i-1]!)/2+tile.anchor.z;
      const geo=r.frame.toGlobal({x,y:(points[i+1]!+points[i-2]!)/2+tile.anchor.y,z});
      if(Math.hypot((geo.lat-50.2271162)*111195,(geo.lon+121.580686)*111195*Math.cos(50.2271162*Math.PI/180))>140)continue;
      const d=Math.hypot(points[i]!-points[i-3]!,points[i+2]!-points[i-1]!);
      if(d>.5)grades.push(Math.abs(points[i+1]!-points[i-2]!)/d);
    }
  }
  expect(grades.length).toBeGreaterThan(40);
  expect(Math.max(...grades)).toBeLessThan(.035);
},120000);
