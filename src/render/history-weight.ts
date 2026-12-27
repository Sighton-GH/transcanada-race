/** Current-frame share. Reject history after a cut or a coordinate rebase. */
export function currentShare(deltaSquared:number,dt:number,cut:boolean){
 if(cut||dt>.09||deltaSquared>100||!(dt>0))return 1
 return Math.min(.72,.15+Math.sqrt(deltaSquared)/dt*.004)
}

/** Transparent particles have no depth velocity. Raise rejection on changed pixels only. */
export function particleResponse(rain:number,sprayers:number){
 return Math.min(1,Math.max(0,rain)+(sprayers>0?.65:0))
}
