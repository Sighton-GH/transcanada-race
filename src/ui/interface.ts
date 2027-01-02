import {arrivalPhoto,garageViews,photoControls} from './photo-options';
import {trials as pack} from '../trials/pack-6';
import {aheadAlert,dispatch} from '../ai/dispatch';
import { policeMarker } from '../ai/speed-check';
import {CAR_OUTLINES} from './car-outlines';
import {drawnWeather,skyCover,skyUtcMs} from '../race/drive-look';
import type {Season,TimeOfDayMode} from '../race/types';
import {copyShortcut,isMobileDevice} from '../app/device';
import {resolutionChoices,thisScreen} from '../render/resolution';
import {AUTOPILOT_KMH,arrowAlternateConflict,DEFAULT_BINDINGS,keyLabel,QUALITY_NAMES} from '../app/settings';
import type {Action,Settings} from '../app/settings';
import {VEHICLES,getVehicleDefinition,TUNING_LIMITS,TUNING_PRESETS,PRESET_NAMES,presetOf,STOCK_TUNING,estimateSetup,estimateVehicle,damageScore,durabilityPercent,inHeatLimp,WEAR_WARN,worstWear} from '../vehicles';
import type {VehicleState,VehicleTuning} from '../vehicles';
import {nitroGauge,type NitroDriverInput} from './nitro-gauge';
import {heldBack,slowReason} from './slow-reason';
import {getStandings,formatMoney,isRace} from '../race';
import type {CampaignState,CountdownCue} from '../race';
import {GamepadMenu,moveFocus,FOCUSABLE,type FocusDirection} from './gamepad-menu';
import {HOPE_SCORING_CHAINAGE_M,type WorldRoute,type WorldManifest} from '../world/route';
import {localClock} from '../world/time-zones';
import {HOPE_HIGHWAY_1_OSM_ROADSIDE} from '../world/generated/hope-highway-1-osm-roadside';
import {nearestPlace,raceFinish,racePlaces,raceHud,type RaceSection} from '../race/legs';
import {JUMP_FINISH_ROOM_M} from '../race/jump';
import {HighwayMap,sliderStepKm} from './highway-map';
import {LAND_ATTRIBUTION,SatelliteMap} from './satellite-map';
import {repairCost} from '../app/repair';
import {fillCost,repairPriceText} from '../app/service-bill';
import {supportTruckHud} from '../app/support-truck';
import {pursuitStatusLabel} from '../ai/pursuit';
import {Minimap,MINIMAP_ZOOMS,mapZoomWords,type MinimapMarker,type MinimapZoom} from './minimap';
import {stationActionWords} from './station-action';
import {PlaceTracker,areaKindLabel,loadMinimapData,type MapArea} from './minimap-data';
import {HIGHWAY_1_MAP} from './generated/highway-1-map';
import {PAGE} from './page';
import {icon,type IconName} from './icons';
import {cardField,choiceField,choose,syncChoices} from './choices';
import {routeStrip} from './route-strip';
/** What the corner map needs to know of the world's police cars (src/ai/world-actors.ts). */
export interface MapTrafficActor {kind:string;parked?:boolean;status:string;vehicle:{position:{x:number;y:number;z:number}}}
/** The race the page drives: one stage over every mapped section (src/race/legs.ts). */
export interface UIRace {sections:readonly RaceSection[]}
/** What the menu says once when a saved key was moved because an arrow always drives (settings.ts movedBindings). */
export function bindingMovedNotice(moved:readonly {action:Action;was:string;now:string}[]):string|null {
  return moved.length?moved.map(({action,was,now})=>`${keyLabel(was)} always drives, so “${ACTION_LABELS[action]}” is now ${keyLabel(now)}.`).join(' '):null;
}
export const esc=(text:unknown)=>String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
/** The saved drive, for the menu's Continue line. */
export interface UISavedDrive {campaign:Pick<CampaignState,'progressM'|'elapsedS'|'status'|'mode'>;vehicle:Pick<VehicleState,'definitionId'>}
/** Towns named on the menu; the race passes many more. */
const MENU_PLACES=['Hope','Kamloops','Revelstoke','Golden','Lake Louise'];
/** Player-facing names of the bindable actions (controls dialog, remapping messages). */
export const ACTION_LABELS:Readonly<Record<Action,string>>={throttle:'Accelerate',brake:'Brake and reverse',left:'Steer left',right:'Steer right',handbrake:'Handbrake',brakeOnly:'Brake without reversing',nitro:'Nitro',reset:'Back on the road',gearUp:'Shift up',gearDown:'Shift down',performance:'Performance mode',cruise:'Cruise control',limiter:'Speed limiter',targetUp:'Raise target speed',targetDown:'Lower target speed',service:'Call the support truck',repair:'Repair the car (start or stop)',camera:'Change camera',autopilot:'Autopilot (Freeplay)',photo:'Photo mode',pause:'Pause or resume'};
const BINDING_GROUPS:readonly (readonly [string,readonly Action[]])[]=[['Driving',['throttle','brake','left','right','handbrake','brakeOnly','nitro','reset','gearUp','gearDown']],['Speed and support',['performance','cruise','limiter','targetUp','targetDown','service','repair']],['View and menus',['camera','autopilot','photo','pause']]];
const SCENERY_CHOICES=[['season','As the season'],['christmas','Christmas · snow and lights']] as const;
const SEASON_CHOICES=[['spring','Spring'],['summer','Summer'],['autumn','Autumn'],['winter','Winter']] as const;
const TIME_CHOICES=[['cycle','Day and night'],['day','Always day'],['night','Always night']] as const;
const MODE_CHOICES=[['campaign','Race','You against 15 rivals, with police on the road. You drive every metre yourself.'],['free-drive','Freeplay','Enjoy the scenery. The autopilot can drive, you choose police and rivals, and you can go to any place on the map.']] as const;
const POLICE_CHOICES=[['off','Off'],['relaxed','Relaxed'],['balanced','Balanced'],['relentless','Relentless']] as const;
export type PoliceChoice=typeof POLICE_CHOICES[number][0];
/** What each mode begins with: a race always has police. */
const POLICE_AT_FIRST:Readonly<Record<string,PoliceChoice>>={campaign:'balanced','free-drive':'off'};
/** A new drive starts in the morning and goes through the day and the night. */
const NEW_DRIVE_TIME:TimeOfDayMode='cycle';
const PERCENT=new Set(['master','engine','vehicles','ui','environment','music','siren','renderScale','textScale','deadzone']);
/** How a slider's value reads beside its label. */
export function sliderText(key:string,value:number):string{return PERCENT.has(key)?`${Math.round(value*100)}%`:key==='fov'?`${Math.round(value)}°`:value.toFixed(2);}
/** Above this the engine loses power (src/vehicles/limp.ts), so the HUD starts to show the temperature. */
const HOT_ENGINE_C=110;
/** How long the line on what held the car back stays after it is over. */
const HELD_LINE_MS=1500;
/** How the game marks a sound caption among its messages. */
const SOUND_CAPTION='[Sound] ';
/** How long a message stays up, the least time one gets before another takes its place, and how many can wait. */
const TOAST_MS=5500,TOAST_MIN_MS=1400,TOAST_QUEUE_MAX=3;
/** A message the HUD already says elsewhere, so a narrow screen may drop it (the autopilot's). */
type ToastKind='watch';
/** Race time during which a new drive shows the driving keys. */
const DRIVE_KEYS_S=30;
/** How long the keys along the bottom stay up after the mouse last moved, and at the start of a drive. */
const AWAKE_MS=4000,AWAKE_START_MS=9000;
/** Sections of the settings; the keyboard has a dialog of its own behind the same tabs. */
const SETTINGS_TABS=[['graphics','Graphics'],['sound','Sound'],['driving','Driving assists'],['comfort','Text and comfort'],['pad','Controller and touch'],['keys','Keyboard']] as const;
const GARAGE_TABS=[['cars','Cars'],['paint','Paint and wheels'],['tuning','Tuning']] as const;
const tabBar=(tabs:readonly (readonly [string,string])[],current:string,label:string)=>`<nav class="tabs" aria-label="${label}">${tabs.map(([id,name])=>`<button type="button" data-tab="${id}" ${id===current?'aria-current="true"':''}>${name}</button>`).join('')}</nav>`;
/** The car from the side, in its own shape; the paint comes from the swatch around it. */
const carShape=(id:string)=>{const car=CAR_OUTLINES[id]??CAR_OUTLINES['atlas-v16']!;return `<svg viewBox="0 0 150 50" aria-hidden="true"><path d="${car.body}"/><path fill="#171b1e" stroke="none" d="${car.glass}"/>${car.wheels.map(([x,y,r])=>`<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</svg>`;};
/** One line of a list of settings: its name, the control and its value. */
const rangeRow=(data:string,label:string,min:number,max:number,step:number,value:number,text:string)=>`<label class="row range-row"><span>${label}</span><input ${data} type="range" min="${min}" max="${max}" step="${step}" value="${value}"/><output>${text}</output></label>`;
export type UIAction=(action:string,value?:string)=>void;
const iconArrow=icon('arrow');
export function duration(seconds:number){return `${Math.floor(seconds/3600).toString().padStart(2,'0')}:${Math.floor(seconds/60%60).toString().padStart(2,'0')}:${Math.floor(seconds%60).toString().padStart(2,'0')}`;}
/** Selector that finds the same control again after its dialog was redrawn. */
function focusKey(element:Element|null):string|null{
 if(!(element instanceof HTMLElement))return null;if(element.id)return `#${element.id}`;
 for(const name of ['choose','tab','action','setting','tune','cosmetic'] as const){const value=element.dataset[name];if(value)return `[data-${name}="${value}"]${element.dataset.value?`[data-value="${element.dataset.value}"]`:''}${element.dataset.for?`[data-for="${element.dataset.for}"]`:''}`;}
 return null;
}
/** What the renderer and Babylon say when the browser gives them no 3D graphics at all. */
const NO_3D_GRAPHICS=/WebGL ?2? (is unavailable|not supported)|(unable|failed) to (create|initialize) (a )?WebGL/i;
/** What the browser says when it refuses WebAssembly: the physics engine is a WASM module, and a browser from before 2022 or a Content Security Policy without 'wasm-unsafe-eval' will not run it. */
const NO_WEBASSEMBLY=/WebAssembly|wasm|CompileError|LinkError|unsafe-eval/i;
export class GameUI {
 /** Why the better graphics engine was not used (src/render/renderer.ts): said in the pause menu, not over a new player's first drive. */graphicsNote='';
 canvas:HTMLCanvasElement;private app:HTMLElement;private menu:HTMLElement;private hud:HTMLElement;private overlay:HTMLElement;private toastElement:HTMLElement;private toastTimer=0;private toastQueue:{text:string;kind?:ToastKind}[]=[];private toastUntil=0;
 private abort=new AbortController();private previousFocus:HTMLElement|null=null;private minimap:Minimap|null=null;private mapCostMs=0;private mapEveryMs=33;private mapZoom:MinimapZoom='near';private lastMap=0;private mapLoad:Promise<void>|null=null;private readonly places=new PlaceTracker();private currentArea:MapArea|null=null;private signTimer=0;private mapKeyFree=true;
 /** World actors for police markers on the corner map; set by the game. */
 mapTraffic:(()=>Iterable<MapTrafficActor>)|null=null;
 /** Horseshoe Bay longitude, used until a route is loaded. */
 private static readonly START_LON_DEG=-123.272;
 /** The drive Continue would open, and the camera in use; set by the game. */
 /** The size the 3D picture is drawn at now, for the resolution setting. */ drawnSize:(()=>{width:number;height:number}|undefined)|null=null;
 /** How far the land is drawn now, in metres, for the render distance setting. */ viewDistanceM:(()=>number|undefined)|null=null;
 savedGame:(()=>UISavedDrive|null)|null=null;cameraMode:(()=>string)|null=null;
 /** The tab last open in each dialog that has them. */
 private readonly tabs:Record<string,string>={settings:'graphics',garage:'cars'};
 /** Answers given in New drive, kept while the player looks at the cars. */
 private startAnswers:Record<string,string>|null=null;private backToStart=false;private openTab=false;
 private awake=false;private awakeUntil=0;private captionTimer=0;
 private hopeApproach=false;
 private hopeDrive=false;
 private race:UIRace|null=null;
 private lastGear=-1;private showUntil=0;private lastPaint='';
 private lastHud=0;/** Where the car was at the last look, for the pause menu. */ private progressM:number|null=null;/** Price of the fill under way, and whether the car stands at the pumps; set by the game each step. */ bill:string|null=null;atStation=false;/** Next fuel or charging stop, set by the game each step. */ stationHint:string|null=null;/** The line names the truck because no stop ahead sells this car's energy: it has no price to add. */ stationHintTruck=false;private route:WorldRoute|null=null;private started=false;modal='';
 constructor(private readonly action:UIAction){
  this.app=document.querySelector('#app')!;
  this.app.innerHTML=PAGE;
  this.app.dataset.hud=pack.hud;
  photoControls(this.app.querySelector<HTMLElement>('#photo-tools')!,this.abort.signal);
  this.canvas=this.app.querySelector('#world')!;this.setupMinimap();this.menu=this.app.querySelector('#menu')!;this.hud=this.app.querySelector('#hud')!;this.overlay=this.app.querySelector('#overlay')!;this.toastElement=this.app.querySelector('#toast')!;
  this.app.addEventListener('click',e=>{const pressed=(e.target as Element).closest<HTMLButtonElement>('[data-choose],[data-tab]');if(pressed){if(pressed.dataset.tab)this.showTab(pressed.dataset.tab);else choose(this.overlay,pressed);return;}const b=(e.target as Element).closest<HTMLElement>('[data-action]');if(!b||b instanceof HTMLButtonElement&&b.disabled)return;e.preventDefault();if(b.dataset.action==='saves')this.saves();else this.action(b.dataset.action!,b.dataset.value);if(this.hud.contains(b))b.blur();},{signal:this.abort.signal});
  // The arrow keys move between buttons and links; fields keep them for their own values.
  this.app.addEventListener('keydown',e=>{const direction=/^Arrow(Up|Down|Left|Right)$/.exec(e.key)?.[1]?.toLowerCase() as FocusDirection|undefined,root=this.menuRoot();if(!direction||!root||!(e.target instanceof HTMLButtonElement||e.target instanceof HTMLAnchorElement))return;if(moveFocus(root,direction))e.preventDefault();},{signal:this.abort.signal});
  this.gamepad=new GamepadMenu({root:()=>this.menuRoot(),back:()=>{if(this.modal&&this.overlay.querySelector('[data-action="close"]'))this.action('close');else if(!this.menu.hidden)return;else this.action('pause');},start:()=>{if(!this.unattended()&&this.menu.hidden&&(!this.modal||this.modal==='pause'))this.action('pause');},zoom:direction=>{if(this.modal==='map')this.highwayMap?.step(direction);}});
  this.app.addEventListener('change',e=>{const id=(e.target as Element).id;if(id==='start-mode')this.syncStartMode();else if(id==='start-scenery'||id==='pause-scenery')this.syncScenery(id==='start-scenery'?'start':'pause');if(id==='start-mode'||id==='start-difficulty')this.policeHint();if(id.startsWith('start-')||id.startsWith('pause-'))syncChoices(this.overlay);},{signal:this.abort.signal});
  // Another quality or distance can change what Automatic draws: say the new figure once it is applied.
  this.overlay.addEventListener('change',e=>{if(!['quality','renderDistanceM','resolutionLines','renderScale'].includes((e.target as HTMLElement).dataset.setting??''))return;window.setTimeout(()=>{this.sayResolution();const line=this.overlay.querySelector('#view-distance-now'),field=this.overlay.querySelector<HTMLSelectElement>('[data-setting="renderDistanceM"]');if(line&&field)line.textContent=this.viewDistanceText(Number(field.value));},0);},{signal:this.abort.signal});
  const fullscreen=this.app.querySelector<HTMLElement>('#fullscreen-button')!;document.addEventListener('fullscreenchange',()=>{fullscreen.textContent=document.fullscreenElement?'Leave full screen':'Full screen';},{signal:this.abort.signal});
  // The keys along the bottom come up with the mouse and step back once it rests.
  this.app.addEventListener('pointermove',e=>{if(e.pointerType!=='touch'&&!this.hud.hidden)this.wake(AWAKE_MS);},{signal:this.abort.signal,passive:true});
  this.overlay.addEventListener('keydown',e=>{if(e.key!=='Tab')return;const items=[...this.overlay.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(item=>item.tabIndex>=0);if(!items.length)return;const first=items[0]!,last=items[items.length-1]!;if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}},{signal:this.abort.signal});
 }
 /** The autopilot is watched from another window: the controller belongs to whatever the player does there. */
 unattended:()=>boolean=()=>false;
 private readonly gamepad:GamepadMenu;private savedDrive=false;private mapSize:{width:number;height:number}|null=null;private mapObserver:ResizeObserver|null=null;
 private readonly nodes=new Map<string,HTMLElement>();private readonly shown=new Map<string,string>();
 /** HUD elements are looked up once; they live as long as the page. */
 private node(selector:string):HTMLElement{let found=this.nodes.get(selector);if(!found){found=this.app.querySelector<HTMLElement>(selector)!;this.nodes.set(selector,found);}return found;}
 /** Writes text only when it changed, so a steady HUD costs no layout. */
 private text(selector:string,value:string){if(this.shown.get(selector)===value)return;this.shown.set(selector,value);this.node(selector).textContent=value;}
 private toggle(selector:string,visible:boolean){const element=this.node(selector);if(element.hidden===visible)element.hidden=!visible;}
 private flag(element:HTMLElement,name:string,on:boolean){if(element.classList.contains(name)!==on)element.classList.toggle(name,on);}
 private wake(ms:number){this.awakeUntil=performance.now()+ms;if(!this.awake){this.awake=true;this.hud.classList.add('awake');}}
 /** Bars scale instead of changing width: no layout, only compositing. */
 private bar(selector:string,value:number){const amount=(Math.round(Math.max(0,Math.min(1,value))*200)/200).toString();if(this.shown.get(selector)===amount)return;this.shown.set(selector,amount);this.node(selector).style.transform=`scaleX(${amount})`;}
 /** Where the focus moves with arrow keys or a controller; null while driving. */
 private menuRoot():HTMLElement|null{return this.modal?this.overlay:!this.menu.hidden?this.menu:!this.app.querySelector<HTMLElement>('#photo-tools')!.hidden?this.app.querySelector<HTMLElement>('#photo-tools'):null;}
 /** `progress` 0 to 1 fills the bar; without it the bar only shows that work goes on. */
 loading(text:string,progress?:number,onCancel?:()=>void){
  this.app.querySelector('#loading')!.removeAttribute('hidden');this.app.querySelector('#loading-text')!.textContent=text;
  // A load the player may back out of offers the way out; a load they may not leaves no button behind.
  const cancel=this.app.querySelector<HTMLButtonElement>('#loading-cancel')!;
  cancel.hidden=!onCancel;
  cancel.onclick=onCancel?()=>{cancel.hidden=true;this.app.querySelector('#loading-text')!.textContent='Cancelling…';onCancel();}:null;
  const line=this.app.querySelector<HTMLElement>('#loading-line')!;line.classList.toggle('measured',progress!==undefined);
  if(progress===undefined)line.removeAttribute('aria-valuenow');else{line.setAttribute('aria-valuenow',String(Math.round(progress*100)));line.querySelector<HTMLElement>('i')!.style.transform=`scaleX(${progress})`;}
 }
 loaded(){this.app.querySelector('#loading')!.setAttribute('hidden','');this.app.querySelector<HTMLButtonElement>('#loading-cancel')!.hidden=true;}
 ready(route:WorldRoute,manifest:WorldManifest,api:string){
  this.hopeApproach=route.endsAtHope && route.length<=1000;
  // The page opens with the race's words; the shorter development builds say what they are.
  this.app.querySelector('.menu-copy .eyebrow')!.textContent='TRANS-CANADA HIGHWAY';
  this.app.querySelector('.menu-copy h1')!.innerHTML='From the coast<br>to <em>Hope.</em>';
  this.app.querySelector('.menu-description')!.textContent='Follow Highway 1 from Horseshoe Bay to Hope, British Columbia.';
  this.app.querySelector('.development-note')!.textContent='This development build opens the Horseshoe Bay section. The route to Hope is under construction.';
  if(this.hopeApproach){
   this.app.querySelector('.location-card h2')!.textContent='Hope';
   this.app.querySelector('.menu-description')!.textContent='Water Avenue · isolated finish approach';
   this.app.querySelector('.development-note')!.textContent='Development section in Hope. Finish scoring is disabled.';
  }
  this.route=route;this.app.querySelector('#loading')!.setAttribute('hidden','');this.app.querySelector('#coverage-label')!.textContent=`${(route.length/1000).toFixed(2)} km playable · 1:1 scale`;this.app.querySelector('#renderer-label')!.textContent=api;
  this.places.reset();this.currentArea=null;
  if(this.minimap){this.minimap.setRoute(route.points,this.race?raceFinish(this.race.sections).chainageM:route.endsAtHope?HOPE_SCORING_CHAINAGE_M:null);this.loadMap();}
  this.hopeDrive=route.id==='nrn-bc-hope-offline-v1'&&route.endsAtHope;
  this.app.classList.toggle('hope-drive',this.hopeDrive);
  if(this.hopeDrive){
   this.app.querySelector('#coverage-label')!.textContent='171.275 km to Hope · 1:1 scale';
   this.app.querySelector('.menu-description')!.textContent='Follow Highway 1 east from Horseshoe Bay to Water Avenue in Hope, British Columbia.';
   this.app.querySelector('.development-note')!.textContent='In development: some grades, bridges, tunnels and scenery are estimates.';
  }
  if(manifest.fullRouteComplete)this.app.querySelector('.development-note')!.textContent='In development.';
  this.applyRace();
 }
 /** The race this page drives; applied to the menu now and after every ready(). */
 setRace(race:UIRace){this.race=race;this.applyRace();}
 private applyRace(){
  const race=this.race;if(!race)return;
  const first=race.sections[0]!.leg,last=race.sections.at(-1)!.leg,finish=raceFinish(race.sections),places=racePlaces(race.sections).map(p=>p.name),along=MENU_PLACES.filter(name=>places.includes(name));
  // The joined race has its own route id, but its drive uses the same HUD layout as the Hope drive.
  this.app.classList.add('race-leg','hope-drive');
  const set=(selector:string,text:string)=>{this.app.querySelector(selector)!.textContent=text;};
  set('.menu-copy .eyebrow',`TRANS-CANADA HIGHWAY · ${(finish.chainageM/1000).toFixed(0)} KM`);
  this.app.querySelector('.menu-copy h1')!.innerHTML=`${esc(first.from)} <br>to <em>${esc(last.to)}</em>`;
  set('.menu-description',`Follow Highway 1 from ${first.from} to ${finish.name} in one drive${along.length?`, by way of ${along.length>1?along.slice(0,-1).join(', ')+' and '+along.at(-1):along[0]}`:''}. A checkpoint every 10 km.`);
  set('.location-card .eyebrow',first.region.toUpperCase());set('.location-card h2',first.from);
  set('#coverage-label',`${(finish.chainageM/1000).toFixed(2)} km to ${finish.name} · 1:1 scale`);
  set('.development-note','In development: some grades, bridges and tunnels are estimates.');
  this.showSaved();
 }
 /** Towns of the race for the route line: the start, the ones named on the menu, the finish. */
 private strip(carM:number|null):string{
  const race=this.race;if(!race)return '';
  const finish=raceFinish(race.sections),places=racePlaces(race.sections);
  return routeStrip([{name:race.sections[0]!.leg.from,atM:0},...MENU_PLACES.flatMap(name=>{const place=places.find(p=>p.name===name);return place?[{name,atM:place.startM}]:[];}),{name:finish.name,atM:finish.chainageM}],finish.chainageM,carM);
 }
 /** The menu's Continue line says where the saved drive stands, and comes first when there is one. */
 private showSaved(){
  const button=this.app.querySelector<HTMLButtonElement>('#continue-button')!,start=this.app.querySelector<HTMLButtonElement>('#start-button')!,saved=this.savedDrive?this.savedGame?.()??null:null;
  button.disabled=!this.savedDrive;let detail=this.savedDrive?'Your last drive':'No saved drive yet';
  if(saved){
   const km=`km ${Math.round(saved.campaign.progressM/1000)}`,place=this.race?raceHud(saved.campaign.progressM,saved.campaign.status==='finished',this.race.sections).place:'';
   detail=[place,km,VEHICLES.find(v=>v.id===saved.vehicle.definitionId)?.name].filter(Boolean).join(' · ');
  }
  button.querySelector('#continue-detail')!.textContent=detail;
  button.className=this.savedDrive?'primary':'secondary';start.className=this.savedDrive?'secondary':'primary';
  if(this.savedDrive)start.before(button);else button.before(start);
  this.app.querySelector('#menu-route')!.innerHTML=this.strip(saved?saved.campaign.progressM:null);
 }
 private setupMinimap(){
  const canvas=this.app.querySelector<HTMLCanvasElement>('#route-map')!;
  if(typeof Path2D==='undefined'||!canvas.getContext?.('2d'))return;
  this.minimap=new Minimap(canvas);this.minimap.setGround(this.cornerLand=new SatelliteMap(640,24));
  // The words the label uses are the ones this device can act on, not the ones in the markup.
  const words=mapZoomWords(document.documentElement.classList.contains('touch'));
  canvas.setAttribute('aria-label',words.label);canvas.title=words.title;
  try{const saved=localStorage.getItem('tcr-minimap-zoom');if(MINIMAP_ZOOMS.includes(saved as MinimapZoom))this.mapZoom=saved as MinimapZoom;}catch{/* storage unavailable */}
  // Its size is observed, not read every frame, which would force a layout while driving.
  if(typeof ResizeObserver!=='undefined'){this.mapObserver=new ResizeObserver(entries=>{const box=entries.at(-1)!.contentRect;if(box.width&&box.height)this.mapSize={width:box.width,height:box.height};});this.mapObserver.observe(canvas);}
  canvas.addEventListener('click',()=>this.cycleMapZoom(),{signal:this.abort.signal});
  window.addEventListener('keydown',e=>{if(e.code!=='KeyM'||e.repeat||!this.mapKeyFree||this.modal||this.hud.hidden||e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement)return;this.cycleMapZoom();},{signal:this.abort.signal});
 }
 /** Near (heading-up, follows speed), area (about 25 km) and the whole stage. */
 cycleMapZoom(){this.mapZoom=MINIMAP_ZOOMS[(MINIMAP_ZOOMS.indexOf(this.mapZoom)+1)%MINIMAP_ZOOMS.length]!;this.lastMap=0;try{localStorage.setItem('tcr-minimap-zoom',this.mapZoom);}catch{/* storage unavailable */}}
 get minimapZoom(){return this.mapZoom;}
 private loadMap(){
  if(this.mapLoad||!this.minimap)return;
  this.mapLoad=loadMinimapData(HIGHWAY_1_MAP).then(data=>{this.minimap?.setData(data);this.lastMap=0;}).catch((error:unknown)=>{/* the map keeps the race road without towns */console.warn('The map has no towns and side roads',error);});
 }
 /** Draws the corner map (up to 30 times a second, less often where drawing it takes long: it gets a twelfth of the time at most) and shows the sign on entering a municipality. */
 private updateMap(vehicle:VehicleState,campaign:CampaignState,now:number){
  const map=this.minimap,route=this.route;if(!map||!route||now-this.lastMap<this.mapEveryMs)return;
  const dt=this.lastMap?Math.min(.25,(now-this.lastMap)/1000):0;this.lastMap=now;const began=performance.now();
  let lon:number,lat:number;try{({lon,lat}=route.frame.toGlobal(vehicle.position));}catch{return;}
  const data=map.mapData;if(data){const area=this.places.update(data,...map.mapXY(lon,lat),campaign.elapsedS);this.currentArea=this.places.current;if(area)this.placeSign(area);}
  const markers:MinimapMarker[]=[];
  const alert=aheadAlert(campaign,vehicle.speedMps);if(alert){const p=route.sample(alert.station);markers.push({lon:p.lon,lat:p.lat,kind:alert.kind==='Spike strip'?'strip':'block'});}
  for(const rival of campaign.rivals)if(rival.status==='racing'||rival.status==='servicing'){const p=route.sample(rival.progressM);markers.push({lon:p.lon,lat:p.lat,kind:'rival',colour:rival.colour});}
  for(const actor of this.mapTraffic?.()??[])if(policeMarker(actor)){try{const g=route.frame.toGlobal(actor.vehicle.position);markers.push({lon:g.lon,lat:g.lat,kind:'police'});}catch{/* skip */}}
  const canvas=this.node('#route-map') as HTMLCanvasElement,size=this.mapSize??{width:canvas.clientWidth,height:canvas.clientHeight},dpr=Math.min(2,window.devicePixelRatio||1),w=Math.round(size.width*dpr),h=Math.round(size.height*dpr);
  if(w&&h&&(canvas.width!==w||canvas.height!==h)){canvas.width=w;canvas.height=h;}
  map.draw({lon,lat,heading:vehicle.heading,speedMps:vehicle.speedMps,progressM:campaign.progressM,markers,zoom:this.mapZoom,dt},dpr,this.currentArea);
  // One slow drawing (a pause of the browser's own) must not hold the map back: the rate follows slowly.
  const cost=Math.min(20,performance.now()-began);this.mapCostMs+=(cost-this.mapCostMs)*.1;this.mapEveryMs=Math.min(125,Math.max(33,this.mapCostMs*12));
 }
 /** "Entering <name>" with the municipality's kind, for a few seconds. */
 placeSign(area:Pick<MapArea,'name'|'kind'>){
  const sign=this.app.querySelector<HTMLElement>('#place-sign');if(!sign)return;
  this.app.querySelector('#place-sign-name')!.textContent=area.name;this.app.querySelector('#place-sign-kind')!.textContent=areaKindLabel(area).toUpperCase();
  sign.hidden=false;sign.classList.remove('leaving');clearTimeout(this.signTimer);
  this.signTimer=window.setTimeout(()=>{sign.classList.add('leaving');this.signTimer=window.setTimeout(()=>{sign.hidden=true;sign.classList.remove('leaving');},600);},4200);
 }
 setContinue(available:boolean){this.savedDrive=available;this.showSaved();const notice=this.overlay.querySelector<HTMLElement>('#replaces-save');if(notice)notice.hidden=!available;}
 setMode(mode:'menu'|'driving'|'paused'|'photo'|'replay'){this.menu.hidden=mode!=='menu';this.hud.hidden=mode!=='driving';this.app.querySelector<HTMLElement>('#photo-tools')!.hidden=mode!=='photo';this.app.classList.toggle('in-drive',mode!=='menu');this.app.classList.toggle('in-hud',mode==='driving');this.app.classList.toggle('in-photo',mode==='photo');if(mode==='driving'){this.started=true;this.wake(AWAKE_START_MS);}
  if(mode==='menu')this.showSaved();
  // While driving, messages take their turn in the column on the left instead of lying over the road.
  if(mode==='driving'){this.node('#hud-notices').append(this.toastElement);}else{this.node('#sound-caption').hidden=true;if(this.hud.contains(this.toastElement))this.app.append(this.toastElement);}}
 /** A new canvas in the old one's place: a lost or differently typed graphics context stays with its canvas for good. */
 freshCanvas():HTMLCanvasElement{const next=this.canvas.cloneNode(false) as HTMLCanvasElement;this.canvas.replaceWith(next);this.canvas=next;return next;}
 private modalInert(enabled:boolean){for(const child of this.app.children)if(child instanceof HTMLElement&&child!==this.overlay&&child!==this.toastElement)child.inert=enabled&&!(child===this.canvas&&this.modal==='replay');}
 showModal(id:string,title:string,body:string,footer='',closable=id!=='error',tabs=''){
  this.highwayMap?.dispose();this.highwayMap=null;this.land?.dispose();this.land=null;
  if(id==='garage'){if(this.modal==='start'){this.backToStart=true;this.keepAnswers();}}else this.backToStart=false;
  if(!this.modal)this.previousFocus=document.activeElement as HTMLElement;
  if(this.overlay.contains(this.toastElement))this.app.append(this.toastElement);
  // The same dialog drawn again (a car chosen, a key bound, defaults restored) stays where the player was in it.
  const again=this.modal===id,scroll=again?(['.dialog-body'] as const).map(selector=>[selector,this.overlay.querySelector(selector)?.scrollTop??0,this.overlay.querySelector(selector)?.scrollLeft??0] as const):[],kept=again?focusKey(document.activeElement):null;
  this.modal=id;this.overlay.hidden=false;this.overlay.classList.toggle('replay-overlay',id==='replay');this.modalInert(true);
  this.overlay.innerHTML=`<section class="dialog dialog-${esc(id)}" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><div class="dialog-header"><h2 id="dialog-title">${esc(title)}</h2>${closable?'<button class="close" data-action="close" aria-label="Close dialog">'+icon('close')+'</button>':''}</div>${tabs}<div class="dialog-body">${body}</div>${footer?`<div class="dialog-footer">${footer}</div>`:''}</section>`;
  if(id==='pause')this.overlay.querySelector('.dialog-body')!.prepend(this.toastElement);
  for(const [selector,top,left] of scroll){const element=this.overlay.querySelector(selector);if(element){element.scrollTop=top;element.scrollLeft=left;}}
  this.overlay.querySelector('.tabs [aria-current]')?.scrollIntoView?.({block:'nearest',inline:'center'});
  if(kept){this.overlay.querySelector<HTMLElement>(kept)?.focus({preventScroll:true});if(this.overlay.contains(document.activeElement))return;}
  // The main choice gets the focus, not the close button.
  const tab=this.openTab;this.openTab=false;
  requestAnimationFrame(()=>{if(this.modal===id)((tab?this.overlay.querySelector<HTMLElement>('.tabs [aria-current]'):null)??this.overlay.querySelector<HTMLElement>('[data-first]:not([disabled])')??this.overlay.querySelector<HTMLElement>('.dialog-body :is(button,input,select):not([disabled],[tabindex="-1"],[hidden] *),.dialog-footer .primary')??this.overlay.querySelector<HTMLElement>('button:not([disabled])'))?.focus({preventScroll:true});});
 }
 closeModal(){this.highwayMap?.dispose();this.highwayMap=null;this.land?.dispose();this.land=null;const back=this.backToStart;this.backToStart=false;if(this.overlay.contains(this.toastElement))this.app.append(this.toastElement);this.overlay.hidden=true;this.overlay.innerHTML='';this.overlay.classList.remove('replay-overlay');this.modal='';this.modalInert(false);if(this.previousFocus?.isConnected)this.previousFocus.focus();this.previousFocus=null;if(back)this.action('new');}
 /** Shows one section of a dialog with tabs; the keyboard section is the controls dialog. */
 private showTab(tab:string){
  if(this.modal==='settings'&&tab==='keys'){this.openTab=true;this.action('controls');return;}
  if(this.modal==='controls'){if(tab!=='keys'){this.tabs.settings=tab;this.openTab=true;this.action('settings');}return;}
  this.tabs[this.modal]=tab;this.overlay.querySelector<HTMLElement>('[data-current]')?.setAttribute('data-current',tab);
  for(const button of this.overlay.querySelectorAll<HTMLElement>('[data-tab]'))if(button.dataset.tab===tab)button.setAttribute('aria-current','true');else button.removeAttribute('aria-current');
  for(const panel of this.overlay.querySelectorAll<HTMLElement>('[data-panel]'))panel.hidden=panel.dataset.panel!==tab;
  this.overlay.querySelector('.dialog-body')!.scrollTop=0;
 }
 /** Watch mode on or off: the banner, the HUD button's state and the driving-key hints. */
 setAutopilot(on:boolean){
  this.app.querySelector<HTMLElement>('#watch-banner')!.hidden=!on;this.app.querySelector<HTMLElement>('#drive-keys')!.hidden=on;
  const button=this.app.querySelector<HTMLElement>('#autopilot-button')!;button.setAttribute('aria-pressed',String(on));button.classList.toggle('autopilot-on',on);
  this.app.querySelector('#autopilot-text')!.textContent=on?'Take control':'Autopilot';this.hud.classList.toggle('watching',on);
 }
 /** The keys the line on what slows the car names, and until when the last thing that held it back stays up. */
 private slowKeys={repair:'G',service:'F',limiter:'L'};private heldUntil=0;
 updateBindings(settings:Settings){
  this.mapKeyFree=!Object.values(settings.bindings).includes('KeyM');
  document.documentElement.classList.toggle('reduce-motion',settings.reducedMotion);
  this.app.querySelector('#hold-brake kbd')!.textContent=keyLabel(settings.bindings.brakeOnly);
  this.app.querySelector('#watch-camera-key')!.textContent=keyLabel(settings.bindings.camera);this.app.querySelector('#watch-autopilot-key')!.textContent=keyLabel(settings.bindings.autopilot);
  this.app.querySelector('#autopilot-speed')!.textContent=settings.autopilotKmh?`${settings.autopilotKmh} km/h`:'Flat out';this.app.querySelector('#autopilot-slower-key')!.textContent=keyLabel(settings.bindings.targetDown);this.app.querySelector('#autopilot-faster-key')!.textContent=keyLabel(settings.bindings.targetUp);
  for(const action of ['pause','camera','service','photo','repair','autopilot'] as const){const key=this.app.querySelector(`[data-action="${action}"] kbd`);if(key)key.textContent=keyLabel(settings.bindings[action]);}
  this.slowKeys={repair:keyLabel(settings.bindings.repair),service:keyLabel(settings.bindings.service),limiter:keyLabel(settings.bindings.limiter)};
  const b=settings.bindings,k=(action:Action)=>`<kbd>${esc(keyLabel(b[action]))}</kbd>`,nitroKeys=b.nitro==='ShiftLeft'&&!Object.values(b).includes('ShiftRight')?'<kbd>Shift</kbd>':k('nitro');
  this.app.querySelector('#drive-keys')!.innerHTML=`<span>${k('throttle')}<kbd>↑</kbd> Drive</span><span>${k('brake')}<kbd>↓</kbd> Brake · hold to reverse</span><span>${k('left')}${k('right')}<kbd>←</kbd><kbd>→</kbd> Steer</span><span>${nitroKeys}+${k('throttle')} Nitro</span><span>${k('handbrake')} Handbrake</span><span>${k('reset')} Back on road</span>`;
  // The one line left when the key strip and the shortcut bar both give way: how to drive and how to pause.
  this.app.querySelector('#control-floor')!.innerHTML=`<span>${k('throttle')} drive</span><span>${k('left')} ${k('right')} steer</span><span>${k('pause')} pause</span>`;}
 private speedLimitField(id:string,vehicle?:VehicleState){
  const max=vehicle?Math.round(getVehicleDefinition(vehicle.definitionId).boostedEnvelopeMps*3.6):530;
  const value=vehicle?.limiterEnabled?Math.round(vehicle.limiterTargetMps*3.6):'';
  return `<label class="field speed-limit"><span>Maximum speed</span><input id="${id}" type="number" min="1" max="${max}" step="1" inputmode="numeric" placeholder="No limit" value="${value}"><small>km/h, up to ${max}</small></label>`;
 }
 pause(reason='Your journey is paused.',options:{canResume:boolean;canRestore:boolean;canSave:boolean;vehicle?:VehicleState;arrived?:boolean;arrivedAt?:string;next?:string;otherTab?:boolean;look?:{scenery:'season'|'christmas';season?:Season;time:'clock'|TimeOfDayMode};race?:boolean;police?:PoliceChoice;map?:boolean;details?:string|undefined;autopilotKmh?:number}={canResume:true,canRestore:true,canSave:true}){
  const {canResume,canRestore,canSave,arrived}=options,[headline,...facts]=arrived?reason.split(' • '):[reason],off=(enabled:boolean)=>enabled?'':'disabled';
  const stats=facts.map(fact=>/^(.*?) (\$?\d.*?)\.?$/.exec(fact)).filter(match=>match!==null).map(match=>`<div><dt>${esc(match[1])}</dt><dd>${esc(match[2])}</dd></div>`).join('');
  const tile=(action:string,name:string,shape:IconName,enabled=true)=>`<button class="tile" data-action="${action}" ${off(enabled)}>${icon(shape)}<span class="tile-label">${name}</span></button>`;
  const resume=`<button class="${canResume?'primary':'secondary'}" data-action="resume" ${canResume?'data-first':'disabled'} ${arrived&&!canResume?'hidden':''}>Continue driving ${icon('play')}</button>`;
  // Whatever moves the player on comes first: carry on, else the checkpoint, else the menu.
  const recover=!canResume&&!arrived&&canRestore,home=!canResume&&!recover;
  const restore=recover?`<button class="primary" data-action="restart" data-first ${off(canRestore)}>Restore checkpoint ${iconArrow}</button>`:tile('restart','Restore checkpoint','flag',canRestore),menu=home?`<button class="primary" data-action="home" data-first>Main menu ${iconArrow}</button>`:tile('home','Main menu','home');
  const now=[['Where',this.shown.get('.region h2')],['Driven',this.shown.get('#hud-distance')],['Time',this.shown.get('#hud-time')],['Money',this.shown.get('#money-value')],['Position',this.app.querySelector<HTMLElement>('#hud-place')!.hidden?undefined:this.shown.get('place')],['Car',this.shown.get('#hud-car')]].filter(([,value])=>value).map(([name,value])=>`<div><dt>${name}</dt><dd>${esc(value)}</dd></div>`).join('');
  this.showModal('pause',arrived?`Welcome to ${options.arrivedAt??'Hope'}.`:canResume?'Paused':'Drive stopped',`<p class="pause-reason ${reason==='Your journey is paused.'?'sr-only':''}">${esc(headline)}${facts.length&&!/[.!]$/.test(headline!)?'.':''}</p>${stats?`<dl class="results">${stats}</dl>`:now?`<dl class="results now">${now}</dl>`:''}${this.stopDetails(options.details)}${this.race&&this.progressM!==null?this.strip(this.progressM):''}
  ${options.otherTab?`<div class="notice"><p>This browser holds a saved drive that this game has not opened. This drive is not saved until you choose which one to keep.</p><div class="tiles"><button class="tile" data-action="save-here">Keep this drive</button><button class="tile" data-action="save-other">Open the saved drive</button></div></div>`:''}<div class="pause-actions">${options.next?`<button class="primary" data-action="next-leg">${esc(options.next)} ${iconArrow}</button>`:''}${canResume?resume:''}${recover?restore:''}${options.map?`<button class="secondary" data-action="map">Go to a place on the map ${icon('map')}</button>`:''}${home?menu:''}
  <h3>This drive</h3><div class="tiles">${canResume&&!options.race?tile('resume-autopilot',this.hud.classList.contains('watching')?'Take back control':'Let the autopilot drive','wheel'):''}${tile('save','Save drive','save',canSave)}${recover?'':restore}${tile('station-service',stationActionWords(options.vehicle?getVehicleDefinition(options.vehicle.definitionId).propulsion==='electric':false).tile,'pump',canResume)}${tile('photo','Photo mode','photo')}${tile('replay','Replay your drive','replay')}</div>
  ${options.look&&canResume?`<div class="start-grid look">${choiceField('pause-scenery','Scenery',SCENERY_CHOICES,options.look.scenery)}${options.look.season?choiceField('pause-season','Season',SEASON_CHOICES,options.look.season):''}${choiceField('pause-time','Time of day',options.look.time==='clock'?[['clock','Real time'],...TIME_CHOICES]:TIME_CHOICES,options.look.time)}${options.police?choiceField('pause-police','Police (fictional)',POLICE_CHOICES,options.police):''}</div>`:''}
  <h3>Game</h3><div class="tiles">${tile('settings','Settings','settings')}${tile('controls','Controls','keys')}${tile('how-to-play','How to play','help')}${tile('fullscreen',document.fullscreenElement?'Leave full screen':'Full screen','screen')}${tile('save-log','Save diagnostics file','save')}${home?'':menu}</div>${canResume?'':resume}</div>${this.graphicsNote?`<p class="fine-print graphics-note">Graphics: ${esc(this.graphicsNote)}</p>`:''}
  ${canSave||arrived?'':`<p class="fine-print">Save drive needs the car on the road with its wheels on the ground.</p>`}${canRestore||arrived?'':'<p class="fine-print">This drive has no checkpoint to go back to yet.</p>'}${canResume?this.speedLimitField('pause-speed',options.vehicle):''}${canResume&&!options.race?`<label class="field speed-limit"><span>Autopilot speed</span><input id="pause-autopilot-speed" type="number" min="${AUTOPILOT_KMH.min}" max="${AUTOPILOT_KMH.max}" step="1" inputmode="numeric" placeholder="Flat out" value="${options.autopilotKmh||''}"><small>km/h. Up to 130 it keeps to its lane; empty is as fast as it can</small></label>`:''}
  <h3>Files</h3><div class="tiles file-actions"><button class="tile" data-action="export">${icon('save')}Export save</button><label class="tile file-control">${icon('open')}Import save<input type="file" id="import-save" accept="application/json,.json"/></label><label class="tile file-control">${icon('open')}Import replay<input type="file" id="import-replay" accept=".tcrreplay,.json,application/json,application/octet-stream"/></label></div><p class="fine-print">Saves stay in this browser. Export a copy before you clear browser data.</p>`,'',canResume);
  if(arrived){
   // The car where it arrived, as it was drawn at that moment.
   const photo=document.createElement('canvas');photo.id='arrival-frame';photo.width=640;photo.height=Math.round(640*this.canvas.height/Math.max(1,this.canvas.width))
   photo.style.width='100%';photo.setAttribute('aria-label','Arrival photograph')
   photo.getContext('2d')?.drawImage(arrivalPhoto(this.canvas),0,0,640,photo.height)
   this.overlay.querySelector('.results')?.before(photo)
  }
  this.wireDetails();if(options.look?.scenery==='christmas'){this.syncScenery('pause');syncChoices(this.overlay);}
 }
 garage(vehicle:VehicleState){const def=getVehicleDefinition(vehicle.definitionId),tun=vehicle.tuning,tab=this.tabs.garage!,panel=(id:string)=>`data-panel="${id}" ${id===tab?'':'hidden'}`;
  const cards=VEHICLES.map(v=>`<button class="car-card ${v.id===def.id?'selected':''}" data-action="select-car" data-value="${esc(v.id)}" aria-pressed="${v.id===def.id}" ${v.id===def.id&&tab==='cars'?'data-first':''}><span class="car-swatch" style="--paint:${esc(v.id===def.id?vehicle.cosmetics.paint:v.baseColor)}">${carShape(v.id)}</span><strong>${esc(v.name)}</strong><small>${v.propulsion[0]!.toUpperCase()+v.propulsion.slice(1)} · ${Math.round(v.peakPowerW/1000)} kW</small></button>`).join('');
  const applied=presetOf(tun);
  const sliders=Object.entries(TUNING_LIMITS).map(([key,[min,max]])=>rangeRow(`data-tune="${key}"`,esc({power:'Power delivery',finalDrive:'Final drive',aero:'Aerodynamic load',suspension:'Spring rate',brakeBias:'Front brake balance'}[key as keyof typeof TUNING_LIMITS]),min,max,.01,Number(tun[key as keyof VehicleTuning]),Number(tun[key as keyof VehicleTuning]).toFixed(2))).join('');
  const specs=`<section class="car-details"><h3>${esc(def.name)}</h3><p>${esc(def.description)}</p><div class="spec-pairs"><div id="garage-power">${this.powerFigure(vehicle)}</div><div><small>Mass</small><b>${def.massKg.toLocaleString()} <span>kg</span></b></div><div><small>Energy</small><b>${def.propulsion==='electric'?`${def.batteryCapacityKwh} <span>kWh</span>`:`${def.fuelCapacityL} <span>L</span>`}</b></div><div><small>Drive</small><b>${def.drivetrain.toUpperCase()}</b></div></div></section>`;
  this.showModal('garage','Garage',`${specs}<section class="car-grid" ${panel('cars')}>${cards}</section>
  <section ${panel('paint')}><label class="row"><span>Body colour</span><input type="color" data-cosmetic="paint" value="${esc(vehicle.cosmetics.paint)}"/></label>${rangeRow('data-cosmetic="metallic"','Metallic paint',0,1,.05,vehicle.cosmetics.metallic,vehicle.cosmetics.metallic.toFixed(2))}<label class="row"><span>Wheel colour</span><input type="color" data-cosmetic="wheelColor" value="${esc(vehicle.cosmetics.wheelColor)}"/></label><label class="row"><span>Racing stripe</span><input type="checkbox" data-cosmetic="stripe" ${vehicle.cosmetics.stripe?'checked':''}/></label></section>
  <section ${panel('tuning')}><div class="spec-pairs" id="tuning-figures">${this.figuresFigure(vehicle)}</div><label class="row"><span>Preset<small id="preset-hint">${applied?esc(PRESET_NAMES[applied]![1]):'Your own settings. The figures above show what they do.'}</small></span><select id="tuning-preset">${Object.keys(TUNING_PRESETS).map(p=>`<option value="${p}" ${p===applied?'selected':''}>${esc(PRESET_NAMES[p]?.[0]??p)}</option>`).join('')}<option value="custom" ${applied?'':'selected'}>Current setup</option></select></label>${sliders}<label class="row"><span>Tyres</span><select data-tune="tyreCompound">${['road','sport','all-weather'].map(p=>`<option value="${p}" ${tun.tyreCompound===p?'selected':''}>${p[0]!.toUpperCase()+p.slice(1)}</option>`).join('')}</select></label><button class="secondary" data-action="reset-tuning">Reset to stock</button></section>
  <p class="fine-print">Figures follow the published ${esc(def.reference.trim)}; handling is estimated and nitro is fictional.</p>`,`<span class="footer-note">${esc(def.name)}</span><button class="primary" data-action="close">Use this car ${iconArrow}</button>`,true,tabBar(GARAGE_TABS,tab,'Garage sections'));
  const details=this.overlay.querySelector<HTMLElement>('.car-details')
  if(details)garageViews(details);
 }
 /** The power the car is tuned to, with the published figure beside it once they differ. */
 private powerFigure(vehicle:VehicleState):string{const stock=getVehicleDefinition(vehicle.definitionId).peakPowerW/1000,tuned=stock*vehicle.tuning.power;return `<small>${vehicle.tuning.power===1?'Power':`Power, stock ${Math.round(stock)}`}</small><b>${Math.round(tuned)} <span>kW</span></b>`;}
 garagePower(vehicle:VehicleState,refreshFigures=false){const figure=this.overlay.querySelector('#garage-power');if(figure)figure.innerHTML=this.powerFigure(vehicle);if(refreshFigures){const figures=this.overlay.querySelector('#tuning-figures');if(figures)figures.innerHTML=this.figuresFigure(vehicle);}}
 /**
  * What this setup does on a straight road, from the same physics the car is driven with (src/vehicles/estimates.ts),
  * with the stock figures beside it once they differ. The tuning sliders otherwise give the player no way to see that,
  * say, the shortest final drive costs 19 km/h of top speed and buys no acceleration.
  */
 private figuresFigure(vehicle:VehicleState):string{const now=estimateVehicle(vehicle),stock=estimateSetup(vehicle.definitionId,STOCK_TUNING),beside=(value:number,base:number,unit:string)=>value===base?'':` · stock ${base}${unit}`;
  return `<div><small>Top speed${beside(now.topSpeedKmh,stock.topSpeedKmh,'')}</small><b>${now.topSpeedKmh} <span>km/h</span></b></div><div><small>0-200${now.zeroTo200S!==null?beside(now.zeroTo200S,stock.zeroTo200S??now.zeroTo200S,' s'):''}</small><b>${now.zeroTo200S!==null?`${now.zeroTo200S.toFixed(1)} <span>s</span>`:'cannot reach'}</b></div>`;}
 private keepAnswers(){this.startAnswers=Object.fromEntries([...this.overlay.querySelectorAll<HTMLSelectElement|HTMLInputElement>('[id^="start-"]:is(select,input)')].map(field=>[field.id,field.id==='start-season'&&field.disabled?field.dataset.chosen??field.value:field.value]));}
 private giveAnswersBack(){
  const answers=this.startAnswers;this.startAnswers=null;if(!answers)return;
  for(const [id,value] of Object.entries(answers)){const field=this.overlay.querySelector<HTMLSelectElement|HTMLInputElement>('#'+id);if(field)field.value=value;}
  this.syncStartMode(true);this.policeHint();this.syncScenery('start');syncChoices(this.overlay);
 }
 startOptions(vehicle?:VehicleState){const finish=this.race?raceFinish(this.race.sections):null;this.showModal('start','New drive',`<p class="muted">${finish?`Highway 1 to ${esc(finish.name)}, ${(finish.chainageM/1000).toFixed(0)} km. A checkpoint every 10 km.`:this.hopeDrive?'Reach Douglas Street in Hope. The car will brake after the finish.':'Drive the Horseshoe Bay section.'}</p>
  ${vehicle?`<div class="start-car"><span class="car-swatch" style="--paint:${esc(vehicle.cosmetics.paint)}">${carShape(vehicle.definitionId)}</span><strong>${esc(getVehicleDefinition(vehicle.definitionId).name)}</strong><button class="secondary" data-action="garage">Change car</button></div>`:''}
  <div class="start-grid">${cardField('start-mode','Mode',MODE_CHOICES).replace('data-choose','data-first data-choose')}${choiceField('start-rivals','Rivals',[['off','None'],['on','15 rivals']])}${choiceField('start-difficulty','Police (fictional)',POLICE_CHOICES,POLICE_AT_FIRST.campaign).replace('</select>', '</select><small id="police-hint"></small>')}${choiceField('start-scenery','Scenery',SCENERY_CHOICES)}${choiceField('start-season','Season',SEASON_CHOICES,'summer')}${choiceField('start-weather','Weather',[['clear','Clear'],['rain','Rain'],['fog','Fog'],['snow','Snow']])}${choiceField('start-time','Time of day',TIME_CHOICES,NEW_DRIVE_TIME)}${this.speedLimitField('start-speed',vehicle)}</div>
  <p class="fine-print" id="autopilot-note">New to the road? Watch the autopilot for a while. It drives the whole highway, and you can take over at any time.</p>
  ${`<p class="notice" id="replaces-save" ${this.savedDrive?'':'hidden'}>Your saved drive is replaced when you begin. To keep it, close this and choose Continue journey, or export it from Saved drive.</p>`}<p class="notice" id="other-tab" hidden>Another tab has a drive under way. Both share one saved drive: beginning here replaces it, and the other tab asks before it saves over yours.</p>`,`<button class="secondary" data-action="begin-autopilot" hidden>Watch the autopilot ${icon('wheel')}</button><button class="primary" data-action="begin">Begin the drive ${iconArrow}</button>`);this.syncStartMode();syncChoices(this.overlay);this.giveAnswersBack();}
 private highwayMap:HighwayMap|null=null;/** The land from above: the large map's while it is open, and the corner map's with a small picture of the whole road. */private land:SatelliteMap|null=null;private cornerLand:SatelliteMap|null=null;
 /** Freeplay: the whole highway, to go on from any place on it. */
 showMap(car:{progressM:number;heading:number},rivals:boolean){
  const race=this.race,route=this.route;if(!race||!route)return;
  const finish=raceFinish(race.sections),lastM=finish.chainageM-JUMP_FINISH_ROOM_M,towns=[{name:race.sections[0]!.leg.from,atM:0},...racePlaces(race.sections).map(place=>({name:place.name,atM:place.startM}))],named=[...towns,{name:finish.name,atM:finish.chainageM}];
  const carM=Math.min(lastM,car.progressM);
  const profile=Array.from({length:241},(_,i)=>i+','+(40-Math.min(39,Math.max(0,route.sample(finish.chainageM*i/240).height*.018)))).join(' ');
  this.showModal('map','Go to a place on the map',`<div class="map-picker"><div class="map-view"><canvas id="highway-map" role="img" aria-label="Map of the highway from ${esc(named[0]!.name)} to ${esc(finish.name)}. Press on the road to pick a place, drag to move the map, scroll or pinch to zoom, press twice to go close."></canvas><span class="map-credit">© OpenStreetMap contributors · Natural Resources Canada</span><div class="map-zoom"><button type="button" data-map="in" aria-label="Zoom in">+</button><button type="button" data-map="out" aria-label="Zoom out">−</button><button type="button" data-map="close">Close up</button><button type="button" data-map="whole">Whole road</button></div></div>
  ${profile?`<svg role="img" aria-label="Route elevation from start to finish" viewBox="0 0 240 42" preserveAspectRatio="none" style="width:100%;height:48px"><polygon points="0,42 ${profile} 240,42" fill="#477466"/><polyline points="${profile}" stroke="#baf5de" fill="none" stroke-width="1"/><path id="profile-pin" d="M0 0V42" stroke="#ffce63" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`:''}
  <label class="map-along"><span>Along the road</span><input id="map-place" aria-label="Along the road" data-first type="range" min="0" max="${Math.floor(lastM/1000)}" step="1" value="${Math.round(carM/1000)}"/></label>
  <div class="map-towns" role="group" aria-label="Towns and passes">${towns.map(town=>`<button type="button" data-town="${town.atM}">${esc(town.name)}</button>`).join('')}</div></div>`,`<p class="map-choice" aria-live="polite"><strong id="map-choice-place"></strong><span id="map-choice-km"></span></p><button class="primary" data-action="jump" id="map-go">Drive from here ${iconArrow}</button>`);
  const slider=this.overlay.querySelector<HTMLInputElement>('#map-place')!,go=this.overlay.querySelector<HTMLButtonElement>('#map-go')!;
  let stepKm=1;
  const show=(atM:number,fromSlider=false)=>{const near=nearestPlace(atM,race.sections),km=(m:number)=>(m/1000).toFixed(stepKm<.1?2:stepKm<1||m%1000&&!fromSlider?1:0),off=Math.abs(near.atM-atM);
   this.overlay.querySelector('#map-choice-place')!.textContent=off<1500?near.name:`${Math.round(off/1000)} km ${near.atM>atM?'before':'after'} ${near.name}`;
   if(profile)this.overlay.querySelector('#profile-pin')?.setAttribute('transform',`translate(${240*atM/Math.max(1,finish.chainageM)} 0)`)
   const elevation=profile?' · '+Math.round(route.sample(atM).height)+' m elevation':''
   this.overlay.querySelector('#map-choice-km')!.textContent=`km ${km(atM)}${elevation}${rivals?' · everyone lines up there for a new start':''}`;
   go.dataset.value=String(Math.round(atM));if(!fromSlider)slider.value=String(Math.round(atM/1000/stepKm)*stepKm);slider.setAttribute('aria-valuetext',`Kilometre ${stepKm<1?km(atM):Math.round(atM/1000)}, ${this.overlay.querySelector('#map-choice-place')!.textContent}${elevation}`);
   for(const button of this.overlay.querySelectorAll<HTMLElement>('[data-town]'))button.setAttribute('aria-pressed',String(Math.abs(Number(button.dataset.town)-atM)<1));};
  const canvas=this.overlay.querySelector<HTMLCanvasElement>('#highway-map')!;let map:HighwayMap|null=null;
  // Without a canvas to draw on, the slider and the towns still choose.
  if(typeof Path2D!=='undefined'&&canvas.getContext?.('2d')){map=this.highwayMap=new HighwayMap(canvas,{ground:this.land=new SatelliteMap(1920,96),zoomed:radiusM=>{stepKm=sliderStepKm(radiusM);slider.step=String(stepKm);},points:route.points,finishM:finish.chainageM,carM,carHeading:car.heading,lastM,places:named,data:this.minimap?.mapData??null,picked:atM=>show(atM)});
   if(!this.minimap?.mapData)void this.mapLoad?.then(()=>{const data=this.minimap?.mapData;if(data&&this.highwayMap===map)map?.setData(data);});}
  if(profile){
   const graph=this.overlay.querySelector<SVGSVGElement>('.map-picker svg[viewBox="0 0 240 42"]')
   graph?.addEventListener('click',e=>{
    const bounds=graph.getBoundingClientRect()
    const at=Math.max(0,Math.min(lastM,finish.chainageM*(e.clientX-bounds.left)/Math.max(1,bounds.width)))
    map?.pick(at);show(at)
   })
  }
  // Plus, minus and nought zoom from wherever the focus is in the dialog, a controller's shoulder buttons too (gamepad-menu.ts).
  this.overlay.firstElementChild!.addEventListener('keydown',event=>{const e=event as KeyboardEvent;if(e.ctrlKey||e.metaKey||e.altKey)return;if(e.key==='+'||e.key==='=')map?.step(1);else if(e.key==='-'||e.key==='_')map?.step(-1);else if(e.key==='0')map?.wholeRoad();else return;e.preventDefault();});
  slider.addEventListener('input',()=>{const atM=Number(slider.value)*1000;map?.pick(atM);show(atM,true);});
  this.overlay.querySelector('.map-picker')!.addEventListener('click',e=>{const button=(e.target as Element).closest<HTMLElement>('[data-map],[data-town]');if(!button)return;
   if(button.dataset.town!==undefined){const atM=Number(button.dataset.town);map?.pick(atM);show(atM);}else if(button.dataset.map==='whole')map?.wholeRoad();else if(button.dataset.map==='close')map?.closeUp();else map?.step(button.dataset.map==='in'?1:-1);});
  show(carM);
 }
 /** In the New drive dialog, if it is still open: another tab has a drive under way, which shares the one saved drive. */
 otherTabNotice(){const notice=this.overlay.querySelector<HTMLElement>('#other-tab');if(notice)notice.hidden=false;}
 /** A race always has rivals and police, and the player drives it. In Freeplay each of them is a choice. Either mode remembers its own police. */
 private policeHint(){
  const hint=this.overlay.querySelector('#police-hint'),level=this.overlay.querySelector<HTMLSelectElement>('#start-difficulty')?.value;
  if(hint)hint.textContent=level==='relaxed'?'Cautious patrols give up early.':level==='balanced'?'Faster cars join longer chases.':level==='relentless'?'Quick reactions and long chases in fast cars.':'No patrols or chases.';
 }
 private syncStartMode(given=false){
  const mode=this.overlay.querySelector<HTMLSelectElement>('#start-mode')?.value,police=this.overlay.querySelector<HTMLSelectElement>('#start-difficulty'),rivals=this.overlay.querySelector<HTMLSelectElement>('#start-rivals');if(!mode||!police||!rivals)return;
  const race=mode==='campaign',before=police.dataset.mode;
  if(before!==mode){if(before)police.dataset[before==='campaign'?'race':'freeplay']=police.value;if(!given)police.value=police.dataset[race?'race':'freeplay']??POLICE_AT_FIRST[mode]!;police.dataset.mode=mode;}
  const none=police.querySelector<HTMLOptionElement>('option[value="off"]')!;none.hidden=none.disabled=race;if(race&&police.value==='off')police.value=POLICE_AT_FIRST.campaign!;
  rivals.closest<HTMLElement>('.choice')!.hidden=race;this.overlay.querySelector<HTMLElement>('[data-action="begin-autopilot"]')!.hidden=race;const autopilotNote=this.overlay.querySelector<HTMLElement>('#autopilot-note');if(autopilotNote)autopilotNote.hidden=race;
 }
 /** Christmas is always winter, and never rains: both choices are held while it is chosen, and given back after. The pause menu has no weather to choose. */
 private syncScenery(menu:'start'|'pause'){
  const scenery=this.overlay.querySelector<HTMLSelectElement>(`#${menu}-scenery`),season=this.overlay.querySelector<HTMLSelectElement>(`#${menu}-season`),weather=this.overlay.querySelector<HTMLSelectElement>(`#${menu}-weather`);if(!scenery||!season)return;
  const christmas=scenery.value==='christmas',rain=weather?.querySelector<HTMLOptionElement>('option[value="rain"]');
  if(christmas&&!season.disabled){season.dataset.chosen=season.value;season.value='winter';}else if(!christmas&&season.disabled)season.value=season.dataset.chosen??'summer';
  season.disabled=christmas;if(rain)rain.disabled=christmas;if(christmas&&weather?.value==='rain')weather.value='snow';
 }
 /** Render distance, once the drawing code has the setting: Automatic says what it has picked. */
 private viewDistanceRow(settings:Settings):string{
  const chosen=(settings as Settings&{renderDistanceM?:number}).renderDistanceM;if(chosen===undefined)return '';
  const choices=[...new Set([0,1500,2500,3500,5000,6500,8000,10000,chosen])].sort((a,b)=>a-b);
  return `<label class="row"><span>Render distance<small id="view-distance-now">${this.viewDistanceText(chosen)}</small></span><select data-setting="renderDistanceM">${choices.map(m=>`<option value="${m}" ${m===chosen?'selected':''}>${m?`${m/1000} km`:'Automatic'}</option>`).join('')}</select></label>`;
 }
 private viewDistanceText(chosen:number){const now=this.viewDistanceM?.();return chosen?'Farther shows more land and needs a faster computer':now?`Automatic has picked ${(now/1000).toFixed(1).replace('.0','')} km for this computer`:'Automatic picks what this computer can draw smoothly';}
 /** Resolution: sizes this screen can show, and the size the picture is drawn at now. */
 private resolutionRow({quality,resolutionLines:chosen}:Settings):string{
  const screen=thisScreen(),choices=screen?resolutionChoices(screen,chosen,isMobileDevice()):[];
  const text=({lines,size,native}:typeof choices[number])=>`${size.width} × ${size.height} (${native?'your screen':`${lines}p`})`;
  return `<label class="row"><span>Resolution<small id="resolution-now">${this.resolutionText(quality,chosen)}</small></span><select data-setting="resolutionLines"><option value="0" ${chosen?'':'selected'}>Automatic</option>${choices.map(choice=>`<option value="${choice.lines}" ${choice.lines===chosen?'selected':''}>${text(choice)}</option>`).join('')}</select></label>`;
 }
 private resolutionText(quality:string,chosen:number):string{
  const now=this.drawnSize?.(),size=now?`${now.width} × ${now.height}`:'';
  if(!chosen)return now?`Set by the graphics quality: ${size} now`:'Set by the graphics quality';
  return `${now?`Drawn at ${size}, menus`:'Menus'} stay sharp${quality==='Auto'?'. Auto changes only the detail':''}`;
 }
 private sayResolution(){
  const field=(key:string)=>this.overlay.querySelector<HTMLSelectElement>(`[data-setting="${key}"]`),line=this.overlay.querySelector('#resolution-now'),size=field('resolutionLines'),quality=field('quality');
  if(line&&size&&quality)line.textContent=this.resolutionText(quality.value,Number(size.value));
 }
 settings(settings:Settings,recording=false){
  const tab=this.tabs.settings!,panel=(id:string,body:string)=>`<section data-panel="${id}" ${id===tab?'':'hidden'}>${body}</section>`;
  const range=(key:keyof Settings,label:string,min:number,max:number,step:number)=>rangeRow(`data-setting="${key}"`,label,min,max,step,Number(settings[key]),sliderText(key,Number(settings[key])));
  const check=(key:keyof Settings,label:string,about='')=>`<label class="row"><span>${label}${about?`<small>${about}</small>`:''}</span><input data-setting="${key}" type="checkbox" ${settings[key]?'checked':''}/></label>`;
  const list=(key:keyof Settings,label:string,options:readonly (readonly [string|number,string])[],about='')=>`<label class="row"><span>${label}${about?`<small>${about}</small>`:''}</span><select data-setting="${key}">${options.map(([value,text])=>`<option value="${value}" ${settings[key]===value?'selected':''}>${text}</option>`).join('')}</select></label>`;
  this.showModal('settings','Settings',`<div class="settings-grid" data-current="${tab}">${panel('graphics',list('quality','Graphics quality',QUALITY_NAMES.map(name=>[name,name]),'Auto keeps the picture smooth on your computer')+this.resolutionRow(settings)+this.viewDistanceRow(settings)+list('targetFps','Frame rate limit',[30,60,120,144,0].map(p=>[p,p?`${p} fps`:'No limit']),'Shown at the nearest rate your screen can keep even')+range('renderScale','Render scale<small>Used with Custom quality and Automatic resolution</small>',.5,1.5,.05)+range('fov','Field of view',45,95,1)+list('api','Graphics engine',[['auto','Automatic'],['webgl2','WebGL 2'],['webgpu','WebGPU']],'Changes at the main menu')+`<label class="row"><span>Record diagnostics<small>Timing, device, settings, drive events and marked game pictures stay on this device.</small></span><input id="record-log" type="checkbox" ${recording?'checked':''}></label><button data-action="save-log" class="secondary">Save diagnostics file</button><button data-action="clear-log" class="secondary">Clear recorded data</button><p class="fine-print" id="diagnostics-note">The file you save records your browser, every setting in this menu, the drive events and any pictures you marked. It stays on this device until you share it, so check it before you post it anywhere.</p>`)}${panel('sound',check('muted','Mute all sound')+range('master','Master volume',0,1,.05)+range('engine','Your engine and tyres',0,1,.05)+range('vehicles','Other cars and aircraft',0,1,.05)+range('siren','Sirens',0,1,.05)+range('environment','Wind and surroundings',0,1,.05)+range('ui','Interface sounds',0,1,.05)+check('musicEnabled','Music')+range('music','Music volume',0,1,.01)+check('reducedAudio','Soften sudden sounds'))}${panel('driving',check('steeringHelp','Steering help at speed')+check('cornerAssist','Corner help','Eases off the gas just enough for each bend')+list('autopilotKmh','Autopilot speed',[...new Set([0,60,80,90,100,110,120,130,150,200,250,300,settings.autopilotKmh])].sort((x,y)=>(x||Infinity)-(y||Infinity)).map(kmh=>[kmh,kmh?`${kmh} km/h`:'Flat out']),'Freeplay. Up to 130 it keeps to its lane')+check('automatic','Automatic gearbox')+check('abs','Anti-lock brakes')+check('traction','Traction control')+check('stability','Stability control'))}${panel('comfort',range('textScale','Text size',.85,1.4,.05)+check('audioCaptions','Sound captions','Sirens, aircraft and hits in words')+check('reducedMotion','Reduced motion')+check('cameraShake','Camera movement at speed')+check('wreckSlowMotion','Slow motion when the car is wrecked')+`<h3>First-drive hints</h3>`+check('hintFirstDrive','How to drive off','Said once if the car has not moved after the start')+check('hintCheckpoint','First checkpoint saved','Said once, at the first 10 km')+check('hintEnergy','Low fuel or charge','Said once, with the next stop and the price')+check('hintDamage','Worn parts','Said once, with how to repair'))}${panel('pad',`<h3>Controller</h3><p class="muted">Left stick steers, triggers drive and brake, A is nitro, B is the handbrake, Start pauses.</p>${range('deadzone','Stick dead zone',0,.4,.01)}${check('invertSteering','Invert steering')}`)}</div>`,`<button class="secondary" data-action="reset-settings">Restore defaults</button><button class="primary" data-action="close">Done ${iconArrow}</button>`,true,tabBar(SETTINGS_TABS,tab,'Settings sections'));this.syncRenderScale(settings);}
 /** Only Custom quality takes its scale from the slider, and only while no resolution is set; the others set their own. */
 syncRenderScale(settings:Settings){const slider=this.overlay.querySelector<HTMLInputElement>('[data-setting="renderScale"]');if(slider)slider.disabled=settings.quality!=='Custom'||settings.resolutionLines>0;}
 controls(settings:Settings){
  const touch=document.documentElement.classList.contains('touch')
  const codes=[...[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(c=>'Key'+c),...[...'0123456789'].map(c=>'Digit'+c),'ShiftLeft','ShiftRight','Space','Escape','Equal','Minus','BracketLeft','BracketRight','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']
  // A list holds only the keys this action can have: not another action's, and no arrow that already drives something else.
  const free=(a:Action)=>{const taken=new Set(Object.entries(settings.bindings).filter(([other])=>other!==a).map(([,code])=>code)),list=codes.filter(code=>!taken.has(code)&&!arrowAlternateConflict(a,code));return list.includes(settings.bindings[a])?list:[settings.bindings[a],...list];};
  const row=(a:Action)=>touch?`<label><span>${ACTION_LABELS[a]}</span><select data-touch-binding="${a}">${free(a).map(code=>`<option value="${code}" ${settings.bindings[a]===code?'selected':''}>${esc(keyLabel(code))}</option>`).join('')}</select></label>`:`<label><span>${ACTION_LABELS[a]}</span><button class="binding" data-action="remap" data-value="${a}" aria-label="${ACTION_LABELS[a]}: ${esc(keyLabel(settings.bindings[a]))}. Change key">${esc(keyLabel(settings.bindings[a]))}</button></label>`;
  this.showModal('controls','Controls',`<p class="muted" id="binding-message">${touch?'While recording, tap More → Mark problem. Choose a replacement keyboard key from each list.':'While recording, press <kbd>F8</kbd> to mark a problem. Choose a key, then press the new one.'} The arrow keys always drive too${this.mapKeyFree?', and <kbd>M</kbd> changes the map zoom':''}.</p><div class="bindings-grid">${BINDING_GROUPS.map(([name,actions])=>`<section><h3>${name}</h3>${actions.map(row).join('')}</section>`).join('')}</div>`,`<button class="secondary" data-action="reset-controls">Restore defaults</button><button class="primary" data-action="close">Done ${iconArrow}</button>`,true,tabBar(SETTINGS_TABS,'keys','Settings sections'));}
 /** The short version of what the game asks of a player, and where the rest of it is. */
 howToPlay(touch=false,bindings:Settings['bindings']={...DEFAULT_BINDINGS}){
  // Every key here is the one the player has bound, so a rebound control is still named right.
  const key=(action:Action)=>esc(keyLabel(bindings[action]));
  const driving=touch?'Drive with the pedals and the steering pad. The buttons along the top of the screen are the rest of it.':`Drive with ${key('throttle')} and ${key('brake')}, steer with ${key('left')} and ${key('right')}, and pause with ${key('pause')}. Every key can be changed under Controls.`;
  const row=(what:string,text:string)=>`<li><b>${what}</b> ${text}</li>`;
  const fuel=touch?'run down as you drive. A fill costs money at a stop. Tap Support for the truck.':`run down as you drive. A fill costs money at a stop. Press ${key('service')} for the support truck.`;
  const parts=touch?'wear as you drive and as you hit things. Stop and tap Repair.':`wear as you drive and as you hit things. Stop and press ${key('repair')} to repair them.`;
  this.showModal('how-to-play','How to play',`<p>${driving}</p><ul class="how-to-play">${row('Fuel and charge',fuel)}${row('Parts and damage',parts)}${row('Checkpoints','come every 10 km and at each town. Continue journey picks up from the last one.')}${row('Freeplay','lets the autopilot drive and lets you start anywhere on the map.')}</ul>`,`<button class="secondary" data-action="controls">Controls</button><button class="primary" data-action="close">Done ${iconArrow}</button>`);
 }
 /** The saved drive as a file, from the main menu. */
 saves(){this.showModal('saves','Saved drive',`<p class="muted">Your drive is kept in this browser. Export a copy before you clear browser data, or to carry on at another computer.</p><div class="tiles"><button class="tile" data-action="export" ${this.savedDrive?'':'disabled'}>${icon('save')}Export save</button><label class="tile file-control">${icon('open')}Import save<input type="file" id="import-save" accept="application/json,.json"/></label></div>${this.savedDrive?'<p class="fine-print">An imported drive takes the place of the one saved here, and starts at once.</p>':'<p class="fine-print">There is no saved drive yet. An imported one starts at once.</p>'}<h3>Delete saved drives</h3><p class="muted">Deletes every saved drive in this browser, and nothing else. Your settings and recorded diagnostics stay. There is no undo.</p><div class="tiles"><button class="tile" data-action="delete-saves">${icon('trash')}Delete</button></div><h3>Replays</h3><p class="muted">Pause while you drive to watch, export or import a replay.</p>`);}
 /** The key being changed waits for a press; the dialog is drawn again once it has one. */
 awaitKey(action:Action){for(const button of this.overlay.querySelectorAll<HTMLElement>('.binding')){const waiting=button.dataset.value===action;button.classList.toggle('waiting',waiting);if(waiting)button.textContent='Press a key…';}this.toast(`Press a new key for “${ACTION_LABELS[action]}”. Escape cancels.`);}
 credits(manifest:WorldManifest){this.showModal('credits','Credits',`<h3>Original game content</h3><p>TransCanada Race vehicle designs, fictional characters, UI, generated foliage/water textures and synthesized soundtrack are original project work. Vehicle performance references do not imply manufacturer endorsement.</p><h3>Lettering</h3><p>Barlow Semi Condensed by The Barlow Project Authors, SIL Open Font License 1.1.</p><h3>Surface scans</h3><p>Clean Asphalt by Dimitrios Savva; Forrest Ground 01 and Gravel Ground 01 by Rob Tuytel. These CC0 material maps are distributed by <a href="https://polyhaven.com" target="_blank" rel="noopener noreferrer">Poly Haven</a> and served with this game.</p><h3>Geographic sources</h3>${manifest.attribution.map(s=>`<p>${esc(s)}</p>`).join('')}<p>Lane counts each way on Highway 1 in Burnaby, on the Port Mann Bridge and in Surrey and Langley were checked against OpenStreetMap data, © OpenStreetMap contributors, available under the Open Database License (ODbL).</p>${HOPE_HIGHWAY_1_OSM_ROADSIDE.available&&manifest.route.id===HOPE_HIGHWAY_1_OSM_ROADSIDE.routeId?`<p>${esc(HOPE_HIGHWAY_1_OSM_ROADSIDE.attribution)}</p>`:''}<p>Corner map: ${HIGHWAY_1_MAP.attribution.map(esc).join(' ')}</p><p>${esc(LAND_ATTRIBUTION)}</p><h3>Current coverage</h3><p>${esc(manifest.coverage)}</p><ul>${manifest.knownLimitations.map(s=>`<li>${esc(s)}</li>`).join('')}</ul><h3>Open-source technology</h3><p>Babylon.js (Apache-2.0), Rapier (Apache-2.0), TypeScript and Vite. Detailed source, data, dependency and licence records are preserved in the repository.</p><a href="https://github.com/Sighton-GH/transcanada-race" target="_blank" rel="noopener noreferrer">View source and development evidence ↗</a>`);}
 replay(start:number,end:number,time:number){this.showModal('replay','Replay',`<label class="range-field replay-timeline"><span>Timeline <output id="replay-time">${duration(time)}</output></span><input id="replay-cursor" type="range" min="${start}" max="${end}" step="0.1" value="${time}"/></label><div class="replay-controls"><label class="field"><span>Camera</span><select id="replay-camera"><option value="replay">Orbit</option><option value="chase">Chase</option><option value="cockpit">Cockpit</option></select></label><div class="replay-actions"><button class="secondary" data-action="replay-play">Play / pause</button><button data-action="replay-export">Export replay</button><label class="file-control">Import replay<input type="file" id="import-replay" accept=".tcrreplay,.json,application/json,application/octet-stream"/></label><button data-action="capture">Save frame</button></div></div>`,`<span class="footer-note">Your drive is paused and stays as it is.</span><button class="secondary" data-action="replay-exit">Return to paused drive ${iconArrow}</button>`);this.overlay.classList.add('replay-overlay');}
 /** Standing-start countdown (src/race/race-start.ts): "Get ready", 3, 2, 1, GO, or nothing. */
 countdown(cue:CountdownCue|null){const banner=this.app.querySelector<HTMLElement>('#race-countdown');if(!banner||banner.dataset.cue===(cue??''))return;banner.dataset.cue=cue??'';banner.hidden=cue===null;banner.textContent=cue==='ready'?'Get ready':cue??'';}
 /** The totalled message over the crash sequence; null hides it. */
 /** At the edge of the map; null away from it. */
 edgeWarning(text:string|null){this.toggle('#edge-warning',text!==null);if(text!==null)this.text('#edge-warning',text);}
 private crashText:string|null|undefined;
 crashBanner(text:string|null){if(text===this.crashText)return;this.crashText=text;const banner=this.app.querySelector<HTMLElement>('#crash-banner');if(!banner)return;banner.hidden=text===null;if(text!==null&&banner.textContent!==text)banner.textContent=text;}
 dismissToast(text:string){if(this.toastElement.textContent===text){clearTimeout(this.toastTimer);this.toastElement.hidden=true;this.toastUntil=0;const next=this.toastQueue.shift();if(next!==undefined)this.showToast(next.text,next.kind);}}
 /** A sound in words, on a line of its own so it never takes the place of a message. */
 private caption(text:string){this.node('#sound-caption-text').textContent=text;const line=this.node('#sound-caption');line.hidden=false;clearTimeout(this.captionTimer);this.captionTimer=window.setTimeout(()=>{line.hidden=true;},4000);}
 toast(text:string,kind?:ToastKind){if(text.startsWith(SOUND_CAPTION)&&!this.hud.hidden){this.caption(text.slice(SOUND_CAPTION.length).replace(/Fictional s/g,'S'));return;}
  // A message that arrives while another is up waits its turn, so a burst of news does not wipe the line before it.
  if(this.toastElement.hidden){this.showToast(text,kind);return;}
  if(this.toastElement.textContent===text||this.toastQueue.some(queued=>queued.text===text))return;
  if(this.toastQueue.length<TOAST_QUEUE_MAX)this.toastQueue.push({text,kind});
  this.scheduleToast(Math.max(0,this.toastUntil-Date.now()));
 }
 private showToast(text:string,kind?:ToastKind){this.toastElement.hidden=false;this.toastElement.classList.toggle('watch-hint',kind==='watch');this.toastElement.textContent=text;this.toastUntil=Date.now()+TOAST_MIN_MS;this.scheduleToast(this.toastQueue.length?TOAST_MIN_MS:TOAST_MS);}
 private scheduleToast(delay:number){clearTimeout(this.toastTimer);this.toastTimer=window.setTimeout(()=>{
   const next=this.toastQueue.shift();
   if(next===undefined){this.toastElement.hidden=true;this.toastUntil=0;return;}
   this.showToast(next.text,next.kind);
 },delay);}
 /** Why the game stopped by itself, folded away, to copy for whoever looks into it (src/app/stop-report.ts). */
 private stopDetails(details?:string){return details?`<details class="stop-details"><summary>Show details</summary><pre tabindex="0">${esc(details)}</pre></details><button class="secondary stop-copy" data-copy-details>Copy details</button>`:'';}
 private wireDetails(){
  const copy=this.overlay.querySelector<HTMLButtonElement>('[data-copy-details]'),box=this.overlay.querySelector<HTMLDetailsElement>('.stop-details'),text=box?.querySelector('pre');if(!copy||!box||!text)return;
  const byHand=()=>{box.open=true;const range=document.createRange();range.selectNodeContents(text);const chosen=window.getSelection();chosen?.removeAllRanges();chosen?.addRange(range);copy.textContent=`Press ${copyShortcut()} to copy the marked text`;};
  copy.addEventListener('click',()=>{if(!navigator.clipboard){byHand();return;}void navigator.clipboard.writeText(text.textContent??'').then(()=>{copy.textContent='Copied';},byHand);});
 }
 /** `connection`: a file did not come, rather than the game itself failing. */
 error(message:string,details?:string,connection=true){
  this.app.querySelector('#loading')!.setAttribute('hidden','');
  const noGraphics=NO_3D_GRAPHICS.test(message),noWasm=!noGraphics&&(typeof WebAssembly==='undefined'||NO_WEBASSEMBLY.test(message)),detail=`<p class="error-detail"><small>What went wrong</small>${esc(message)}</p>`;
  this.showModal('error',noGraphics?'This browser can’t show 3D graphics.':noWasm?'This browser is too old to run the game.':connection?'The road is temporarily unavailable.':'The game ran into an error.',noGraphics
   ?`<p>The game draws its road with WebGL 2 or WebGPU, and neither started here. Your saved drive is safe. Try these, then press Retry:</p><ol class="fixes"><li>Turn on <b>hardware acceleration</b> (also called graphics acceleration) in the browser’s settings, then restart the browser.</li><li>Update the browser, or open the game in a current Chrome, Edge, Firefox or Safari.</li><li>Update the computer’s graphics driver.</li></ol>${detail}`
   :noWasm?`<p>The game runs its physics as WebAssembly, and this browser would not start it. That is usually a browser from before 2022, or a security policy that blocks WebAssembly. Your saved drive is safe. Try these, then press Retry:</p><ol class="fixes"><li>Update the browser, or open the game in a current Chrome, Edge, Firefox or Safari.</li><li>On a managed computer, ask whoever runs its browser policy to allow WebAssembly (<code>'wasm-unsafe-eval'</code> in the Content Security Policy).</li></ol>${detail}`
   :`<p>${connection?'Your saved drive is safe. Check your connection and try again. If it keeps happening, update your browser or choose a lower graphics quality.':'Your saved drive is safe. Retry opens the game again, and Continue journey goes on from your last save. If it happens again, copy the details below.'}</p>${detail}${this.stopDetails(details)}`,`<button class="primary" data-action="retry" data-first>Retry</button>`);this.wireDetails();
 }
 hudUpdate(vehicle:VehicleState,campaign:CampaignState,performanceMode:boolean,now:number,reverse=false,nitroDriver:NitroDriverInput={},repairing=false){this.updateMap(vehicle,campaign,now);if(now-this.lastHud<80)return;this.lastHud=now;this.progressM=campaign.progressM;if(this.awake&&performance.now()>this.awakeUntil){this.awake=false;this.hud.classList.remove('awake');}
 this.flag(this.hud,'settled',campaign.elapsedS>DRIVE_KEYS_S);this.flag(this.hud,'seat',this.cameraMode?.()==='cockpit');
 const set=(id:string,value:string)=>this.text('#'+id,value);const def=getVehicleDefinition(vehicle.definitionId),fraction=def.propulsion==='electric'?vehicle.batteryKwh/def.batteryCapacityKwh:vehicle.fuelL/def.fuelCapacityL,condition=durabilityPercent(vehicle);
 const bar=this.node('#durability-bar');
 if(bar.getAttribute('aria-valuenow')!==String(condition))bar.setAttribute('aria-valuenow',String(condition));
 this.flag(bar,'critical',condition<=25);
 set('durability-label',vehicle.destroyed?'TOTALLED':repairing?'REPAIRING':'CAR');
 if(pack.hud==='a'){
  if(this.lastGear!==vehicle.gear||condition<60||fraction<.18||vehicle.nitroActive)this.showUntil=now+3200
  this.lastGear=vehicle.gear;this.flag(this.hud,'quiet-cruise',now>this.showUntil)
 }
 if(pack.hud==='b'&&this.lastPaint!==vehicle.cosmetics.paint){
  this.lastPaint=vehicle.cosmetics.paint;this.hud.style.setProperty('--body-paint',this.lastPaint)
 }
 set('hud-speed',String(Math.round(Math.abs(vehicle.speedMps)*3.6)));set('hud-gear',reverse?'R':String(vehicle.gear));set('hud-car',def.name);set('hud-time',duration(campaign.elapsedS));set('hud-distance',`${((campaign.jumps?campaign.stats.distanceM:campaign.validatedProgressM)/1000).toFixed(1)} km`);const held=campaign.timeOfDay?.mode,clock=localClock(skyUtcMs(campaign),this.route?.sample(campaign.progressM).lon??GameUI.START_LON_DEG);set('hud-clock',held==='day'?'DAY':held==='night'?'NIGHT':`${clock.text} ${clock.label}`);const sky=drawnWeather(campaign).kind;set('hud-weather',sky==='clear'&&skyCover(campaign.weather)>.3?'CLOUDY':sky.toUpperCase());set('energy-label',def.propulsion==='electric'?'CHARGE':'FUEL');set('energy-value',`${Math.round(fraction*100)}%`);set('nitro-value',`${Math.round(vehicle.nitro)}%`);const nitro=nitroGauge(vehicle,{reverse,...nitroDriver});set('nitro-label',nitro.label);const gauge=this.node('#nitro-gauge');for(const name of ['active','grip','cooldown','low','hot','blocked'])this.flag(gauge,'nitro-'+name,nitro.state===name);this.flag(this.hud,'boosting',vehicle.nitroActive);set('condition-value',`${condition}%`);this.toggle('#heat-status',vehicle.temperatureC>=HOT_ENGINE_C||inHeatLimp(vehicle));this.flag(this.hud,'limp-mode',inHeatLimp(vehicle));const credits=campaign.wallet?.credits??0,cost=repairCost(vehicle,this.atStation),broken=damageScore(vehicle.damage)>0,worn=worstWear(vehicle);set('money-value',formatMoney(credits));
 if(this.hud.querySelector('#touch-more:not([hidden])')){
  const wallet=campaign.wallet
  set('touch-wallet',`${def.name}\nEarned ${formatMoney(wallet?.earned??0)}, spent ${formatMoney(wallet?.spent??0)}`+
   `\n${def.propulsion==='electric'?'Charging up':'Filling up'}: ${formatMoney(Math.ceil(fillCost(vehicle,false)))} at a station, ${formatMoney(Math.ceil(fillCost(vehicle,true)))} from the truck`)
 }
 const slow={credits,atStation:this.atStation,repairing,keys:document.documentElement.classList.contains('touch')?null:this.slowKeys},why=slowReason(vehicle,slow),holding=heldBack(vehicle,nitroDriver,slow);
 // Whatever else is wrong, a hot engine cools while it rests.
 set('heat-status',`${inHeatLimp(vehicle)?'OVERHEATED':'HOT'} · ${Math.round(vehicle.temperatureC)}°C${inHeatLimp(vehicle)&&!why?.includes('TO COOL IT')?' · STOP TO COOL IT':''}`);
 if(why)set('slow-status',why);this.toggle('#slow-status',why!==null);
 // A bend is over in a moment: the line stays long enough to be read, and does not flicker.
 if(holding){set('hold-status',holding);this.heldUntil=now+HELD_LINE_MS;}this.toggle('#hold-status',now<this.heldUntil);
 set('repair-text',vehicle.destroyed?'Totalled':repairing?'Stop repair':broken&&this.atStation?'Repair free':cost>0?`Repair ${repairPriceText(vehicle,this.atStation)}`:'Repair');const repairButton=this.node('#repair-button');this.flag(repairButton,'repair-short',cost>0&&credits<1);this.flag(repairButton,'repair-due',(broken||worn.wear>=WEAR_WARN[0])&&(credits>=1||this.atStation));
 // The most worn part and what is left of it.
 const left=Math.round((1-worn.wear)*100);set('wear-label',worn.wear<.1?'PARTS':worn.part==='suspension'?'SPRINGS':worn.part.toUpperCase());set('wear-value',`${left}%`);this.flag(this.node('#wear-bar'),'critical',worn.wear>=WEAR_WARN[1]);
 for(const [id,value] of [['energy-fill',fraction],['nitro-fill',vehicle.nitro/100],['condition-fill',condition/100],['wear-fill',left/100],['rpm-fill',vehicle.engineRpm/def.redlineRpm]] as const)this.bar('#'+id,value);
 set('hud-limiter',vehicle.limiterEnabled?`LIMIT ${Math.round(vehicle.limiterTargetMps*3.6)}`:'LIMITER OFF');set('hud-cruise',vehicle.cruiseActive?`CRUISE ${Math.round(vehicle.cruiseTargetMps*3.6)}`:'CRUISE OFF');set('hud-mode',performanceMode?'PERFORMANCE':'ROAD');
  // Only what is on, and only trouble worth looking at: a calm drive shows none of these.
  this.toggle('#hud-limiter',vehicle.limiterEnabled);this.toggle('#hud-cruise',vehicle.cruiseActive);this.toggle('#hud-mode',performanceMode);
  const calm=campaign.pursuit.stage==='calm'&&!campaign.pursuit.wanted?.offences;set('pursuit-status',dispatch(campaign,vehicle.speedMps)||pursuitStatusLabel(campaign.pursuit).replace('PURSUIT · PURSUIT','PURSUIT'));this.toggle('#pursuit-status',!calm);this.flag(this.node('#pursuit-status'),'chased',!['calm','noticed','cooldown'].includes(campaign.pursuit.stage));
  set('station-button',stationActionWords(def.propulsion==='electric').button);this.toggle('#station-button',!!this.stationHint?.includes(' HERE'));this.flag(this.node('#drive-keys'),'done',campaign.elapsedS>DRIVE_KEYS_S);
  const serviceFraction=vehicle.service.resource==='electric'&&def.batteryCapacityKwh>0?vehicle.batteryKwh/def.batteryCapacityKwh:fraction;
  set('service-status',['idle','cancelled','complete'].includes(vehicle.service.phase)?(vehicle.service.cooldownS>0&&vehicle.service.reason?vehicle.service.reason:this.stationHint?this.stationHint+(fraction<.9&&!this.stationHintTruck?` · ${formatMoney(Math.ceil(fillCost(vehicle,false)))} TO FILL`:''):'SUPPORT READY'):vehicle.service.mode==='stationary'?(vehicle.service.phase==='transferring'?`${vehicle.service.resource==='electric'?'CHARGING':'FILLING UP'} · ${Math.round(serviceFraction*100)}%${this.bill?` · ${this.bill}`:''}`:'STATION · STAY STOPPED'):(supportTruckHud(vehicle,serviceFraction)??'TRUCK · ON ITS WAY')+(this.bill?` · ${this.bill}`:''));this.toggle('#service-status',this.shown.get('#service-status')!=='SUPPORT READY');this.flag(this.node('#service-status'),'service-active',!['idle','cancelled','complete'].includes(vehicle.service.phase));
 const ranked=isRace(campaign);
 if(ranked){
  const position=getStandings(campaign).findIndex(r=>r.id==='player')+1,total=campaign.rivals.length+1,place=`${position}/${total}`;
  if(this.shown.get('place')!==place){this.shown.set('place',place);this.node('#hud-place').innerHTML=`${position}<span>/${total}</span>`;}
 }
 set('hud-place-label',ranked?'POSITION':'FREEPLAY');this.flag(this.hud,'race',ranked);this.toggle('#hud-place',ranked);
 const nearFinish=this.hopeApproach || (this.route?.endsAtHope && campaign.progressM>=this.route.length-1000);
 const launched=this.hopeDrive&&campaign.progressM>=1000;
 const region=(eyebrow:string,place:string)=>{this.text('.region .eyebrow',eyebrow);this.text('.region h2',place);};
 if(!this.race)region(nearFinish?'WATER AVENUE':launched?'EASTBOUND':'PACIFIC LAUNCH',nearFinish?'Hope':launched?'Highway 1 · BC':'Horseshoe Bay');
 const remaining=Math.max(0,HOPE_SCORING_CHAINAGE_M-campaign.progressM);
 const update=launched?`Follow Highway 1 east · ${(remaining/1000).toFixed(1)} km to Hope`:campaign.story.objective;
 const approach=campaign.status==='finale'?'Slowing to a stop on Water Avenue.':'Water Avenue · Cross Douglas Street and let the car stop.';
 this.toggle('#story',campaign.story.visible);set('story-speaker',campaign.story.speaker);set('story-text',campaign.story.currentText);
 if(this.race){
  const h=raceHud(campaign.progressM,campaign.status==='finale'||campaign.status==='finished',this.race.sections,campaign.nextCheckpointM);
  region(h.eyebrow,h.place);set('hud-checkpoint',h.next?`${h.next.name} in ${h.next.km} km`:h.checkpoint);
  set('objective-copy',campaign.director.active?.description??(['restart-required','coverage-end'].includes(campaign.status)?campaign.story.objective:h.target??h.objective));
  return;
 }
 set('objective-copy',this.hopeApproach?'Cross Douglas Street and stop on Water Avenue.':
  nearFinish&&this.hopeDrive?approach:campaign.director.active?.description??update);
 set('hud-checkpoint',this.hopeDrive&&campaign.nextCheckpointM>HOPE_SCORING_CHAINAGE_M?'FINISH · HOPE 171.275 KM':this.route&&!this.hopeDrive&&!this.route.fullRouteComplete?`${(this.route.length/1000).toFixed(2)} KM MAPPED SECTION`:`NEXT SAVE · ${(campaign.nextCheckpointM/1000).toFixed(0)} KM`);}
 get hasStarted(){return this.started;}
 dispose(){clearTimeout(this.toastTimer);clearTimeout(this.captionTimer);clearTimeout(this.signTimer);this.gamepad.dispose();this.highwayMap?.dispose();this.land?.dispose();this.cornerLand?.dispose();this.mapObserver?.disconnect();this.abort.abort();}
}
