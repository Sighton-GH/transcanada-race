import {it,expect,vi} from 'vitest'
import {MouseLook} from '../src/render/mouse-look'
import {drivingTouches} from '../src/render/driving-touches'

for(const seat of [true,false])it('G08 pinch and release in the '+(seat?'seat':'chase camera'),()=>{
 vi.stubGlobal('window',new EventTarget())
 const surface=Object.assign(new EventTarget(),{setPointerCapture:vi.fn()}),look=new MouseLook()
 const send=(type:string,id:number,x:number)=>surface.dispatchEvent(Object.assign(new Event(type),{
  pointerType:'touch',pointerId:id,clientX:x,clientY:24
 }))
 const dispose=drivingTouches(surface as unknown as HTMLElement,look,()=>seat)
 try{
  send('pointerdown',1,50);send('pointermove',1,60)
  const before=look.yaw
  send('pointerdown',2,160);send('pointermove',2,190)
  look.update(.1,0,false)
  expect(look.zoom[seat?'seat':'outside']).toBeLessThan(1)
  expect(look.yaw).toBe(before)
  send('pointerup',1,60);send('pointermove',2,190)
  expect(look.yaw).toBe(before)
  send('pointercancel',2,190);expect(look.holding).toBe(false)
 }finally{dispose();vi.unstubAllGlobals()}
})
