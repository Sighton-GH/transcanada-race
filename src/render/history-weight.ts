/** Current-frame share. Reject history after a cut or a coordinate rebase. */
export function currentShare(deltaSquared:number,dt:number,cut:boolean){
 if(cut||dt>.09||deltaSquared>100||!(dt>0))return 1
 return Math.min(.72,.15+Math.sqrt(deltaSquared)/dt*.004)
}
