import {waterAudit} from "../src/app/inland-water";
import {inspectSurfaces} from './audit-surfaces';
import {tileCoverage as waterSamples} from '../src/world/water-outline';
import {sheetArea} from "../src/world/channel";
export const coverage=new Map<string,{triangles:number;mapped:number;drawn:number;missing:number}>();
import type {PilotSection} from "../src/app/world-streaming-pilot";
import type {DrawnTile} from "../tests/support/ground-tiles";
import type {RaceWorld} from "../src/world/race-world";
import type {SurfaceMesh} from "../src/render/world";
import type {LocalFrame,Vec3} from "../src/world/geodesy";
import {WorldStreamingPilot} from '../src/app/world-streaming-pilot';
import {checkTile} from '../tests/support/solid-check';
import {auditGround} from '../tests/support/ground-audit';
import {fightingFaces} from '../tests/support/fighting-faces';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {WireAuditor} from '../tests/support/wire-audit';
import {THING_STRIDE} from '../src/world/solid-land';
export function pilotSections(race: RaceWorld): PilotSection[] {
  return race.sections.map(section => ({ route: section.world.route, startM: section.startM, endM: section.endM, offsetM: section.offsetM,
    routeSha256: section.world.manifest.route.sha256, terrainSha256: section.world.manifest.terrain!.sha256, fetch: section.fetch, servedAt: section.leg.servedAt, terrainReady: section.terrainReady,
    grading: { get waterLevelLocal() { return section.world.terrain?.waterLevelLocal; }, ground: (x: number, z: number) => section.world.terrain?.sampleHeight(x, z) } }));
}
const visible=new WeakMap<DrawnTile,Set<SurfaceMesh>>();
async function collector(race: RaceWorld) {
  const { route, manifest } = race, tiles = new Map<string, DrawnTile>(), began = new Map<string, number>(), took = new Map<string, number>();
  const physics = { addSurface: (_mesh: SurfaceMesh, _anchor: Vec3, _terrain: boolean) => {  return {}; }, removeSurface: () => {}, trees: { addTile: () => {}, removeTile: () => {} } } as unknown as Parameters<typeof WorldStreamingPilot.install>[3];
  const renderer = {
    useStreamedSurfaces() {},
    installStreamedSurface(id: string, kind: string, mesh: SurfaceMesh, uvs: readonly number[], anchor?: Readonly<Vec3>) {
      let tile = tiles.get(id);
      if (!tile) tiles.set(id, tile = { id, interval: [0, 0], anchor: { x: 0, y: 0, z: 0 }, surfaces: [], prepareMs: 0 });
      const installed=visible.get(tile)??new Set<SurfaceMesh>();
      if(installed.has(mesh))return ()=>{};
      installed.add(mesh);
      visible.set(tile,installed);
      if(kind!=='building')tile.surfaces.push({ kind, positions: mesh.positions, indices: Uint32Array.from(mesh.indices), ...(mesh.blocks ? { blocks: mesh.blocks } : {}), ...(kind === 'road' ? { uvs } : {}) });
      if (kind === 'terrain') tile.ground ??= mesh;
      if (mesh.interval) tile.interval = mesh.interval;
      if (anchor) tile.anchor = { ...anchor };
      return () => {};
    },
  };
  const mark = (phase: string) => {
    const m = /^tile:(.*):mesh:(.*)$/.exec(phase); if (!m) return;
    if (m[2] === 'begin') began.set(m[1]!, performance.now());
    if (m[2] === 'end') took.set(m[1]!, performance.now() - began.get(m[1]!)!);
  };
  const pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, physics, renderer, new AbortController().signal, mark, 'handoff', undefined, { waterLevelLocal: race.terrain.waterLevelLocal }, undefined, pilotSections(race));
  const launchEnd = Math.max(...Array.from(tiles.values(), t => t.interval[1]));
  return { pilot, tiles, took, launchEnd, clear() { pilot.resetCoverage(); tiles.clear(); began.clear(); took.clear(); } };
}
type Report=(s:number,d:number,kind:string,size:number,cause:string,id:string)=>void;
type Point=[number,number,number];
export function* facadeTriangles(mesh:Pick<SurfaceMesh,'facades'>,serial=0){
  for(const part of mesh.facades??[]){
    const {positions:p,indices:ix,codes}=part;
    for(let k=0;k<ix.length;k+=3){
      const corners:Point[]=[];
      for(let j=k;j<k+3;j++){const i=ix[j]*3;corners.push([p[i],p[i+1],p[i+2]]);}
      // Even identical cladding can have different texture origins.
      const name='facade '+part.key+' layer '+codes[ix[k]*4];
      yield {corners,name,look:'facade/'+serial++};
    }
  }
}
function* triangles(tile:DrawnTile){
  let serial=0;
  for(const mesh of visible.get(tile)??[]){
    for(const face of facadeTriangles(mesh,serial)){yield face;serial++;}
  }
  for(const {kind,positions:p,indices} of tile.surfaces){
    // Roofs are only solid: the facades draw them.
    if(!['structure','terrain','road','shoulder','building','rail'].includes(kind))continue;
    for(let k=0;k<indices.length;k+=3){
      const corners:Point[]=[];
      for(let j=0;j<3;j++){
        const i=indices[k+j]*3;
        const q:Point=[p[i],p[i+1],p[i+2]];
        corners.push(q);
      }
      yield {corners,look:kind==='road'?kind+'/'+serial++:kind,name:kind};
    }
  }
}
export function segmentDistance(p:Point,a:Point,b:Point){
  const d=b.map((v,i)=>v-a[i]);
  const t=Math.max(0,Math.min(1,d.reduce((s,v,i)=>s+v*(p[i]-a[i]),0)/(d.reduce((s,v)=>s+v*v,0)||1)));
  return Math.hypot(...p.map((v,i)=>v-a[i]-t*d[i]));
}
/** Actual height rises along flowing open water, in the race's curved
 * geographic frame. The joined route's local Y axis is only vertical at
 * its origin; a downhill stream hundreds of km away may rise in local Y.
 * Use geodetic height before applying the unchanged diagnostic thresholds. */
