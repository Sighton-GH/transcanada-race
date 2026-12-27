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
