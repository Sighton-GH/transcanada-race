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
