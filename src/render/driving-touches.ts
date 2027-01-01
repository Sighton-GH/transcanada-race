import type {MouseLook} from './mouse-look'

export function pinchPixels(old:number,next:number){
 return old>=8&&next>=8 ? 1000*Math.log(old/next) : 0
}

export function drivingTouches(canvas:HTMLElement,look:MouseLook,seat:()=>boolean|null){
 let a=-1,b=-1,x=0,y=0,u=0,v=0,own=0
 const clear=()=>{if(a!==-1&&look.ownsHold(own))look.release();a=b=-1}
 function down(e:PointerEvent){
  if(e.pointerType!=='touch'||seat()===null)return
  if(!look.ownsHold(own))clear()
  if(b!==-1||e.pointerId===a||a===-1&&look.holding)return
  if(a===-1){a=e.pointerId;x=e.clientX;y=e.clientY;own=look.hold()}
  else{b=e.pointerId;u=e.clientX;v=e.clientY}
  try{canvas.setPointerCapture(e.pointerId)}catch{clear()}
 }
 function move(e:PointerEvent){
  if(e.pointerId!==a&&e.pointerId!==b)return
  const inside=seat()
  if(inside===null||!look.ownsHold(own)){clear();return}
  const before=Math.hypot(x-u,y-v)
  if(b===-1)look.drag(e.clientX-x,e.clientY-y,inside)
  if(e.pointerId===a){x=e.clientX;y=e.clientY}else{u=e.clientX;v=e.clientY}
  if(b!==-1)look.scroll(pinchPixels(before,Math.hypot(x-u,y-v)),inside)
 }
 function up(e:PointerEvent){
  if(e.pointerId===a){
   if(b===-1){clear();return}
   a=b;x=u;y=v;b=-1
  }else if(e.pointerId===b)b=-1
 }
 const stop=new AbortController(),options={signal:stop.signal}
 canvas.addEventListener('pointerdown',down,options)
 canvas.addEventListener('pointermove',move,options)
 canvas.addEventListener('pointerup',up,options)
 canvas.addEventListener('pointercancel',up,options)
 canvas.addEventListener('lostpointercapture',up,options)
 if(typeof window!=='undefined')window.addEventListener('blur',clear,options)
 return ()=>{clear();stop.abort()}
}
