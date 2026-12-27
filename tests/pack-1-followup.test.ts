import {expect,it} from 'vitest'
import {LampPose} from '../src/render/lamp-pose'
import {Quaternion,Vector3} from '@babylonjs/core/Maths/math.vector'
it('keeps rolled vehicles and lamps aligned',()=>{
 const pose=new LampPose(),q=Quaternion.FromEulerAngles(.15,1.8,.65)
 pose.orient(q)
 for(const [axis,expected] of [[pose.forward,Vector3.Forward()],[pose.right,Vector3.Right()],[pose.up,Vector3.Up()]] as const){
  const v=expected.applyRotationQuaternion(q)
  expect(Vector3.Distance(v,Vector3.FromArray(axis))).toBeLessThan(.00001)
 }
})
import {NullEngine} from '@babylonjs/core/Engines/nullEngine'
import {Scene} from '@babylonjs/core/scene'
import {stageFacade} from '../src/render/facades'
import {FacadeWriter} from '../src/world/facade-mesh'
it('can cancel in the middle of a facade without orphaning a mesh',async()=>{
 const engine=new NullEngine(),scene=new Scene(engine),data=new FacadeWriter('test',false).finish()
 try{
  let steps=0
  await expect(stageFacade(scene,data,async()=>{if(++steps===2)throw Error('cancel')})).rejects.toThrow('cancel')
  expect(scene.meshes.length).toBe(0)
 }finally{scene.dispose();engine.dispose()}
})
