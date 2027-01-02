export const photoOptions={lens:32,aim:.2,hours:0,focus:0}
export function photoValue(key:keyof typeof photoOptions,n:number){
 if(key==='focus'&&n===0)return 'Off'
 return key==='lens'?n+' mm':(key==='hours'&&n>0?'+':'')+n.toFixed(1)+(key==='hours'?' h':' m')
}
export function photoControls(parent:HTMLElement,signal:AbortSignal){
 const defaults={...photoOptions}
 const fields:HTMLInputElement[]=[],reset=document.createElement('button')
 for(const key of ['lens','aim','hours','focus'] as const){
  const label=document.createElement('label'),input=document.createElement('input')
  label.textContent=key==='focus'?'Focus (m, 0 off)':key==='lens'?'Lens (mm)':key==='aim'?'Aim height (m)':'Time shift (h)'
  input.type='range';input.min=key==='focus'?'0':key==='lens'?'16':key==='aim'?'-1':'-12'
  input.max=key==='focus'?'80':key==='lens'?'105':key==='aim'?'3':'12'
  input.step=key==='lens'?'1':'.1';input.value=String(photoOptions[key])
  const value=document.createElement('output')
  const refresh=()=>{
   photoOptions[key]=input.valueAsNumber
   value.value=photoValue(key,input.valueAsNumber)
   input.setAttribute('aria-valuetext',value.value)
   // Nothing to put back while all is as it was.
   reset.disabled=fields.every(field=>field.value===field.defaultValue)
  }
  input.id='photo-'+key;label.htmlFor=input.id;value.setAttribute('for',input.id)
  input.defaultValue=String(defaults[key]);fields.push(input)
  input.addEventListener('input',refresh,{signal});refresh()
  label.append(value,input);parent.append(label)
 }
 reset.type='button';reset.textContent='Reset lens and light'
 reset.addEventListener('click',()=>{
  for(const field of fields){field.value=field.defaultValue;field.dispatchEvent(new Event('input'))}
 },{signal})
 parent.append(reset)
}

export const garageCamera:{view:'whole'|'wheel'|'paint'}={view:'whole'}
export function garageViews(parent:HTMLElement){
 const controls=document.createElement('div')
 controls.className='tiles';controls.role='group';controls.ariaLabel='Garage camera'
 for(const view of ['whole','wheel','paint'] as const){
  const b=document.createElement('button')
  b.type='button';b.className='tile';b.textContent=view==='whole'?'Whole car':view==='wheel'?'Front wheel':'Bodywork'
  b.setAttribute('aria-current',String(view===garageCamera.view))
  b.onclick=()=>{
   garageCamera.view=view
   for(const item of controls.children)item.setAttribute('aria-current',String(item===b))
  }
  controls.append(b)
 }
 parent.prepend(controls)
}
/** The certificate belongs to the live arrival, not an imported or scrubbed replay.
 * A GPU-blocked finish can still owe its first drawable live frame. */
export class ArrivalFrameGate{
 private arrived=false;private pending=false;
 observe(finished:boolean,replaying:boolean):boolean{
  if(replaying)return false;
  if(finished&&!this.arrived)this.pending=true;
  const clear=!finished&&this.arrived;
  if(!finished)this.pending=false;
  this.arrived=finished;
  return clear;
 }
 capture(replaying:boolean,draw:()=>void):boolean{
  if(replaying||!this.pending)return false;
  draw();this.pending=false;return true;
 }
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