export function uphillWater(w:{positions:ArrayLike<number>;indices:ArrayLike<number>;shore:ArrayLike<number>;flow:ArrayLike<number>},anchor:Vec3,frame:Pick<LocalFrame,'toGlobal'>){
  const open=(i:number)=>w.shore[i]!>0&&w.shore[i]!<=64;
  const heights=new Float64Array(w.positions.length/3).fill(NaN);
  const height=(i:number)=>{
    if(!Number.isFinite(heights[i]))heights[i]=frame.toGlobal({x:anchor.x+w.positions[i*3]!,y:anchor.y+w.positions[i*3+1]!,z:anchor.z+w.positions[i*3+2]!}).height;
    return heights[i]!;
  };
  let max=0,at=0;
  for(let k=0;k<w.indices.length;k++){
    const i=w.indices[k]!,j=w.indices[k%3===2?k-2:k+1]!;
    if(!open(i)||!open(j))continue;
    const dx=w.positions[j*3]!-w.positions[i*3]!,dz=w.positions[j*3+2]!-w.positions[i*3+2]!,d=Math.hypot(dx,dz);
    if(d<.1)continue;
    const along=(dx*w.flow[2*i]!+dz*w.flow[2*i+1]!)/d;
    if(along<=.5)continue;
    const rise=height(j)-height(i);
    if(rise>max){max=rise;at=i;}
  }
  return {max,at};
}

