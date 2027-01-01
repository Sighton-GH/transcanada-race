import {describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {LocalFrame} from '../src/world/geodesy';
import {LIT,OPENING} from '../src/world/facade-layers';
import type {OsmRoadsideData} from '../src/world/osm-roadside';
import {facadeSteps} from '../src/world/building-shapes';
import {footprintShape,insideRing,type BuildingKind} from '../src/world/building-kinds';
import type {FacadeMesh} from '../src/world/facade-mesh';
import {fightingFaces,type Face} from './support/fighting-faces';
import type {PlacedBuilding} from '../src/world/roadside-buildings';

type P2=[number,number];
function* facesOf(meshes:readonly FacadeMesh[]):Generator<Face>{
 for(const m of meshes)for(let i=0;i<m.indices.length;i+=3){
  const o=m.indices[i]!*4;yield {corners:[0,1,2].map(k=>{const j=m.indices[i+k]!*3;return [m.positions[j]!,m.positions[j+1]!,m.positions[j+2]!] as const;}),look:[m.codes[o],m.codes[o+1],m.tints[o],m.tints[o+1],m.tints[o+2]].join(),name:`layer ${m.codes[o+1]}`};}
}
const run=<T>(steps:Generator<void,T,void>):T=>{for(;;){const s=steps.next();if(s.done)return s.value;}};
const KINDS:readonly BuildingKind[]=['house','townhouse','mobile','garage','shed','apartment','tower','hotel','retail','bigbox','warehouse','office','civic','motel','church','barn','farmshed','greenhouse','canopy','tank'];
const OUTLINES:Readonly<Record<string,P2[]>>={plain:[[-1,-.6],[1,-.6],[1,.6],[-1,.6]],bent:[[-1,-.6],[1,-.6],[1,.1],[.1,.1],[.1,.7],[-1,.7]],/** A wing whose long side runs on in one line with the main body's. */flush:[[-1,-.6],[1,-.6],[1,0],[0,0],[0,.6],[-1,.6]],small:[[-.4,-.3],[.4,-.3],[.4,.3],[-.4,.3]]};
function building(kind:BuildingKind,id:string,outline:string,turn:number,groundM:number):PlacedBuilding{
 const size=['house','mobile','garage','shed'].includes(kind)?7:kind==='tank'?6:16,ring=OUTLINES[outline]!.map(([x,z])=>({x:size*(x*Math.cos(turn)-z*Math.sin(turn)),z:size*(x*Math.sin(turn)+z*Math.cos(turn))})),tall={tower:40,apartment:13,hotel:13,office:14,civic:9,barn:8,church:11}[kind as string]??(size===7?6:7);
 const xs=ring.map(p=>p.x),zs=ring.map(p=>p.z);
 return {id,ring,baseY:0,floorY:groundM,topY:groundM+tall,kind,shape:footprintShape(ring),facing:{x:.6,z:.8},bbox:[Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)]} as unknown as PlacedBuilding;
}
describe('the faces of a building',()=>{
 for(const kind of KINDS)it(`never lie on each other: ${kind}`,()=>{
  const bad:string[]=[];
  for(const outline of Object.keys(OUTLINES))for(let i=0;i<40;i++){
   const b=building(kind,`${kind}-${outline}-${i}`,outline,i*.37,[.3,.7,1.6,4][i%4]!),fights=fightingFaces(facesOf(run(facadeSteps([b],{x:0,y:0,z:0}))),{nearM:.008,leastM2:.02,cellM:4});
   if(fights.length)bad.push(`${b.id}: ${fights.length} (${fights.slice(0,2).map(f=>`${f.areaM2.toFixed(2)} m2 ${f.names.join(' and ')} at ${f.at.map(x=>x.toFixed(2))}`).join('; ')})`);
  }
  expect(bad.length,bad.slice(0,3).join('\n')).toBe(0);
 });
});


function expectCanopyUnderside(b:PlacedBuilding){
 const meshes=run(facadeSteps([b],{x:0,y:0,z:0}));
 const {floorY,topY}=b,under=topY-Math.min(.7,(topY-floorY!)*.2);
 let area=0;
 for(const m of meshes)for(let i=0;i<m.indices.length;i+=3){
  const ids=Array.from(m.indices.slice(i,i+3));
  if(!ids.every(j=>m.normals[j*4+1]===-127&&Math.abs(m.positions[j*3+1]!-under)<.001))continue;
  for(const j of ids){expect(m.codes[j*4+1]).toBe(OPENING.soffitLight);expect(m.codes[j*4+3]).toBe(1+16*LIT.always);expect(Number.isFinite(m.coords[j*4+2])).toBe(true);expect(Number.isFinite(m.coords[j*4+3])).toBe(true);}
  const [a,c,d]=ids.map(j=>({x:m.positions[j*3]!,z:m.positions[j*3+2]!}));
  const mid={x:(a!.x+c!.x+d!.x)/3,z:(a!.z+c!.z+d!.z)/3};
  expect(insideRing(b.ring,mid.x,mid.z)).toBe(true);
  area+=Math.abs((c!.x-a!.x)*(d!.z-a!.z)-(c!.z-a!.z)*(d!.x-a!.x))/2;
 }
 expect(area).toBeCloseTo(b.shape!.areaM2,2);
}
it.each(['plain','bent','flush'])('closes the entire mapped canopy underside without projecting past the footprint: %s',outline=>{
 expectCanopyUnderside(building('canopy','fixture',outline,.27,.7));
});
it('fits the lit underside exactly to the real concave OSM canopy w913352820',()=>{
 const data=JSON.parse(readFileSync('assets/geodata/hope-drive/world/osm-roadside/hope-highway-1-dd647e8f577d5a1b.json','utf8')) as OsmRoadsideData;
 const record=data.buildings.find(b=>b[0]==='w913352820')!;expect(record[4]?.split('/')[0]).toBe('canopy');
 const flat=record[3],frame=new LocalFrame({lon:flat[0]!,lat:flat[1]!,height:0}),ring=Array.from({length:flat.length/2},(_,i)=>{
  const p=frame.toLocal({lon:flat[2*i]!,lat:flat[2*i+1]!,height:0});return {x:p.x,z:p.z};
 });
 const shape=footprintShape(ring);expect(shape.fill).toBeLessThan(.3);
 const xs=ring.map(p=>p.x),zs=ring.map(p=>p.z);
 expectCanopyUnderside({id:record[0],kind:'canopy',ring,shape,baseY:-.5,floorY:.15,topY:record[2],bbox:[Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)]});
});
