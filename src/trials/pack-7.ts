export const choices = {
  carry:{default:'now',now:'Pack 4 baseline',a:'Check full irrigation circles and catch fence tie-ins',b:'Also constrain triangular parking slope in all directions'},
  parcels:{default:'now',now:'Pack 4 baseline',a:'Quantized render parcels with octahedral normals',b:'128 m terrain blocks with independent visual detail',c:'Packed terrain blocks',d:'Cancellable per-part transfer and shared immutable topology'},
  civic:{default:'now',now:'Pack 4 baseline',a:'Mapped benches, play equipment and crossings',b:'Add industrial and recreation site equipment',c:'Fit distinctive features to mapped grounds and suppress inferred crossings'},
  mouth:{default:'now',now:'Pack 4 baseline',a:'Weld short edges on the clipped union',b:'Weld with draped paint and paired gore stripes',c:'Curved ramp stations with constrained cuts and rumble tabs'},
  homes:{default:'now',now:'Pack 4 baseline',a:'Street-facing steps and bays plus simple background',b:'Add carports and simplify from 130 m',c:'Regional street fronts and thin-instance background shells'},
  parking:{default:'now',now:'Pack 4 baseline',a:'Traffic hulls with six-sided tyres',b:'Finer traffic silhouettes and winter covers',c:'Group by model with movable ranges and rest-stop rigs'},
  rock:{default:'now',now:'Pack 4 baseline',a:'Ten faceted lithologies with stepped crowns',b:'Dense near ledges with weathering',c:'Stack stones on measured crown triangles'},
  canyon:{default:'now',now:'Pack 4 baseline',a:'Projected error with horizon rejection',b:'Layered bench and talus relief',c:'Reserve more terrain budget for cliff outcrops',d:'Horizon-ranked gully refinement and talus stacks'},
  bank:{default:'now',now:'Pack 4 baseline',a:'Refine the ground strip at the mapped bank',b:'Cut interpolated outline in fragment shader',c:'Strip within 100 m and shader beyond'},
  support:{default:'now',now:'Pack 4 baseline',a:'Retain confined fills and bridge deep hollows',b:'Earlier deck transition and flatter grass banks',c:'Mapped brook pipes and high bank barriers'},
  ride:{default:'now',now:'Pack 4 baseline',a:'Projected network least squares',b:'Nonuniform smoothing spline at held crossings',c:'Repair only 125 m around excessive grade or bend',d:'Joint grade and curvature projection with shared moving junctions'},
  land:{default:'now',now:'Pack 4 baseline',a:'Offline shared 16 m lattice with runtime fallback',b:'Sample both DEMs continuously',c:'Suppress secondary ownership at bends',d:'Clip both packages to shared survey transect'},
} as const;
export function select(query:string){
  const args=new URLSearchParams(query).get('try')?.split(',')??[];
  const result={} as Record<keyof typeof choices,string>;
  for(const key of Object.keys(choices) as (keyof typeof choices)[]){
    const value=args.find(v=>v.startsWith(key+':'))?.slice(key.length+1);
    result[key]=value && value!=='default' && Object.hasOwn(choices[key],value)?value:choices[key].default;
  }
  return result;
}
export const pack7=select(globalThis.location?.search??'');
