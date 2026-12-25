import type {Settings} from '../app/settings';
/** The Touch section of the settings dialog. Its fields use the dialog's own data-setting handling. */
export function addTouchSettings(settings:Settings,root:ParentNode=document):void{
  const grid=root.querySelector('.settings-grid');if(!grid||grid.querySelector('.touch-settings'))return;
  const section=document.createElement('section');section.className='touch-settings';section.dataset.panel='pad';section.hidden=(grid as HTMLElement).dataset.current!==undefined&&(grid as HTMLElement).dataset.current!=='pad';
  section.innerHTML=`<h3>Touch controls</h3><p class="muted">On-screen controls appear when you touch the screen and hide when you drive with a keyboard or controller.</p>
   <label class="row"><span>Touch steering</span><select data-setting="touchSteering"><option value="pad" ${settings.touchSteering==='pad'?'selected':''}>Steering pad</option><option value="buttons" ${settings.touchSteering==='buttons'?'selected':''}>Left and right buttons</option></select></label>
   <label class="row range-row"><span>Steering pad sensitivity</span><input data-setting="touchSensitivity" type="range" min="0.5" max="2" step="0.05" value="${settings.touchSensitivity}"/><output>${settings.touchSensitivity.toFixed(2)}</output></label>`;
  // First on a touch screen, last beside a keyboard.
  if(document.documentElement.classList.contains('touch'))grid.prepend(section);else grid.append(section);
}
/** What each on-screen control does, above the key bindings, for someone who has no keyboard. */
export function addTouchHelp(root:ParentNode=document):void{
  const grid=root.querySelector('.bindings-grid');if(!grid||!document.documentElement.classList.contains('touch')||root.querySelector('.touch-help'))return;
  const help=document.createElement('section');help.className='touch-help';
  help.innerHTML=`<h3>On the screen</h3><ul><li><b>Steering pad</b> (left): put a thumb anywhere on it and slide left or right. The further you slide, the more the car turns.</li><li><b>Gas and brake</b> (right): hold. Slide towards the bottom edge to press more lightly. Hold the brake when stopped to reverse; gas goes forward again.</li><li><b>Nitro</b>: hold. It gives full gas too, so you can slide up from the gas.</li><li><b>Handbrake</b>: hold for tight turns.</li><li><b>Top buttons</b>: back on the road, camera, more actions, pause. More has the autopilot, support truck, repair, cruise, speed limiter, photo mode and full screen.</li><li>Tap the <b>map</b> to change its zoom.</li></ul><h3>With a keyboard</h3>`;
  grid.before(help);
}
