/** Ground-fixed surface texture. The two oblique wavelengths avoid stripes parallel to either world axis. */
export function patchGrip(ground:boolean, shoulder:boolean, strip:boolean, wet:number, speed:number, x:number,z:number){
  if(ground)return .54-.11*wet;
  if(shoulder)return .68-.07*wet;
  if(strip)return .9-.06*wet;
  if(wet<.65||speed<12)return 1;
  const pool=Math.max(0,Math.sin(.37*x+.29*z)+Math.cos(.81*z-.56*x)-1.55);
  return 1-pool*(wet-.65)*Math.min(1.8,(speed-12)*.065);
}
