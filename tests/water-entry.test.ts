import { expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { VEHICLES, createVehicleState } from '../src/vehicles';

const flat = (z: number, h: number) => ({
  positions: new Float32Array([-50,h,z, 50,h,z, -50,h,400, 50,h,400]),
  indices: new Uint32Array([0,2,1,1,2,3]),
});

it('keeps the flooding timer through the first bob but allows driving through shallow water', async () => {
  const def = VEHICLES[0]!;
  for (const depth of [.12, 1.5]) for (const kmh of [30, 60, 120]) {
    const state = createVehicleState(def, {x:0, y:def.cogHeightM, z:-1});
    const world = await PhysicsWorld.create(null, flat(-50, 0), state);
    try {
      for (let i = 0; i < 120; i++) world.step({throttle:0, brake:1, steer:0});
      world.water.add(flat(0, depth), {x:0,y:0,z:0});
      world.body.setLinvel({x:0,y:0,z:kmh/3.6}, true);
      let entry = -1, count = 0, recovery = 0;
      for (let i = 0; i < 750; i++) {
        world.step({throttle:0, brake:0, steer:0});
        if (world.splash) { count++; entry = i; }
        if (world.sunk) { recovery = (i-entry+1)/120; break; }
      }
      expect(count).toBe(1);
      expect(recovery).toBe(depth > 1 ? 5 : 0);
    } finally { world.dispose(); }
  }
});

it('recovers a submerged physical agent without arming the player recovery',async()=>{
  const def=VEHICLES[0]!;
  const player=createVehicleState(def,{x:0,y:def.cogHeightM,z:-15});
  const world=await PhysicsWorld.create(null,flat(-50,0),player);
  try {
    world.addAgent('river-traffic',createVehicleState(def,{x:0,y:def.cogHeightM,z:15}));
    world.water.add(flat(0,1.5),{x:0,y:0,z:0});
    for(let i=0;i<625;i++)world.step({throttle:0,brake:1,steer:0});
    expect(world.getAgent('river-traffic')?.sunk).toBe(true);
    expect(world.sunk).toBe(false);
    expect(world.splash).toBeNull();
  }finally{world.dispose();}
});
