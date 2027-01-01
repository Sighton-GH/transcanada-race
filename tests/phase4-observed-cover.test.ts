import { readFileSync } from 'node:fs';
import { expect,it } from 'vitest';
import { LandCells } from '../src/world/land-cells';
import { OpenCell, useOfSquare, paintSquare, LAND_CELL_M, LAND_STEP_M, SQUARE_M, type LandCell } from '../src/world/land-map';
import { LAND } from '../src/world/land-classes';
import { LandUse } from '../src/world/land-use';
import { PHASE4_OBSERVED_ATTRIBUTION,PHASE4_OBSERVED_BARE, PHASE4_OBSERVED_ROUTE } from '../src/world/generated/phase4-observed-cover';
import { LAND_CELLS } from '../src/world/generated/land-cells';
import { withObservedCover } from '../src/world/observed-land-cover';
import { bareGround,standsOnLand } from '../src/app/tile-land';
import { loadWorld } from '../src/world/load-world';

it('adds only the observed bare ground to the actual checksum-verified Golden land cell',async()=>{
 const key='-11,-4',[i,j]=key.split(',').map(Number),sha=LAND_CELLS[PHASE4_OBSERVED_ROUTE]![key]![0],file='cell-m11_m4-'+sha.slice(0,12)+'.json';
 const bytes=readFileSync('assets/geodata/hwy1-golden-banff/world/land/'+file),data=JSON.parse(bytes.toString()) as LandCell,base=new OpenCell(data);
 const cells=new LandCells(PHASE4_OBSERVED_ROUTE,async () => new Response(Uint8Array.from(bytes)));
 const actual=(await cells.around((i+.1)*LAND_CELL_M,(j+.1)*LAND_CELL_M,(i+.2)*LAND_CELL_M,(j+.2)*LAND_CELL_M))[0]!;
 const points=PHASE4_OBSERVED_BARE[key].map(([,rings])=>{let u=0,v=0;const vertices=rings[0]!.reduce<[number,number][]>((a,n,k)=>{if(k%2===0)u+=n;else{v+=n;a.push([i*LAND_CELL_M+u*LAND_STEP_M,j*LAND_CELL_M+v*LAND_STEP_M]);}return a;},[]);return [(vertices[0]![0]+vertices[2]![0])/2,(vertices[0]![1]+vertices[2]![1])/2] as const;});
 const caches=new WeakMap<OpenCell,Map<string,ReturnType<typeof useOfSquare>>>();
 const map=(c:OpenCell,x:number,z:number)=>{let squares=caches.get(c);if(!squares)caches.set(c,squares=new Map());const u=Math.floor(x/SQUARE_M),v=Math.floor(z/SQUARE_M),key=`${u},${v}`;if(!squares.has(key))squares.set(key,useOfSquare([c],u,v));return new LandUse(squares,[c]);};
 const before=points.map(([x,z])=>map(base,x,z).at(x,z));
 const after=points.map(([x,z])=>map(actual,x,z).at(x,z));
 expect(points).toHaveLength(193);
 const newlyBare=points.filter((_,k)=>before[k]===LAND.none&&after[k]===LAND.bare);
 expect(newlyBare.length).toBe(190);
 expect(after.every((kind,k)=>before[k]===LAND.none||before[k]===kind)).toBe(true);
 for(const [x,z] of newlyBare){const u=map(actual,x,z);expect(bareGround(u)!(x,z)).toBe(true);expect(standsOnLand(u,{x,z,offsetM:50})).toBe(false);}
 const [bx,bz]=newlyBare[0],si=Math.floor(bx/SQUARE_M),sj=Math.floor(bz/SQUARE_M);
 const beforePaint=paintSquare([base],1,si,sj),afterPaint=paintSquare([actual],1,si,sj);
 expect(afterPaint.colour.some((v,k)=>v!==beforePaint.colour[k])).toBe(true);
 expect(withObservedCover('different-route',data)).toBe(data);
 const [[x,z]]=points,ov=[LAND.wood,[[Math.round((x-i*LAND_CELL_M-20)/LAND_STEP_M),Math.round((z-j*LAND_CELL_M-20)/LAND_STEP_M),80,0,0,80,-80,0,0,-80]]] as const;
 const known=new OpenCell(withObservedCover(PHASE4_OBSERVED_ROUTE,{...data,land:[...data.land,ov]}));
 expect(map(known,x,z).at(x,z)).toBe(LAND.wood);
});

it('includes Copernicus attribution in the loaded Golden world credits without changing the route hash',async()=>{
 const world=await loadWorld(async input=>new Response(Uint8Array.from(readFileSync('assets/geodata/hwy1-golden-banff'+String(input)))),'hope-preview');
 expect(world.route.id).toBe(PHASE4_OBSERVED_ROUTE);
 expect(world.manifest.route.sha256).toBe('dd9c25c9feb9eb19a8158bdfd94c945a19781a1171d6bbfd2c50965d0000af51');
 expect(world.manifest.attribution).toContain(PHASE4_OBSERVED_ATTRIBUTION);
});
