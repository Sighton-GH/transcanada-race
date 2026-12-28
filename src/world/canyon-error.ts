export function projectedError(length:number,slope:number,range:number,visible:boolean){
  if(!visible||slope<.22)return 0;
  // 1080p at approximately 60 degrees vertical field of view.
  return 935*length*Math.min(1,slope)*.14/Math.max(8,range);
}
export function cliffLayer(x:number,z:number,height:number,d:number){
  const strike=.18*x+.09*z;
  const bed=height/4+.24*Math.sin(strike*.44);
  const ledge=Math.tanh(5*Math.sin(2*Math.PI*bed));
  const chute=Math.pow(Math.max(0,Math.cos(strike*.6+.17*Math.sin(height*.4))),8);
  const cone=Math.max(0,1-Math.abs(height-2)/6)*Math.max(0,1-d/42);
  const apron=cone*(.8+chute*2.1);
  return Math.min(1,Math.max(0,(d-4)/8))*Math.max(0,Math.min(1,(180-d)/28))*
    (.34*ledge+.08*Math.sin(43*bed)-chute*.95+apron);
}
