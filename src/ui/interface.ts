import {keyLabel,QUALITY_NAMES} from '../app/settings';
import type {Action,Settings} from '../app/settings';
import {VEHICLES,getVehicleDefinition,TUNING_LIMITS,TUNING_PRESETS,durabilityPercent,inHeatLimp} from '../vehicles';
import type {VehicleState,VehicleTuning} from '../vehicles';
import {nitroGauge,type NitroDriverInput} from './nitro-gauge';
import {getStandings,formatMoney} from '../race';
import type {CampaignState,CountdownCue} from '../race';
import {GamepadMenu,moveFocus,FOCUSABLE,type FocusDirection} from './gamepad-menu';
import {HOPE_SCORING_CHAINAGE_M,type WorldRoute,type WorldManifest} from '../world/route';
import {localClock} from '../world/time-zones';
import {localVerticalAt,trueNorthRad} from '../world/race-vertical';
import {HOPE_HIGHWAY_1_OSM_ROADSIDE} from '../world/generated/hope-highway-1-osm-roadside';
import {raceFinish,racePlaces,raceHud,type RaceSection} from '../race/legs';
import {repairCost} from '../app/repair';
import {supportTruckHud} from '../app/support-truck';
import {pursuitStatusLabel} from '../ai/pursuit';
import {Minimap,MINIMAP_ZOOMS,type MinimapMarker,type MinimapZoom} from './minimap';
import {PlaceTracker,areaKindLabel,loadMinimapData,type MapArea} from './minimap-data';
import {MapRegions} from './minimap-regions';
import {ROUTE_CREDITS} from './generated/route-credits';
import {FAR_TERRAIN_TILES} from '../render/generated/far-terrain';
import {HIGHWAY_1_MAP_ATTRIBUTION,HIGHWAY_1_MAP_REGIONS,HIGHWAY_1_OVERVIEW} from './generated/highway-1-map';
/** What the corner map needs to know of the world's police cars (src/ai/world-actors.ts). */
export interface MapTrafficActor {kind:string;status:string;vehicle:{position:{x:number;y:number;z:number}}}
/** The race the page drives: one stage over every mapped section (src/race/legs.ts). */
export interface UIRace {sections:readonly RaceSection[]}
export const esc=(text:unknown)=>String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
/** Towns named on the menu; the race passes many more. */
const MENU_PLACES=['Kamloops','Banff','Calgary','Winnipeg','Thunder Bay','Ottawa','Moncton'];
/** Player-facing names of the bindable actions (controls dialog, remapping messages). */
export const ACTION_LABELS:Readonly<Record<Action,string>>={throttle:'Accelerate',brake:'Brake and reverse',left:'Steer left',right:'Steer right',handbrake:'Handbrake',brakeOnly:'Brake without reversing',nitro:'Nitro',reset:'Back on the road',gearUp:'Shift up',gearDown:'Shift down',performance:'Performance mode',cruise:'Cruise control',limiter:'Speed limiter',targetUp:'Raise target speed',targetDown:'Lower target speed',service:'Call the support truck',repair:'Start or stop repair ($120/s)',camera:'Change camera',autopilot:'Autopilot',photo:'Photo mode',pause:'Pause or resume'};
const BINDING_GROUPS:readonly (readonly [string,readonly Action[]])[]=[['Driving',['throttle','brake','left','right','handbrake','brakeOnly','nitro','reset','gearUp','gearDown']],['Speed and support',['performance','cruise','limiter','targetUp','targetDown','service','repair']],['View and menus',['camera','autopilot','photo','pause']]];
const PERCENT=new Set(['master','engine','vehicles','ui','environment','music','siren','renderScale','textScale','deadzone']);
/** How a slider's value reads beside its label. */
export function sliderText(key:string,value:number):string{return PERCENT.has(key)?`${Math.round(value*100)}%`:key==='fov'?`${Math.round(value)}°`:value.toFixed(2);}
/** Above this the engine loses power (src/vehicles/limp.ts), so the HUD starts to show the temperature. */
const HOT_ENGINE_C=110;
/** Race time during which a new drive shows the driving keys. */
const DRIVE_KEYS_S=30;
export type UIAction=(action:string,value?:string)=>void;
const iconArrow='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16M13 5l7 7-7 7"/></svg>';
export function duration(seconds:number){return `${Math.floor(seconds/3600).toString().padStart(2,'0')}:${Math.floor(seconds/60%60).toString().padStart(2,'0')}:${Math.floor(seconds%60).toString().padStart(2,'0')}`;}
/** Selector that finds the same control again after its dialog was redrawn. */
function focusKey(element:Element|null):string|null{
 if(!(element instanceof HTMLElement))return null;if(element.id)return `#${element.id}`;
 for(const name of ['action','setting','tune','cosmetic'] as const){const value=element.dataset[name];if(value)return `[data-${name}="${value}"]${element.dataset.value?`[data-value="${element.dataset.value}"]`:''}`;}
 return null;
}
export class GameUI {
 canvas:HTMLCanvasElement;private app:HTMLElement;private menu:HTMLElement;private hud:HTMLElement;private overlay:HTMLElement;private toastElement:HTMLElement;private toastTimer=0;
 private abort=new AbortController();private previousFocus:HTMLElement|null=null;private minimap:Minimap|null=null;private mapZoom:MinimapZoom='near';private lastMap=0;private mapRegions:MapRegions|null=null;private overviewLoad:Promise<void>|null=null;private readonly places=new PlaceTracker();private currentArea:MapArea|null=null;private signTimer=0;private mapKeyFree=true;
 /** World actors for police markers on the corner map; set by the game. */
 mapTraffic:(()=>Iterable<MapTrafficActor>)|null=null;
 /** Horseshoe Bay longitude, used until a route is loaded. */
 private static readonly START_LON_DEG=-123.272;
 private hopeApproach=false;
 private hopeDrive=false;
 private race:UIRace|null=null;
 private lastHud=0;/** Next fuel or charging stop, set by the game each step. */ stationHint:string|null=null;private route:WorldRoute|null=null;private started=false;modal='';
 constructor(private readonly action:UIAction){
  this.app=document.querySelector('#app')!;
  this.app.innerHTML=`<canvas id="world" aria-label="TransCanada Race 3D driving scene" tabindex="-1"></canvas>
   <div class="scene-shade" aria-hidden="true"></div>
   <header class="topbar"><a class="wordmark" href="#" data-action="home" aria-label="TransCanada Race home"><span class="road-symbol" aria-hidden="true"><i></i></span><span>TransCanada <b>Race</b></span></a><div class="edition"><span class="status-dot"></span> PREVIEW BUILD<span id="renderer-label" hidden></span></div></header>
   <main id="menu" class="main-menu"><div class="menu-copy"><p class="eyebrow"><span class="small-rule"></span> TRANS-CANADA HIGHWAY</p><h1>From the coast<br>to <em>Hope.</em></h1><p class="menu-description">Follow Highway 1 from Horseshoe Bay to Hope, British Columbia.</p><div class="menu-actions"><button class="primary" data-action="new">Start driving ${iconArrow}</button><button class="secondary" data-action="continue" id="continue-button" disabled>Continue journey <span>NO SAVED DRIVE</span></button></div><nav class="menu-links" aria-label="Game menu"><button data-action="garage">Garage<span>${VEHICLES.length} cars</span></button><button data-action="settings">Settings</button><button data-action="controls">Controls</button></nav></div>
    <aside class="location-card"><p class="eyebrow">PACIFIC LAUNCH</p><h2>Horseshoe Bay</h2><p>British Columbia, Canada</p><div class="location-line"></div><span id="coverage-label">Loading the route</span><p class="development-note">This development build opens the Horseshoe Bay section. The route to Hope is under construction.</p></aside>
    <footer class="menu-footer"><button data-action="credits">Credits &amp; geographic sources</button><a href="/about">About the game</a><button data-action="fullscreen" id="fullscreen-button">Fullscreen</button></footer>
   </main>
   <section id="hud" class="hud" hidden aria-label="Driving instruments"><div class="hud-top"><div class="region"><p class="eyebrow">PACIFIC LAUNCH</p><h2>Horseshoe Bay</h2><span id="hud-clock">--:--</span><span class="weather" id="hud-weather">CLEAR</span></div><div class="race-position"><small id="hud-place-label">POSITION</small><b id="hud-place">16<span>/16</span></b><time id="hud-time">00:00:00</time></div></div>
    <div class="objective" id="hud-objective"><span class="objective-marker"></span><div><small>OBJECTIVE</small><p id="objective-copy">Follow the mapped route east.</p></div></div>
    <div class="story" id="story" hidden><div><small id="story-speaker"></small><p id="story-text"></p></div><button data-action="skip-story" aria-label="Dismiss story">×</button></div>
    <div class="hud-bottom"><div class="map-card"><canvas id="route-map" class="minimap" role="img" aria-label="Map around your car: roads, towns and the race road. Click or press M to change the zoom." title="Click or press M to change the map zoom"></canvas><div><strong id="hud-distance">0.00 km</strong><span id="hud-checkpoint">NEXT SAVE · 25 KM</span></div></div><div class="telemetry"><div class="vehicle-name" id="hud-car"></div><div class="speed-row"><div class="gear"><small>GEAR</small><b id="hud-gear">1</b></div><b class="speed" id="hud-speed">0</b><span class="speed-unit">km/h</span></div><div class="rpm-track"><span id="rpm-fill"></span></div><div class="resources"><label><span id="energy-label">FUEL</span><b id="energy-value">100%</b><i><span id="energy-fill"></span></i></label><label id="nitro-gauge" class="nitro-gauge"><span id="nitro-label">NITRO</span><b id="nitro-value">100%</b><i><span id="nitro-fill"></span></i></label><label class="damage-gauge"><span id="durability-label">DURABILITY</span><b id="condition-value">100%</b><i id="durability-bar" role="meter" aria-label="Car durability" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"><span id="condition-fill"></span></i></label><label class="money-gauge"><span id="money-label">MONEY</span><b id="money-value">$0</b></label></div><div class="speed-controls"><span id="hud-limiter" hidden>LIMITER OFF</span><span id="hud-cruise" hidden>CRUISE OFF</span><span id="hud-mode" hidden>ROAD</span></div></div><div class="systems"><div id="pursuit-status" hidden>PURSUIT · CALM</div><div id="heat-status" hidden>35°C</div><div id="service-status">SUPPORT READY</div></div></div>
    <div id="watch-banner" class="watch-banner" role="status" hidden><strong>AUTOPILOT IS DRIVING</strong><span>Drag to look around · Right-drag to move · Scroll to zoom · <kbd id="watch-camera-key">V</kbd> driver's seat or outside view · <kbd id="watch-autopilot-key">O</kbd> take back control</span></div><p class="drive-keys" id="drive-keys" aria-label="Driving keys"></p><nav class="driving-shortcuts" aria-label="Driving shortcuts"><button data-action="pause"><kbd>ESC</kbd> Pause</button><button id="hold-brake" type="button" title="Hold to brake without reversing"><kbd>B</kbd> Brake</button><button data-action="camera"><kbd>V</kbd> Camera</button><button data-action="autopilot" id="autopilot-button" aria-pressed="false"><kbd>O</kbd> <span id="autopilot-text">Autopilot</span></button><button data-action="service"><kbd>F</kbd> Support</button><button data-action="photo"><kbd>P</kbd> Photo</button><button data-action="repair" id="repair-button"><kbd>G</kbd> <span id="repair-text">Repair</span></button><button data-action="station-service" id="station-button" hidden>Fill up here</button></nav>
   </section>
   <div id="photo-tools" class="photo-tools" hidden><div><strong>PHOTO MODE</strong><span>Drag to orbit · Scroll to zoom · Your drive is paused</span></div><button class="secondary" data-action="capture">Save photo</button><button data-action="photo-exit">Return to drive</button></div>
   <div id="overlay" class="overlay" hidden></div><div class="toast" id="toast" role="status" aria-live="polite" hidden></div><div class="place-sign" id="place-sign" role="status" aria-live="polite" hidden><small>ENTERING</small><strong id="place-sign-name"></strong><span id="place-sign-kind"></span></div><div class="crash-banner" id="crash-banner" role="alert" hidden></div><div class="race-countdown" id="race-countdown" aria-live="assertive" aria-atomic="true" hidden></div><div class="loading" id="loading"><div class="loading-card"><span class="wordmark"><span class="road-symbol" aria-hidden="true"></span><span>TransCanada <b>Race</b></span></span><h2 id="loading-title">Preparing your drive</h2><p id="loading-text" role="status">Loading the road…</p><div class="loading-line" id="loading-line" role="progressbar" aria-labelledby="loading-title"><i></i></div></div></div>`;
  this.canvas=this.app.querySelector('#world')!;this.setupMinimap();this.menu=this.app.querySelector('#menu')!;this.hud=this.app.querySelector('#hud')!;this.overlay=this.app.querySelector('#overlay')!;this.toastElement=this.app.querySelector('#toast')!;
  this.app.addEventListener('click',e=>{const b=(e.target as Element).closest<HTMLElement>('[data-action]');if(!b||b instanceof HTMLButtonElement&&b.disabled)return;e.preventDefault();this.action(b.dataset.action!,b.dataset.value);if(this.hud.contains(b))b.blur();},{signal:this.abort.signal});
  // The arrow keys move between buttons and links; fields keep them for their own values.
  this.app.addEventListener('keydown',e=>{const direction=/^Arrow(Up|Down|Left|Right)$/.exec(e.key)?.[1]?.toLowerCase() as FocusDirection|undefined,root=this.menuRoot();if(!direction||!root||!(e.target instanceof HTMLButtonElement||e.target instanceof HTMLAnchorElement))return;if(moveFocus(root,direction))e.preventDefault();},{signal:this.abort.signal});
  this.gamepad=new GamepadMenu({root:()=>this.menuRoot(),back:()=>{if(this.held?.cancel)this.action(this.held.cancel);else if(this.modal&&this.overlay.querySelector('[data-action="close"]'))this.action('close');else if(!this.menu.hidden)return;else this.action('pause');},start:()=>{if(this.menu.hidden&&(!this.modal||this.modal==='pause'))this.action('pause');}});
  this.app.addEventListener('change',e=>{const id=(e.target as Element).id;if(id==='start-mode')this.syncStartMode();else if(id==='start-scenery')this.syncStartScenery();},{signal:this.abort.signal});
  const fullscreen=this.app.querySelector<HTMLElement>('#fullscreen-button')!;document.addEventListener('fullscreenchange',()=>{fullscreen.textContent=document.fullscreenElement?'Exit fullscreen':'Fullscreen';},{signal:this.abort.signal});
  this.overlay.addEventListener('keydown',e=>{if(e.key!=='Tab')return;const items=[...this.overlay.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(item=>item.tabIndex>=0);if(!items.length)return;const first=items[0]!,last=items[items.length-1]!;if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}},{signal:this.abort.signal});
 }
 private readonly gamepad:GamepadMenu;private savedDrive=false;private mapSize:{width:number;height:number}|null=null;private mapObserver:ResizeObserver|null=null;
 private readonly nodes=new Map<string,HTMLElement>();private readonly shown=new Map<string,string>();
 /** HUD elements are looked up once; they live as long as the page. */
 private node(selector:string):HTMLElement{let found=this.nodes.get(selector);if(!found){found=this.app.querySelector<HTMLElement>(selector)!;this.nodes.set(selector,found);}return found;}
 /** Writes text only when it changed, so a steady HUD costs no layout. */
 private text(selector:string,value:string){if(this.shown.get(selector)===value)return;this.shown.set(selector,value);this.node(selector).textContent=value;}
 private toggle(selector:string,visible:boolean){const element=this.node(selector);if(element.hidden===visible)element.hidden=!visible;}
 /** Bars scale instead of changing width: no layout, only compositing. */
 private bar(selector:string,value:number){const amount=(Math.round(Math.max(0,Math.min(1,value))*200)/200).toString();if(this.shown.get(selector)===amount)return;this.shown.set(selector,amount);this.node(selector).style.transform=`scaleX(${amount})`;}
 /** Where the focus moves with arrow keys or a controller; null while driving. */
 private menuRoot():HTMLElement|null{return this.modal?this.overlay:!this.menu.hidden?this.menu:!this.app.querySelector<HTMLElement>('#photo-tools')!.hidden?this.app.querySelector<HTMLElement>('#photo-tools'):null;}
 /** `progress` 0 to 1 fills the bar; without it the bar only shows that work goes on. */
 loading(text:string,progress?:number){
  this.app.querySelector('#loading')!.removeAttribute('hidden');this.app.querySelector('#loading-text')!.textContent=text;
  const line=this.app.querySelector<HTMLElement>('#loading-line')!;line.classList.toggle('measured',progress!==undefined);
  if(progress===undefined)line.removeAttribute('aria-valuenow');else{line.setAttribute('aria-valuenow',String(Math.round(progress*100)));line.querySelector<HTMLElement>('i')!.style.transform=`scaleX(${progress})`;}
 }
 ready(route:WorldRoute,manifest:WorldManifest,api:string){
  this.hopeApproach=route.endsAtHope && route.length<=1000;
  if(this.hopeApproach){
   this.app.querySelector('.location-card h2')!.textContent='Hope';
   this.app.querySelector('.menu-description')!.textContent='Water Avenue · isolated finish approach';
   this.app.querySelector('.development-note')!.textContent='Development section in Hope. Finish scoring is disabled.';
  }
  this.route=route;this.app.querySelector('#loading')!.setAttribute('hidden','');this.app.querySelector('#coverage-label')!.textContent=`${(route.length/1000).toFixed(2)} km playable · 1:1 scale`;this.app.querySelector('#renderer-label')!.textContent=api;
  this.places.reset();this.currentArea=null;
  if(this.minimap){this.minimap.setRoute(route.line??route.points,route.endsAtHope?HOPE_SCORING_CHAINAGE_M:this.race&&route.sections.length?raceFinish(this.race.sections).chainageM:null);this.loadMap();}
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
  set('.menu-copy .eyebrow','ONE STAGE · TRANS-CANADA HIGHWAY');
  this.app.querySelector('.menu-copy h1')!.innerHTML=`${esc(first.from)}<br>to <em>${esc(last.to)}.</em>`;
  set('.menu-description',`Follow the Trans-Canada from ${first.from} to ${finish.name} in one drive${along.length?`, by way of ${along.length>1?along.slice(0,-1).join(', ')+' and '+along.at(-1):along[0]}`:''}. A checkpoint every 10 km.`);
  set('.location-card .eyebrow',first.region.toUpperCase());set('.location-card h2',first.from);
  set('#coverage-label',`${(finish.chainageM/1000).toFixed(2)} km to ${finish.name} · 1:1 scale`);
  set('.development-note','In development: some grades, bridges and tunnels are estimates.');
 }
 private setupMinimap(){
  const canvas=this.app.querySelector<HTMLCanvasElement>('#route-map')!;
  if(typeof Path2D==='undefined'||!canvas.getContext?.('2d'))return;
  this.minimap=new Minimap(canvas);
  try{const saved=localStorage.getItem('tcr-minimap-zoom');if(MINIMAP_ZOOMS.includes(saved as MinimapZoom))this.mapZoom=saved as MinimapZoom;}catch{/* storage unavailable */}
  // Its size is observed, not read every frame, which would force a layout while driving.
  if(typeof ResizeObserver!=='undefined'){this.mapObserver=new ResizeObserver(entries=>{const box=entries.at(-1)!.contentRect;if(box.width&&box.height)this.mapSize={width:box.width,height:box.height};});this.mapObserver.observe(canvas);}
  canvas.addEventListener('click',()=>this.cycleMapZoom(),{signal:this.abort.signal});
  window.addEventListener('keydown',e=>{if(e.code!=='KeyM'||e.repeat||!this.mapKeyFree||this.modal||this.hud.hidden||e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement)return;this.cycleMapZoom();},{signal:this.abort.signal});
 }
 /** Near (heading-up, follows speed), area (about 25 km) and the whole stage. */
 cycleMapZoom(){this.mapZoom=MINIMAP_ZOOMS[(MINIMAP_ZOOMS.indexOf(this.mapZoom)+1)%MINIMAP_ZOOMS.length]!;this.lastMap=0;this.loadOverview();try{localStorage.setItem('tcr-minimap-zoom',this.mapZoom);}catch{/* storage unavailable */}}
 get minimapZoom(){return this.mapZoom;}
 private loadMap(){
  if(this.mapRegions||!this.minimap)return;
  // The start's region now, so that it is there when the drive begins; from then on the car's (followMap).
  this.mapRegions=new MapRegions(HIGHWAY_1_MAP_REGIONS);this.mapRegions.at(GameUI.START_LON_DEG,performance.now());this.loadOverview();
 }
 /** The whole route in outline, once the player asks to see the stage. */
 private loadOverview(){
  if(this.overviewLoad||this.mapZoom!=='stage'||!this.minimap||!this.race)return;
  this.overviewLoad=loadMinimapData(HIGHWAY_1_OVERVIEW).then(data=>{this.minimap?.setOverview(data);this.lastMap=0;}).catch(()=>{this.overviewLoad=null;/* the map keeps the race road; asked for again with the next change of zoom */});
 }
 /** Exchanges the map's region as the car goes on. */
 private followMap(map:Minimap,lon:number,now:number){const data=this.mapRegions?.at(lon,now);if(data&&data!==map.mapData)map.setData(data);}
 /** Draws the corner map (up to 30 times a second) and shows the sign on entering a municipality. */
 private updateMap(vehicle:VehicleState,campaign:CampaignState,now:number){
  const map=this.minimap,route=this.route;if(!map||!route||now-this.lastMap<33)return;
  const dt=this.lastMap?Math.min(.25,(now-this.lastMap)/1000):0;this.lastMap=now;
  // The map is drawn to true north; the frame's own +z turns away from it (by 42 degrees at the eastern end).
  let lon:number,lat:number,north:number;try{({lon,lat}=route.frame.toGlobal(vehicle.position));north=trueNorthRad(localVerticalAt(route.frame,vehicle.position));}catch{return;}
  const data=map.mapData;if(data){const area=this.places.update(data,...map.mapXY(lon,lat),campaign.elapsedS);this.currentArea=this.places.current;if(area)this.placeSign(area);}
  this.followMap(map,lon,now);const markers:MinimapMarker[]=[];
  for(const rival of campaign.rivals)if(rival.status==='racing'||rival.status==='servicing'){const p=route.sample(rival.progressM);markers.push({lon:p.lon,lat:p.lat,kind:'rival',colour:rival.colour});}
  for(const actor of this.mapTraffic?.()??[])if(actor.kind==='police'&&actor.status!=='disabled'&&actor.status!=='withdrawing'){try{const g=route.frame.toGlobal(actor.vehicle.position);markers.push({lon:g.lon,lat:g.lat,kind:'police'});}catch{/* skip */}}
  const canvas=this.node('#route-map') as HTMLCanvasElement,size=this.mapSize??{width:canvas.clientWidth,height:canvas.clientHeight},dpr=Math.min(2,window.devicePixelRatio||1),w=Math.round(size.width*dpr),h=Math.round(size.height*dpr);
  if(w&&h&&(canvas.width!==w||canvas.height!==h)){canvas.width=w;canvas.height=h;}
  map.draw({lon,lat,heading:vehicle.heading-north,speedMps:vehicle.speedMps,progressM:campaign.progressM,markers,zoom:this.mapZoom,dt},dpr,this.currentArea);
 }
 /** "Entering <name>" with the municipality's kind, for a few seconds. */
 placeSign(area:Pick<MapArea,'name'|'kind'>){
  const sign=this.app.querySelector<HTMLElement>('#place-sign');if(!sign)return;
  this.app.querySelector('#place-sign-name')!.textContent=area.name;this.app.querySelector('#place-sign-kind')!.textContent=areaKindLabel(area).toUpperCase();
  sign.hidden=false;sign.classList.remove('leaving');clearTimeout(this.signTimer);
  this.signTimer=window.setTimeout(()=>{sign.classList.add('leaving');this.signTimer=window.setTimeout(()=>{sign.hidden=true;sign.classList.remove('leaving');},600);},4200);
 }
 setContinue(available:boolean){this.savedDrive=available;const b=this.app.querySelector<HTMLButtonElement>('#continue-button')!;b.disabled=!available;b.querySelector('span')!.textContent=available?'Your last drive':'No saved drive';}
 setMode(mode:'menu'|'driving'|'paused'|'photo'|'replay'){this.menu.hidden=mode!=='menu';this.hud.hidden=mode!=='driving';this.app.querySelector<HTMLElement>('#photo-tools')!.hidden=mode!=='photo';this.app.classList.toggle('in-drive',mode!=='menu');this.app.classList.toggle('in-hud',mode==='driving');this.app.classList.toggle('in-photo',mode==='photo');if(mode==='driving')this.started=true;}
 /** A new canvas in the old one's place: a lost or differently typed graphics context stays with its canvas for good. */
 freshCanvas():HTMLCanvasElement{const next=this.canvas.cloneNode(false) as HTMLCanvasElement;this.canvas.replaceWith(next);this.canvas=next;return next;}
 private modalInert(enabled:boolean){for(const child of this.app.children)if(child instanceof HTMLElement&&child!==this.overlay&&child!==this.toastElement)child.inert=enabled&&!(child===this.canvas&&this.modal==='replay');}
 showModal(id:string,title:string,body:string,footer='',closable=id!=='error'){
  if(!this.modal)this.previousFocus=document.activeElement as HTMLElement;
  if(this.overlay.contains(this.toastElement))this.app.append(this.toastElement);
  // The same dialog drawn again (a car chosen, a key bound, defaults restored) stays where the player was in it.
  const again=this.modal===id,scroll=again?(['.dialog-body','.car-grid'] as const).map(selector=>[selector,this.overlay.querySelector(selector)?.scrollTop??0,this.overlay.querySelector(selector)?.scrollLeft??0] as const):[],kept=again?focusKey(document.activeElement):null;
  this.modal=id;this.overlay.hidden=false;this.overlay.classList.toggle('replay-overlay',id==='replay');this.modalInert(true);
  this.overlay.innerHTML=`<section class="dialog dialog-${esc(id)}" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><div class="dialog-header"><h2 id="dialog-title">${esc(title)}</h2>${closable?'<button class="close" data-action="close" aria-label="Close dialog"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>':''}</div><div class="dialog-body">${body}</div>${footer?`<div class="dialog-footer">${footer}</div>`:''}</section>`;
  if(id==='pause')this.overlay.querySelector('.dialog-body')!.prepend(this.toastElement);
  for(const [selector,top,left] of scroll){const element=this.overlay.querySelector(selector);if(element){element.scrollTop=top;element.scrollLeft=left;}}
  if(kept){this.overlay.querySelector<HTMLElement>(kept)?.focus({preventScroll:true});if(this.overlay.contains(document.activeElement))return;}
  // The main choice gets the focus, not the close button.
  requestAnimationFrame(()=>{if(this.modal===id)(this.overlay.querySelector<HTMLElement>('[data-first]:not([disabled])')??this.overlay.querySelector<HTMLElement>('.dialog-body :is(button,input,select):not([disabled]),.dialog-footer .primary')??this.overlay.querySelector<HTMLElement>('button:not([disabled])'))?.focus({preventScroll:true});});
 }
 closeModal(){if(this.overlay.contains(this.toastElement))this.app.append(this.toastElement);this.overlay.hidden=true;this.overlay.innerHTML='';this.overlay.classList.remove('replay-overlay');this.modal='';this.modalInert(false);if(this.previousFocus?.isConnected)this.previousFocus.focus();this.previousFocus=null;}
 /** Watch mode on or off: the banner, the HUD button's state and the driving-key hints. */
 setAutopilot(on:boolean){
  this.app.querySelector<HTMLElement>('#watch-banner')!.hidden=!on;this.app.querySelector<HTMLElement>('#drive-keys')!.hidden=on;
  const button=this.app.querySelector<HTMLElement>('#autopilot-button')!;button.setAttribute('aria-pressed',String(on));button.classList.toggle('autopilot-on',on);
  this.app.querySelector('#autopilot-text')!.textContent=on?'Take control':'Autopilot';this.hud.classList.toggle('watching',on);
 }
 updateBindings(settings:Settings){
  this.mapKeyFree=!Object.values(settings.bindings).includes('KeyM');
  document.documentElement.classList.toggle('reduce-motion',settings.reducedMotion);
  this.app.querySelector('#hold-brake kbd')!.textContent=keyLabel(settings.bindings.brakeOnly);
  this.app.querySelector('#watch-camera-key')!.textContent=keyLabel(settings.bindings.camera);this.app.querySelector('#watch-autopilot-key')!.textContent=keyLabel(settings.bindings.autopilot);
  for(const action of ['pause','camera','service','photo','repair','autopilot'] as const){const key=this.app.querySelector(`[data-action="${action}"] kbd`);if(key)key.textContent=keyLabel(settings.bindings[action]);}
  const b=settings.bindings,k=(action:Action)=>`<kbd>${esc(keyLabel(b[action]))}</kbd>`,nitroKeys=b.nitro==='ShiftLeft'&&!Object.values(b).includes('ShiftRight')?'<kbd>Shift</kbd>':k('nitro');
  this.app.querySelector('#drive-keys')!.innerHTML=`<span>${k('throttle')}<kbd>↑</kbd> Drive</span><span>${k('brake')}<kbd>↓</kbd> Brake · hold to reverse</span><span>${k('left')}${k('right')}<kbd>←</kbd><kbd>→</kbd> Steer</span><span>${nitroKeys}+${k('throttle')} Nitro</span><span>${k('handbrake')} Handbrake</span><span>${k('reset')} Back on road</span>`;}
 private speedLimitField(id:string,vehicle?:VehicleState){
  const max=vehicle?Math.round(getVehicleDefinition(vehicle.definitionId).boostedEnvelopeMps*3.6):530;
  const value=vehicle?.limiterEnabled?Math.round(vehicle.limiterTargetMps*3.6):'';
  return `<label class="field speed-limit"><span>Maximum speed (km/h)</span><input id="${id}" type="number" min="1" max="${max}" step="1" inputmode="numeric" placeholder="Off" value="${value}"><small>1–${max} km/h. Leave blank for no limit.</small></label>`;
 }
 pause(reason='Your journey is paused.',options:{canResume:boolean;canRestore:boolean;canSave:boolean;vehicle?:VehicleState;arrived?:boolean;arrivedAt?:string;next?:string;reload?:boolean}={canResume:true,canRestore:true,canSave:true}){
  const {canResume,canRestore,canSave,arrived}=options,[headline,...facts]=arrived?reason.split(' • '):[reason],off=(enabled:boolean)=>enabled?'':'disabled';
  const stats=facts.map(fact=>/^(.*?) (\d.*?)\.?$/.exec(fact)).filter(match=>match!==null).map(match=>`<div><dt>${esc(match[1])}</dt><dd>${esc(match[2])}</dd></div>`).join('');
  const resume=`<button class="${canResume?'primary':'secondary'}" data-action="resume" ${canResume?'data-first':'disabled'} ${arrived&&!canResume?'hidden':''}>Continue driving ${iconArrow}</button>`;
  // Whatever moves the player on comes first: carry on, else the checkpoint, else the menu.
  const recover=!canResume&&!arrived&&canRestore,home=!canResume&&!recover;
  const restore=`<button class="${recover?'primary':'secondary'}" data-action="restart" ${recover?'data-first':''} ${off(canRestore)}>Restore checkpoint${recover?` ${iconArrow}`:''}</button>`,menu=`<button class="${home?'primary':''}" data-action="home" ${home?'data-first':''}>Main menu${home?` ${iconArrow}`:''}</button>`;
  this.showModal('pause',arrived?`Welcome to ${options.arrivedAt??'Hope'}.`:canResume?'Paused':'Drive stopped',`<p class="pause-reason">${esc(headline)}${facts.length&&!/[.!]$/.test(headline!)?'.':''}</p>${options.reload?`<p class="fine-print">${canSave?'Your drive is saved before the page reloads.':'This drive cannot be saved where the car is now: reloading goes back to the last save.'}</p>`:''}${stats?`<dl class="results">${stats}</dl>`:''}<div class="pause-actions">${options.reload?'<button class="primary" data-action="retry">Reload the page</button>':''}${options.next?`<button class="primary" data-action="next-leg">${esc(options.next)} ${iconArrow}</button>`:''}${canResume?resume:''}${recover?restore:''}${home?menu:''}<button class="secondary" data-action="save" ${off(canSave)}>Save drive</button>${recover?'':restore}<button data-action="station-service" ${off(canResume)}>Fill up at this station</button><button data-action="photo">Photo mode</button><button data-action="replay">Replay your drive</button><button data-action="settings">Settings</button><button data-action="controls">Controls</button>${home?'':menu}${canResume?'':resume}</div>${canSave||arrived?'':`<p class="fine-print">Save drive needs the car on the road with its wheels on the ground.</p>`}${canRestore||arrived?'':'<p class="fine-print">This drive has no checkpoint to go back to yet.</p>'}${canResume?this.speedLimitField('pause-speed',options.vehicle):''}<h3>Files</h3><div class="file-actions"><button data-action="export">Export save</button><label class="file-control">Import save<input type="file" id="import-save" accept="application/json,.json"/></label><label class="file-control">Import replay<input type="file" id="import-replay" accept=".tcrreplay,.json,application/json,application/octet-stream"/></label></div><p class="fine-print">Saves stay in this browser. Export a copy before you clear browser data.</p>`,'',canResume);
 }
 garage(vehicle:VehicleState){const def=getVehicleDefinition(vehicle.definitionId),tun=vehicle.tuning;
  const cards=VEHICLES.map(v=>`<button class="car-card ${v.id===def.id?'selected':''}" data-action="select-car" data-value="${esc(v.id)}" aria-pressed="${v.id===def.id}" ${v.id===def.id?'data-first':''}><span class="car-swatch" style="--paint:${esc(v.baseColor)}"><svg viewBox="0 0 150 50" aria-hidden="true"><path d="M6 33 19 23 50 19 65 8 100 9 119 25 143 29 145 39H6Z"/><circle cx="34" cy="38" r="10"/><circle cx="118" cy="38" r="10"/></svg></span><strong>${esc(v.name)}</strong><small>${v.propulsion[0]!.toUpperCase()+v.propulsion.slice(1)} · ${Math.round(v.peakPowerW/1000)} kW</small></button>`).join('');
  const sliders=Object.entries(TUNING_LIMITS).map(([key,[min,max]])=>`<label class="range-field"><span>${esc({power:'Power delivery',finalDrive:'Final drive',aero:'Aerodynamic load',suspension:'Spring rate',brakeBias:'Front brake balance'}[key as keyof typeof TUNING_LIMITS])}<output>${Number(tun[key as keyof VehicleTuning]).toFixed(2)}</output></span><input data-tune="${key}" type="range" min="${min}" max="${max}" step="0.01" value="${tun[key as keyof VehicleTuning]}"/></label>`).join('');
  this.showModal('garage','Garage',`<div class="garage-layout"><div class="car-grid">${cards}</div><section class="car-details"><h3>${esc(def.name)}</h3><p>${esc(def.description)}</p><div class="spec-pairs"><div><small>Power</small><b>${Math.round(def.peakPowerW/1000)} <span>kW</span></b></div><div><small>Mass</small><b>${def.massKg.toLocaleString()} <span>kg</span></b></div><div><small>Energy</small><b>${def.propulsion==='electric'?`${def.batteryCapacityKwh} <span>kWh</span>`:`${def.fuelCapacityL} <span>L</span>`}</b></div><div><small>Drive</small><b>${def.drivetrain.toUpperCase()}</b></div></div><p class="fine-print">Figures follow the published ${esc(def.reference.trim)}; handling is estimated and nitro is fictional.</p><h4>Paint and wheels</h4><label class="paint-label">Body colour <input type="color" data-cosmetic="paint" value="${esc(vehicle.cosmetics.paint)}"/></label><label class="range-field"><span>Metallic paint<output>${vehicle.cosmetics.metallic.toFixed(2)}</output></span><input type="range" min="0" max="1" step="0.05" data-cosmetic="metallic" value="${vehicle.cosmetics.metallic}"/></label><label class="paint-label">Wheel colour <input type="color" data-cosmetic="wheelColor" value="${esc(vehicle.cosmetics.wheelColor)}"/></label><label class="check-field"><input type="checkbox" data-cosmetic="stripe" ${vehicle.cosmetics.stripe?'checked':''}/> Racing stripe</label><h4>Tuning</h4><label class="field"><span>Preset</span><select id="tuning-preset">${Object.keys(TUNING_PRESETS).map(p=>`<option value="${p}">${p[0]!.toUpperCase()+p.slice(1)}</option>`).join('')}<option value="custom" selected>Current setup</option></select></label>${sliders}<label class="field"><span>Tyres</span><select data-tune="tyreCompound">${['road','sport','all-weather'].map(p=>`<option value="${p}" ${tun.tyreCompound===p?'selected':''}>${p[0]!.toUpperCase()+p.slice(1)}</option>`).join('')}</select></label><button class="small-button" data-action="reset-tuning">Reset to stock</button></section></div>`,`<span class="footer-note">${esc(def.name)}</span><button class="primary" data-action="close">Use this car ${iconArrow}</button>`);}
 startOptions(vehicle?:VehicleState){const finish=this.race?raceFinish(this.race.sections):null;this.showModal('start','New drive',`<p class="muted">${finish?`Drive the Trans-Canada to ${esc(finish.name)} (${esc(finish.detail)}).`:this.hopeDrive?'Reach Douglas Street in Hope. The car will brake after the finish.':'Drive the Horseshoe Bay section.'}</p>${this.savedDrive?'<p class="notice">Your saved drive is replaced when you begin. Choose Continue journey in the menu to keep it.</p>':''}<div class="form-grid"><label class="field"><span>Mode</span><select id="start-mode" data-first><option value="campaign">Race · 15 rivals</option><option value="free-drive">Free drive · no rivals or police</option></select></label><label class="field"><span>Season</span><select id="start-season"><option value="summer">Summer</option><option value="spring">Spring</option><option value="autumn">Autumn</option><option value="winter">Winter</option></select></label><label class="field"><span>Scenery</span><select id="start-scenery"><option value="season">As the season</option><option value="christmas">Christmas · snow and lights</option></select></label><label class="field"><span>Weather</span><select id="start-weather"><option value="clear">Clear</option><option value="rain">Rain</option><option value="fog">Fog</option><option value="snow">Snow</option></select></label><label class="field"><span>Police (fictional)</span><select id="start-difficulty"><option value="relaxed">Relaxed</option><option value="balanced" selected>Balanced</option><option value="relentless">Relentless</option></select></label>${this.speedLimitField('start-speed',vehicle)}</div>`,`<button class="secondary" data-action="garage">${vehicle?`<span class="footer-note">${esc(getVehicleDefinition(vehicle.definitionId).name)}</span>`:''}Change car</button><button class="primary" data-action="begin">Begin the drive ${iconArrow}</button>`);}
 /** Free drive has no police, so that choice is off with it. */
 private syncStartMode(){const mode=this.overlay.querySelector<HTMLSelectElement>('#start-mode'),police=this.overlay.querySelector<HTMLSelectElement>('#start-difficulty');if(mode&&police)police.disabled=mode.value==='free-drive';}
 /** Christmas is always winter, and never rains: both choices are held while it is chosen, and given back after. */
 private syncStartScenery(){
  const scenery=this.overlay.querySelector<HTMLSelectElement>('#start-scenery'),season=this.overlay.querySelector<HTMLSelectElement>('#start-season'),weather=this.overlay.querySelector<HTMLSelectElement>('#start-weather');if(!scenery||!season||!weather)return;
  const christmas=scenery.value==='christmas',rain=weather.querySelector<HTMLOptionElement>('option[value="rain"]');
  if(christmas&&!season.disabled){season.dataset.chosen=season.value;season.value='winter';}else if(!christmas&&season.disabled)season.value=season.dataset.chosen??'summer';
  season.disabled=christmas;if(rain)rain.disabled=christmas;if(christmas&&weather.value==='rain')weather.value='snow';
 }
 settings(settings:Settings){const range=(key:keyof Settings,label:string,min:number,max:number,step:number)=>`<label class="range-field"><span>${label}<output>${typeof settings[key]==='number'?sliderText(key,Number(settings[key])):''}</output></span><input data-setting="${key}" type="range" min="${min}" max="${max}" step="${step}" value="${settings[key]}"/></label>`;const check=(key:keyof Settings,label:string)=>`<label class="check-field"><input data-setting="${key}" type="checkbox" ${settings[key]?'checked':''}/><span>${label}</span></label>`;
 this.showModal('settings','Settings',`<div class="settings-grid"><section><h3>Picture</h3><label class="field"><span>Graphics quality</span><select data-setting="quality">${QUALITY_NAMES.map(p=>`<option ${settings.quality===p?'selected':''}>${p}</option>`).join('')}</select></label><label class="field"><span>Graphics engine · changes at the main menu</span><select data-setting="api"><option value="auto" ${settings.api==='auto'?'selected':''}>Automatic</option><option value="webgl2" ${settings.api==='webgl2'?'selected':''}>WebGL 2</option><option value="webgpu" ${settings.api==='webgpu'?'selected':''}>WebGPU</option></select></label>${range('renderScale','Render scale',.5,1.5,.05)}${range('fov','Field of view',45,95,1)}<label class="field"><span>Frame rate limit</span><select data-setting="targetFps">${[30,60,120,144,0].map(p=>`<option value="${p}" ${settings.targetFps===p?'selected':''}>${p?`${p} fps`:'No limit'}</option>`).join('')}</select></label>${check('cameraShake','Camera movement at speed')}${check('reducedMotion','Reduced motion')}${range('textScale','Text size',.85,1.4,.05)}</section><section><h3>Sound</h3>${check('muted','Mute all sound')}${range('master','Master volume',0,1,.05)}${range('engine','Your engine and tyres',0,1,.05)}${range('vehicles','Other cars and aircraft',0,1,.05)}${range('ui','Menu sounds',0,1,.05)}${range('environment','Wind and surroundings',0,1,.05)}${check('musicEnabled','Music')}${range('music','Music volume',0,1,.05)}${range('siren','Sirens',0,1,.05)}${check('reducedAudio','Soften sudden sounds')}${check('audioCaptions','Sound captions')}</section><section><h3>Driving help</h3>${check('abs','Anti-lock brakes')}${check('traction','Traction control')}${check('stability','Stability control')}${check('automatic','Automatic gearbox')}${check('steeringHelp','Steering help at speed')}${check('cornerAssist','Corner help · eases off the gas just enough for each bend')}<h3>Controller</h3><p class="muted">Left stick steers, triggers drive and brake, A is nitro, B is the handbrake, Start pauses.</p>${range('deadzone','Stick dead zone',0,.4,.01)}${check('invertSteering','Invert steering')}<button class="secondary" data-action="controls">Keyboard controls</button></section></div>`,`<button class="secondary" data-action="reset-settings">Restore defaults</button><button class="primary" data-action="close">Done ${iconArrow}</button>`);}
 controls(settings:Settings){const row=(a:Action)=>`<label><span>${ACTION_LABELS[a]}</span><button class="binding" data-action="remap" data-value="${a}" aria-label="${ACTION_LABELS[a]}: ${esc(keyLabel(settings.bindings[a]))}. Change key">${esc(keyLabel(settings.bindings[a]))}</button></label>`;
  this.showModal('controls','Controls',`<p class="muted" id="binding-message">Choose a key, then press the new one. The arrow keys always drive too${this.mapKeyFree?', and <kbd>M</kbd> changes the map zoom':''}.</p><div class="bindings-grid">${BINDING_GROUPS.map(([name,actions])=>`<h3>${name}</h3>${actions.map(row).join('')}`).join('')}</div>`,`<button class="secondary" data-action="reset-controls">Restore defaults</button><button class="primary" data-action="close">Done ${iconArrow}</button>`);}
 /** The key being changed waits for a press; the dialog is drawn again once it has one. */
 awaitKey(action:Action){for(const button of this.overlay.querySelectorAll<HTMLElement>('.binding')){const waiting=button.dataset.value===action;button.classList.toggle('waiting',waiting);if(waiting)button.textContent='Press a key…';}this.toast(`Press a new key for “${ACTION_LABELS[action]}”. Escape cancels.`);}
 credits(manifest:WorldManifest){this.showModal('credits','Credits',`<h3>Original game content</h3><p>TransCanada Race vehicle designs, fictional characters, UI, generated foliage/water textures and synthesized soundtrack are original project work. Vehicle performance references do not imply manufacturer endorsement.</p><h3>Surface scans</h3><p>Clean Asphalt by Dimitrios Savva; Forrest Ground 01 and Gravel Ground 01 by Rob Tuytel. These CC0 material maps are distributed by <a href="https://polyhaven.com" target="_blank" rel="noopener noreferrer">Poly Haven</a> and served with this game.</p><h3>Geographic sources</h3>${[...new Set([...manifest.attribution,...(this.race?ROUTE_CREDITS:[])])].map(s=>`<p>${esc(s)}</p>`).join('')}<p>Lane counts each way on Highway 1 in Burnaby, on the Port Mann Bridge and in Surrey and Langley were checked against OpenStreetMap data, © OpenStreetMap contributors, available under the Open Database License (ODbL).</p>${HOPE_HIGHWAY_1_OSM_ROADSIDE.available&&(this.race||manifest.route.id===HOPE_HIGHWAY_1_OSM_ROADSIDE.routeId)?`<p>${esc(HOPE_HIGHWAY_1_OSM_ROADSIDE.attribution)}</p>`:''}<p>${esc(FAR_TERRAIN_TILES.attribution)}</p><p>Corner map: ${HIGHWAY_1_MAP_ATTRIBUTION.map(esc).join(' ')}</p><h3>Current coverage</h3><p>${esc(manifest.coverage)}</p><ul>${manifest.knownLimitations.map(s=>`<li>${esc(s)}</li>`).join('')}</ul><h3>Open-source technology</h3><p>Babylon.js (Apache-2.0), Rapier (Apache-2.0), TypeScript and Vite. Detailed source, data, dependency and license records are preserved in the repository.</p><a href="https://github.com/Sighton-GH/transcanada-race" target="_blank" rel="noopener noreferrer">View source and development evidence ↗</a>`);}
 replay(start:number,end:number,time:number){this.showModal('replay','Replay',`<label class="range-field replay-timeline"><span>Timeline <output id="replay-time">${duration(time)}</output></span><input id="replay-cursor" type="range" min="${start}" max="${end}" step="0.1" value="${time}"/></label><div class="replay-controls"><label class="field"><span>Camera</span><select id="replay-camera"><option value="replay">Orbit</option><option value="chase">Chase</option><option value="cockpit">Cockpit</option></select></label><div class="replay-actions"><button class="secondary" data-action="replay-play">Play / pause</button><button data-action="replay-export">Export replay</button><label class="file-control">Import replay<input type="file" id="import-replay" accept=".tcrreplay,.json,application/json,application/octet-stream"/></label><button data-action="capture">Save frame</button></div></div>`,`<span class="footer-note">Your drive is paused and stays as it is.</span><button class="secondary" data-action="replay-exit">Return to paused drive ${iconArrow}</button>`);this.overlay.classList.add('replay-overlay');}
 /** Standing-start countdown (src/race/race-start.ts): "Get ready", 3, 2, 1, GO, or nothing. */
 countdown(cue:CountdownCue|null){const banner=this.app.querySelector<HTMLElement>('#race-countdown');if(!banner||banner.dataset.cue===(cue??''))return;banner.dataset.cue=cue??'';banner.hidden=cue===null;banner.textContent=cue==='ready'?'Get ready':cue??'';}
 /** The totalled message over the crash sequence; null hides it. */
 crashBanner(text:string|null){const banner=this.app.querySelector<HTMLElement>('#crash-banner');if(!banner)return;banner.hidden=text===null;if(text!==null&&banner.textContent!==text)banner.textContent=text;}
 /** The message that stays, and the action of its Cancel button if the wait can be given up. */
 private held:{text:string;cancel?:string}|null=null;private toastText='';
 dismissToast(text:string){if(this.held?.text===text)this.held=null;if(this.toastText===text){clearTimeout(this.toastTimer);this.toastOver();}}
 toast(text:string){clearTimeout(this.toastTimer);this.toastElement.hidden=false;this.toastText=this.toastElement.textContent=text;this.toastTimer=window.setTimeout(()=>this.toastOver(),5500);}
 /** A message for as long as something is waited for: it stays until it is dismissed, and any other message only covers it for a while. */
 holdToast(text:string,cancel?:string){this.held={text,cancel};clearTimeout(this.toastTimer);this.toastOver();}
 private toastOver(){const held=this.held;this.toastElement.hidden=!held;this.toastText=held?.text??'';if(!held)return;this.toastElement.textContent=held.text;if(held.cancel)this.toastElement.insertAdjacentHTML('beforeend',`<button data-action="${esc(held.cancel)}">Cancel</button>`);}
 error(message:string){this.app.querySelector('#loading')!.setAttribute('hidden','');this.showModal('error','The road is temporarily unavailable.',`<p>Your saved drive is safe. Check your connection and try again. If it keeps happening, update your browser or choose a lower graphics quality.</p><p class="error-detail"><small>What went wrong</small>${esc(message)}</p>`,`<button class="primary" data-action="retry" data-first>Retry</button>`);}
 hudUpdate(vehicle:VehicleState,campaign:CampaignState,performanceMode:boolean,now:number,reverse=false,nitroDriver:NitroDriverInput={},repairing=false){this.updateMap(vehicle,campaign,now);if(now-this.lastHud<80)return;this.lastHud=now;const set=(id:string,value:string)=>this.text('#'+id,value);const def=getVehicleDefinition(vehicle.definitionId),fraction=def.propulsion==='electric'?vehicle.batteryKwh/def.batteryCapacityKwh:vehicle.fuelL/def.fuelCapacityL,condition=durabilityPercent(vehicle);
 const bar=this.node('#durability-bar');
 if(bar.getAttribute('aria-valuenow')!==String(condition))bar.setAttribute('aria-valuenow',String(condition));
 bar.classList.toggle('critical',condition<=25);
 set('durability-label',vehicle.destroyed?'TOTALLED':repairing?'REPAIRING':'DURABILITY');
 set('hud-speed',String(Math.round(Math.abs(vehicle.speedMps)*3.6)));set('hud-gear',reverse?'R':String(vehicle.gear));set('hud-car',def.name);set('hud-time',duration(campaign.elapsedS));set('hud-distance',`${(campaign.validatedProgressM/1000).toFixed(2)} km`);const clock=localClock(campaign.worldUtcMs,this.route?.sample(campaign.progressM).lon??GameUI.START_LON_DEG);set('hud-clock',`${clock.text} ${clock.label}`);set('hud-weather',campaign.scenery==='christmas'&&campaign.weather.kind==='clear'?'FLURRIES':campaign.weather.kind.toUpperCase());set('energy-label',def.propulsion==='electric'?'CHARGE':'FUEL');set('energy-value',`${Math.round(fraction*100)}%`);set('nitro-value',`${Math.round(vehicle.nitro)}%`);const nitro=nitroGauge(vehicle,{reverse,...nitroDriver});set('nitro-label',nitro.label);const gauge=this.node('#nitro-gauge');for(const name of ['active','grip','cooldown','low','hot','blocked'])gauge.classList.toggle('nitro-'+name,nitro.state===name);this.hud.classList.toggle('boosting',vehicle.nitroActive);set('condition-value',`${condition}%`);set('heat-status',`${inHeatLimp(vehicle)?'LIMP MODE':'ENGINE HOT'} · ${Math.round(vehicle.temperatureC)}°C`);this.toggle('#heat-status',vehicle.temperatureC>=HOT_ENGINE_C||inHeatLimp(vehicle));this.hud.classList.toggle('limp-mode',inHeatLimp(vehicle));const credits=campaign.wallet?.credits??0,cost=repairCost(vehicle);set('money-value',formatMoney(credits));set('repair-text',vehicle.destroyed?'Totalled':repairing?'Stop repair':cost>0?`Repair ${formatMoney(cost)}`:'Repair');const repairButton=this.node('#repair-button');repairButton.classList.toggle('repair-short',cost>0&&credits<1);repairButton.classList.toggle('repair-due',cost>0&&credits>=1);
 for(const [id,value] of [['energy-fill',fraction],['nitro-fill',vehicle.nitro/100],['condition-fill',condition/100],['rpm-fill',vehicle.engineRpm/def.redlineRpm]] as const)this.bar('#'+id,value);
 set('hud-limiter',vehicle.limiterEnabled?`LIMIT ${Math.round(vehicle.limiterTargetMps*3.6)}`:'LIMITER OFF');set('hud-cruise',vehicle.cruiseActive?`CRUISE ${Math.round(vehicle.cruiseTargetMps*3.6)}`:'CRUISE OFF');set('hud-mode',performanceMode?'PERFORMANCE':'ROAD');
  // Only what is on, and only trouble worth looking at: a calm drive shows none of these.
  this.toggle('#hud-limiter',vehicle.limiterEnabled);this.toggle('#hud-cruise',vehicle.cruiseActive);this.toggle('#hud-mode',performanceMode);
  const calm=campaign.pursuit.stage==='calm'&&!campaign.pursuit.wanted?.offences;set('pursuit-status',pursuitStatusLabel(campaign.pursuit));this.toggle('#pursuit-status',!calm);this.node('#pursuit-status').classList.toggle('chased',!['calm','noticed','cooldown'].includes(campaign.pursuit.stage));
  this.toggle('#station-button',!!this.stationHint?.includes(' HERE'));this.node('#drive-keys').classList.toggle('done',campaign.elapsedS>DRIVE_KEYS_S);
  set('service-status',['idle','cancelled','complete'].includes(vehicle.service.phase)?(vehicle.service.cooldownS>0&&vehicle.service.reason?vehicle.service.reason:this.stationHint??'SUPPORT READY'):vehicle.service.mode==='stationary'?(vehicle.service.phase==='transferring'?`${def.propulsion==='electric'?'CHARGING':'FILLING UP'} · ${Math.round(fraction*100)}%`:'STATION · STAY STOPPED'):supportTruckHud(vehicle,fraction)??'TRUCK · ON ITS WAY');this.node('#service-status').classList.toggle('service-active',!['idle','cancelled','complete'].includes(vehicle.service.phase));
 const position=getStandings(campaign).findIndex(r=>r.id==='player')+1;const alone=campaign.mode==='free-drive',place=`${position}/${campaign.rivals.length+1}`;if(this.shown.get('place')!==place){this.shown.set('place',place);this.node('#hud-place').innerHTML=`${position}<span>/${campaign.rivals.length+1}</span>`;}set('hud-place-label',alone?'FREE DRIVE':'POSITION');this.toggle('#hud-place',!alone);const nearFinish=this.hopeApproach || (this.route?.endsAtHope && campaign.progressM>=this.route.length-1000);
 const launched=this.hopeDrive&&campaign.progressM>=1000;
 const region=(eyebrow:string,place:string)=>{this.text('.region .eyebrow',eyebrow);this.text('.region h2',place);};
 if(!this.race)region(nearFinish?'WATER AVENUE':launched?'EASTBOUND':'PACIFIC LAUNCH',nearFinish?'Hope':launched?'Highway 1 · BC':'Horseshoe Bay');
 const remaining=Math.max(0,HOPE_SCORING_CHAINAGE_M-campaign.progressM);
 const update=launched?`Follow Highway 1 east · ${(remaining/1000).toFixed(1)} km to Hope`:campaign.story.objective;
 const approach=campaign.status==='finale'?'Slowing to a stop on Water Avenue.':'Water Avenue · Cross Douglas Street and let the car stop.';
 set('objective-copy',this.hopeApproach?'Cross Douglas Street and stop on Water Avenue.':
  nearFinish&&this.hopeDrive?approach:campaign.director.active?.description??update);
 this.toggle('#story',campaign.story.visible);set('story-speaker',campaign.story.speaker);set('story-text',campaign.story.currentText);
 set('hud-checkpoint',this.hopeDrive&&campaign.nextCheckpointM>HOPE_SCORING_CHAINAGE_M?'FINISH · HOPE 171.275 KM':this.route&&!this.hopeDrive&&!this.route.fullRouteComplete?`${(this.route.length/1000).toFixed(2)} KM MAPPED SECTION`:`NEXT SAVE · ${(campaign.nextCheckpointM/1000).toFixed(0)} KM`);
 if(this.race){const h=raceHud(campaign.progressM,campaign.status==='finale'||campaign.status==='finished',this.race.sections,campaign.nextCheckpointM);region(h.eyebrow,h.place);set('hud-checkpoint',h.checkpoint);if(!campaign.director.active&&!['restart-required','coverage-end'].includes(campaign.status))set('objective-copy',h.objective);}}
 get hasStarted(){return this.started;}
 dispose(){clearTimeout(this.toastTimer);clearTimeout(this.signTimer);this.gamepad.dispose();this.mapObserver?.disconnect();this.abort.abort();}
}
