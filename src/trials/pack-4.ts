export const choices = {
  review:{default:'now',now:'Pack 3 defaults',a:'Stricter site, lot, cover, channel and taper rules'},
  tiles:{default:'now',now:'Single worker',a:'Two workers by tile identity',b:'Near surfaces before distant batches',c:'Versioned IndexedDB return trips'},
  farms:{default:'now',now:'Stored field bearings',a:'Polygon rows, irrigation rings and forest openings'},
  protection:{default:'now',now:'Existing structure profiles',a:'Capped rails, portal feet, netting and shed deflectors'},
  buildings:{default:'now',now:'Painted openings',a:'Mesh frames and sills',b:'Instanced trim blocks',c:'Relief shading and entrance geometry'},
  streets:{default:'now',now:'Town walks and lamps',a:'Draped crossings and solid furniture'},
  ground:{default:'now',now:'Existing terrain',a:'Stitched ditch and crest strips',b:'Grade adaptive triangles',c:'Repeated rock ledges'},
  density:{default:'now',now:'Current graphics profile',a:'Minimum',b:'Low',c:'Medium',d:'High',e:'Ultra',f:'Extreme'},
  junction:{default:'now',now:'Trim highway contacts only',a:'Union lane faces with constrained boundaries',b:'Rank and weld contacts',c:'Subdivide junction approaches before welding'},
  water:{default:'now',now:'Terrain corners',a:'Adaptive outline grid',b:'Distance ribbons for narrow channels and polygon fills',c:'Insert bank vertices before terrain clipping',d:'Scan exact rings and extrude course ribbons',e:'Pool riffles and expose gravel shoals on a two metre sheet',f:'Union lakes and buffered tributaries on a shared elevation datum',g:'Clip the unified sheet against individual terrain faces at tile seams',h:'Grade both approaches into a continuous multi-barrel culvert',i:'Split channel faces on a shared two metre height lattice',j:'Clip blocked sheet margins and grade culverts on the shared lattice'},
} as const;
export function selectPack4(query:string){
  const out={} as Record<keyof typeof choices,string>;
  const args=new URLSearchParams(query).get('try')?.split(',')??[];
  for(const key of Object.keys(choices) as (keyof typeof choices)[]){
    const v=args.find(s=>s.startsWith(key+':'))?.slice(key.length+1);
    out[key]=v && /^(now|[a-z])$/.test(v)&&Object.hasOwn(choices[key],v)?v:choices[key].default;
  }
  return out;
}
export const pack4=selectPack4(globalThis.location?.search??'');

let automaticTier=2;
export function setGroundTier(detail:number){
  automaticTier=Math.max(0,Math.min(5,Math.trunc(detail)));
}
export function groundTier(){
  const forced='abcdef'.indexOf(pack4.density);
  return forced<0?automaticTier:forced;
}
