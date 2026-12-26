import {appendFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {PhysicsWorld} from '../src/app/physics-world';
import {createVehicleState,IDLE_INPUT} from '../src/vehicles';

const report=process.env.IMPACT_COST;
const flat={positions:new Float32Array([-200,0,-100,200,0,-100,-200,0,1500,200,0,1500]),indices:new Uint32Array([0,2,1,1,2,3])};
// Shared body benchmark, without dispatcher or renderer. Same car, input,
// simulation clock and surface on the starting version and the joined game.
it.skipIf(!report)('measures police physics, pileups and concurrent tree strikes',async()=>{
 for(const scenario of [5,10,20,'pileup','forest'] as const){
  if(scenario==='forest'&&process.env.BEFORE_LAND)continue;
  const pile=scenario==='pileup',trees=scenario==='forest';
  const count=typeof scenario==='number'?scenario:pile?30:9;
  const player=createVehicleState('atlas-v16',{x:0,y:.6,z:0});
  player.speedMps=pile?65:35;
  const world=await PhysicsWorld.create(flat,null,player);
  try{
   const cars=[];
   for(let i=1;i<=count;i++){
    const car=createVehicleState('police-sedan',{x:trees?i*5:pile?((i-1)%3-1)*3:i*4,y:.6,z:pile?10+Math.floor((i-1)/3)*7:0});
    car.speedMps=pile?(i<=9?65:0):35;
    cars.push(world.addAgent('police-'+i,car));
   }
   if(trees)world.trees.addTile('stand',Array.from({length:10},(_,i)=>({x:i*5,y:0,z:15,heightM:6,fullHeightM:8,radiusM:.09,speciesIndex:0})));
   const samples=[];
   for(let tick=0;tick<480;tick++){
    const t=performance.now();world.step(IDLE_INPUT);const ms=performance.now()-t;
    if(tick>=30)samples.push(ms);
   }
   samples.sort((a,b)=>a-b);
   const damaged=cars.filter(c=>c.state.damage.structure>0).length;
   appendFileSync(report!,JSON.stringify({scenario,count,median:samples[225],p95:samples[427],max:samples[449],damaged,fallen:trees?world.trees.down.size:0})+'\n');
   if(pile)expect(damaged).toBeGreaterThan(5);
   if(trees)expect(world.trees.down.size).toBe(10);
  }finally{world.dispose();}
 }
},120000);
