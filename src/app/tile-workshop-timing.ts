export class TileTimer{
  readonly times:Record<string,number>={};
  private last:number;
  constructor(private clock=()=>performance.now()){this.last=clock();}
  mark(step:string){
    const now=this.clock();
    this.times[step]=(this.times[step]??0)+now-this.last;
    this.last=now;
  }
}