function inspectTile(race:RaceWorld,tile:DrawnTile,tiles:DrawnTile[],report:Report){
  const {route}=race,{anchor,ground}=tile;
  if(!ground)throw Error('Missing ground '+tile.id);
  const mid=(tile.interval[0]+tile.interval[1])/2;
  const mapped=ground.mappedWaterM2??0,w=ground.inland,drawn=w?sheetArea(w.positions,w.indices):0;
  const exact=waterSamples.get(tile.id);
  const missing=exact?.mapped?1-exact.drawn/exact.mapped:mapped?Math.max(0,1-drawn/mapped):0;
  coverage.set(tile.id,{triangles:(w?.indices.length??0)/3,mapped,drawn,missing});
  if(missing>0)report(mid,0,"water deficit",missing,w?"bank or structure clipping":"no surviving water surface",tile.id);
  function fault(x:number,z:number,name:string,value:number,cause:string){
    const p=route.project(x,z,mid,3500);
    report(p.chainage,p.lateral,name,value,cause,tile.id);
  }
  if(w){const {max,at}=uphillWater(w,anchor,route.frame);if(max>.3)fault(anchor.x+w.positions[3*at],anchor.z+w.positions[3*at+2],'uphill water',max,'flow and sheet heights disagree');}
  const lot=ground.lotSlope;
  if(lot&&lot.grade>.05)fault(anchor.x+lot.x,anchor.z+lot.z,'lot slope',lot.grade,'check fixed pavement and terrace boundaries');
  const others=tiles.filter(t=>t!==tile&&t.interval[0]<tile.interval[1]+1200&&t.interval[1]>tile.interval[0]-1200);
  inspectSurfaces(tile,others,fault);
  const solid=checkTile(route,tile,others,()=>240);
  for(const key of ['onPavement','passable'] as const)for(const f of solid[key])
    report(f.km*1000,f.lateralM,key,1,f.what,tile.id);
  // Two sections' ground meets out to the far land at a join.
  const terrain=auditGround(race,tiles,tile,{reachM:route.sections.some(s=>s.startM>0&&Math.abs(s.startM-mid)<2500)?760:160});
  for(const key of ['overPavement','uncovered','doubled','openEdgeM'] as const)
    if(terrain[key]>.05)report(mid,0,key,terrain[key],terrain.worst.slice(0,2).join(' / ')||'ground join',tile.id);
  const surface=new SurfaceSampler(tile.surfaces.filter(s=>['terrain','road','shoulder','structure'].includes(s.kind)),16);
  // Put through the same frames as what is drawn, in the race's own coordinates.
  const things=ground.solids?.things??[];
  for(let k=0;k<things.length;k+=THING_STRIDE){
    // Sunk into the ground is right; it floats when nothing lies between its foot and its top.
    const x=things[k]-anchor.x,z=things[k+2]-anchor.z,foot=things[k+1]-anchor.y,base=foot-things[k+6],top=foot+things[k+5];
    if(surface.sampleHeight(x,z,base-.15,top+4)!==undefined)continue;
    const level=surface.sampleHeight(x,z,-Infinity,base);
    if(level!==undefined)fault(x+anchor.x,z+anchor.z,'floating solid',base-level,'unsupported base');
  }
  const wires=new WireAuditor();
  for(const t of [tile,...others])wires.add(t);
  for(const end of wires.finish().loose)if(end.tile===tile.id)fault(end.x,end.z,'loose wire',end.over??1,'missing post or adjacent span');
  for(const f of fightingFaces(triangles(tile),{nearM:.002,leastM2:.1,cellM:6}))
    fault(anchor.x+f.at[0],anchor.z+f.at[2],'coplanar area',f.areaM2,f.names.join(' / '));
}
/** The section owns the tile only if their intervals overlap by length.
 * A neighbour touching the section endpoint is still needed for seam comparisons,
 * but must not have its own diagnostics emitted under the wrong section ID. */
export function ownsAuditTile(interval:readonly [number,number],section:{startM:number;endM:number}):boolean{
  return Math.min(interval[1],section.endM)>Math.max(interval[0],section.startM);
}
export async function inspectMeshes(race:RaceWorld,from:number,to:number,report:Report,section:{startM:number;endM:number}){
  waterAudit.on=true;
  const reader=await collector(race),seen=new Set<string>(),intervals:(readonly [number,number])[]=[];
  try{
    for(let start=from;start<=to;start+=8000){
      reader.clear();
      const end=Math.min(race.route.length,start+8000+1800);
      // Steps shorter than any piece of road: the last one of a section can be a few hundred metres long.
      for(let s=Math.max(0,start-1800);;s=Math.min(end,s+250)){
        const ready=await reader.pilot.prepareCoverage({chainage:s,velocityMps:0,latencySeconds:0,brakingDecelerationMps2:6});
        if(!ready.ready)throw Error('Missing streamed tile at '+s);
        if(s>=end)break;
      }
      const tiles=[...reader.tiles.values()];
      for(const tile of tiles){
        if(!ownsAuditTile(tile.interval,section)||tile.interval[1]<start||tile.interval[0]>Math.min(to,start+8000)||seen.has(tile.id))continue;
        seen.add(tile.id);intervals.push([tile.interval[0],tile.interval[1]]);inspectTile(race,tile,tiles,report);
      }
    }
    let cursor=from;
    for(const [a,b] of intervals.sort((a,b)=>a[0]-b[0])){
      if(a>cursor+.05)throw Error('Unaudited tile interval '+cursor+' to '+a);
      cursor=Math.max(cursor,b);
    }
    if(!intervals.length||cursor<to-.05)throw Error('Incomplete mesh audit after '+cursor);
  }finally{reader.pilot.dispose();}
}
