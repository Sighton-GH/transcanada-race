import { expect, it } from 'vitest';
import { droveIntoContact, PhysicsWorld } from '../src/app/physics-world';
import { createVehicleState, IDLE_INPUT } from '../src/vehicles';

const v = (z: number, x = 0) => ({x, y: 0, z});
it('compares both approaches before rebound, including reversing and sideswipes', () => {
  expect(droveIntoContact(v(0), v(-22), v(-1))).toBe(false);
  expect(droveIntoContact(v(20), v(40), v(1))).toBe(false);
  expect(droveIntoContact(v(40), v(20), v(-1))).toBe(true);
  expect(droveIntoContact(v(-5), v(0), v(1))).toBe(true);
  expect(droveIntoContact(v(30), v(30,-6), v(0,-1))).toBe(false);
  expect(droveIntoContact(v(30,6), v(30), v(0,-1))).toBe(true);
});
it.each([true,false])('assigns responsibility and damages both cars when the player is behind = %s',async behind=>{
  const flat={positions:new Float32Array([-50,0,-50,50,0,-50,-50,0,50,50,0,50]),indices:new Uint32Array([0,2,1,1,2,3])};
  const player=createVehicleState('atlas-v16',{x:0,y:.6,z:behind?0:10});
  const other=createVehicleState('traffic-sedan',{x:0,y:.6,z:behind?10:0});
  (behind?player:other).speedMps=22;
  const world=await PhysicsWorld.create(flat,null,player);
  try {
    const agent=world.addAgent('other',other);
    for(let i=0;i<90&&!world.lastImpact;i++)world.step(IDLE_INPUT);
    expect(world.lastImpact?.atFault).toBe(behind);
    expect(player.damage.structure).toBeGreaterThan(0);
    expect(agent.state.damage.structure).toBeGreaterThan(player.damage.structure);
  } finally { world.dispose(); }
});
