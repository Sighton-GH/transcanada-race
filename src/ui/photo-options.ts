export const photoOptions={lens:32,aim:.2,hours:0,focus:0}
export function photoControls(parent:HTMLElement,signal:AbortSignal){
 for(const key of ['lens','aim','hours','focus'] as const){
  const label=document.createElement('label'),input=document.createElement('input')
  label.textContent=key==='focus'?'Focus (m, 0 off)':key==='lens'?'Lens (mm)':key==='aim'?'Aim height (m)':'Time shift (h)'
  input.type='range';input.min=key==='focus'?'0':key==='lens'?'16':key==='aim'?'-1':'-12'
  input.max=key==='focus'?'80':key==='lens'?'105':key==='aim'?'3':'12'
  input.step=key==='lens'?'1':'.1';input.value=String(photoOptions[key])
  input.addEventListener('input',()=>{photoOptions[key]=input.valueAsNumber},{signal})
  label.append(input);parent.append(label)
 }
}

export const garageCamera:{view:'whole'|'wheel'|'paint'}={view:'whole'}
export function garageViews(parent:HTMLElement){
 const controls=document.createElement('div')
 controls.className='tiles';controls.role='group';controls.ariaLabel='Garage camera'
 for(const view of ['whole','wheel','paint'] as const){
  const b=document.createElement('button')
  b.type='button';b.className='tile';b.textContent=view==='whole'?'Whole car':view==='wheel'?'Front wheel':'Bodywork'
  b.setAttribute('aria-pressed',String(view===garageCamera.view))
  b.onclick=()=>{
   garageCamera.view=view
   for(const item of controls.children)item.setAttribute('aria-pressed',String(item===b))
  }
  controls.append(b)
 }
 parent.prepend(controls)
}
const arrivals=new WeakMap<HTMLCanvasElement,HTMLCanvasElement>()
export function finishPhoto(source:HTMLCanvasElement){
 const shot=document.createElement('canvas')
 shot.width=640;shot.height=Math.max(1,Math.round(640*source.height/Math.max(1,source.width)))
 shot.getContext('2d')?.drawImage(source,0,0,shot.width,shot.height)
 arrivals.set(source,shot)
 return shot
}
export function arrivalPhoto(source:HTMLCanvasElement){return arrivals.get(source)??source}
export function clearArrival(source:HTMLCanvasElement){arrivals.delete(source)}
