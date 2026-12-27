export function incidence(normal:number,slide:number){
 const t=Math.min(1,Math.max(0,(Math.atan2(normal,slide)*180/Math.PI-10)/20));
 return t*t*(3-2*t);
}
export function crushImpulse(depth:number,closing:number,mass:number,dt:number){
 // Absorb compression only. Never reverse the pair with a secondary impulse.
 return mass*Math.min(Math.max(0,closing)*.35,dt*(900*Math.max(0,depth)+32*Math.max(0,closing)));
}
export class ContactLoad{
 time=-Infinity; sum=0; weight=0; lastReport=0;
 add(now:number,dv:number,normal:number,slide:number,material:number,impulse:boolean){
  if(now-this.time>.075||now<this.time){
   this.sum=this.lastReport=0;
   this.weight=incidence(normal,slide);
  }
  this.time=now;
  const prior=this.sum;
  this.sum+=dv;
  const load=impulse?dv*material/44:(this.sum*this.sum-prior*prior)/1150;
  return (.045+.955*this.weight)*load+Math.min(slide,60)*dv*.000018;
 }
}

/** The solver can spread one wall strike over multiple steps. Flush once
 * contact goes quiet, or early for a penetrating hit or a sustained scrape. */
export class WallLoad {
 first:number;
 last:number;
 sum=0;
 constructor(time:number){this.first=this.last=time;}
 add(now:number,axial:number){
  this.last=now;this.sum+=Math.max(0,axial);
 }
 ready(now:number){return this.sum>=12||now-this.last>.075||now-this.first>=.18}
}
