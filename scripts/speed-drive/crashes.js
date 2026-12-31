/* global game, r, log */
// js=scripts/speed-drive/crashes.js view=chase: throws the car at other cars and off the road, and tells what each blow cost.
await game.setAutopilot(false);
const steps=[],pictures=[],timed=(o,key,list)=>{const f=o[key].bind(o);o[key]=(...a)=>{const at=performance.now();try{return f(...a);}finally{list.push([at,performance.now()-at]);}};};
timed(game.clock,'step',steps);timed(r,'drawFrame',pictures);
let built=0;for(const key of ['createRenderPipeline','createRenderPipelineAsync']){const f=r.engine._device[key].bind(r.engine._device);r.engine._device[key]=d=>{built++;return f(d);};}
const most=(list,from)=>Math.round(Math.max(0,...list.filter(x=>x[0]>=from).map(x=>x[1])));
for(let i=0;i<8&&game.mode==='driving';i++){
 const car=game.vehicle,p=car.position,from=performance.now(),before=built,hits=game.physics.impactCount;
 car.damage.structure=Math.min(.2,car.damage.structure);let x=Math.sin(car.heading+(i%4<2?1.2:-1.2)),z=Math.cos(car.heading+(i%4<2?1.2:-1.2)),kind='off the road';
 if(i%2===0){let near=null,far=80;for(const s of game.physicalAgents.states.values()){const d=Math.hypot(s.position.x-p.x,s.position.z-p.z);if(d>4&&d<far){far=d;near=s.position;}}
  if(near){x=(near.x-p.x)/far;z=(near.z-p.z)/far;kind='at a car';}}
 game.physics.body.setLinvel({x:x*34,y:.5,z:z*34},true);await new Promise(done=>setTimeout(done,3500));
 log(kind,'hits',game.physics.impactCount-hits,'longest step',most(steps,from),'ms, longest picture',most(pictures,from),'ms, pipelines',built-before);
}
