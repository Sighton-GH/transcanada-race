import {RENDER_DISTANCE_M} from '../render/quality';
import {RESOLUTION_LINES} from '../render/resolution';
export type QualityName = 'Minimum' | 'Low' | 'Medium' | 'High' | 'Ultra' | 'Extreme' | 'Auto' | 'Custom';
export type Action = 'throttle' | 'brake' | 'left' | 'right' | 'nitro' | 'performance' | 'cruise' | 'targetUp' | 'targetDown' | 'service' | 'gearUp' | 'gearDown' | 'camera' | 'pause' | 'photo' | 'limiter' | 'reset' | 'handbrake' | 'repair' | 'brakeOnly' | 'autopilot';
export const DEFAULT_BINDINGS: Record<Action, string> = { throttle:'KeyW', brake:'KeyS', left:'KeyA', right:'KeyD', nitro:'ShiftLeft', performance:'KeyT', cruise:'KeyC', targetUp:'Equal', targetDown:'Minus', service:'KeyF', gearUp:'KeyE', gearDown:'KeyQ', camera:'KeyV', pause:'Escape', photo:'KeyP', limiter:'KeyL', reset:'KeyR', handbrake:'Space', repair:'KeyG', brakeOnly:'KeyB', autopilot:'KeyO' };
/** Keys an action can be bound to. */
const BINDABLE=/^(Key[A-Z]|Digit\d|Arrow(Up|Down|Left|Right)|Shift(Left|Right)|Space|Escape|Equal|Minus|Bracket(Left|Right))$/;
/** Given to an action whose own key is taken: letters away from the driving hand first, then every other one, digits and brackets. There are more than actions. */
const SPARE_KEYS=[...new Set(['KeyH','KeyB','KeyG','KeyX','KeyZ','KeyN','KeyM','KeyJ','KeyK','KeyU','KeyI','KeyO','KeyY',...[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(letter=>`Key${letter}`),...[...'1234567890'].map(digit=>`Digit${digit}`),'BracketLeft','BracketRight'])];
export const QUALITY_NAMES: QualityName[] = ['Minimum','Low','Medium','High','Ultra','Extreme','Auto','Custom'];
/** Speeds the autopilot can be held to, in km/h: the slowest one, the fastest any car reaches, and one step of the keys. */
export const AUTOPILOT_KMH={min:30,max:530,step:10} as const;
/** A speed for the autopilot within those; anything that is no speed, or 0, is as fast as it can (0). */
export function autopilotSpeed(kmh:number):number{return Number.isFinite(kmh)&&kmh>0?Math.min(AUTOPILOT_KMH.max,Math.max(AUTOPILOT_KMH.min,Math.round(kmh))):0;}
/** One step up or down. Down from "as fast as it can" starts at the speed it drives now; up past `topKmh` is "as fast as it can" again. */
export function stepAutopilotSpeed(set:number,up:boolean,nowKmh:number,topKmh:number):number{
  const {step}=AUTOPILOT_KMH;
  if(!set)return up?0:autopilotSpeed(Math.max(1,Math.ceil(Math.min(nowKmh,topKmh)/step-1)*step));
  const next=up?(Math.floor(set/step)+1)*step:(Math.ceil(set/step)-1)*step;
  return next>=topKmh?0:autopilotSpeed(Math.max(1,next));
}
export type TouchSteering = 'pad'|'buttons';
export interface Settings {
  version: 1; quality: QualityName; api: 'auto'|'webgl2'|'webgpu'; renderScale: number;
  /** How far the land and road are drawn, in metres; 0 is automatic (quality.ts). Picture only. */
  renderDistanceM: number;
  /** Lines the 3D picture is drawn with on the whole screen (resolution.ts); 0 leaves its size to the graphics quality. */
  resolutionLines: number;
  fov: number; cameraShake: boolean;
  /** Slow motion while the car is wrecked for good. */ wreckSlowMotion: boolean;
  reducedMotion: boolean; textScale: number; targetFps: number; master: number; engine: number; environment: number;
  music: number; siren: number; vehicles: number; ui: number; muted: boolean; reducedAudio: boolean; audioCaptions: boolean; musicEnabled: boolean; deadzone: number; invertSteering: boolean;
  abs: boolean; traction: boolean; stability: boolean; automatic: boolean; steeringHelp: boolean;
  /** The one-time notices a first drive gives (src/app/first-drive-hint.ts, checkpoint-notice.ts, drive-hints.ts): each can be dropped alone. */
  hintFirstDrive: boolean; hintCheckpoint: boolean; hintEnergy: boolean; hintDamage: boolean;
  /** Flat-out corner assist (src/ai/corner-assist.ts): with the gas held, the car eases off just enough for the bend ahead. */
  cornerAssist: boolean;
  /** The speed the autopilot holds where the road allows it, in km/h; 0 is as fast as it can. */
  autopilotKmh: number;
  /** On-screen steering (touch-controls.ts): a pad the thumb slides on, or left and right buttons. */
  touchSteering: TouchSteering; touchSensitivity: number;
  bindings: Record<Action,string>;
}
export function defaultSettings(): Settings {
  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {version:1,quality:'Auto',api:'auto',renderScale:1,renderDistanceM:0,resolutionLines:0,fov:65,cameraShake:!reduced,wreckSlowMotion:true,reducedMotion:reduced,textScale:1,targetFps:60,master:0.65,engine:0.65,environment:0.5,music:0.22,siren:0.25,vehicles:0.55,ui:0.35,muted:false,reducedAudio:false,audioCaptions:true,musicEnabled:true,deadzone:0.12,invertSteering:false,abs:true,traction:true,stability:true,automatic:true,steeringHelp:true,hintFirstDrive:true,hintCheckpoint:true,hintEnergy:true,hintDamage:true,cornerAssist:true,autopilotKmh:0,touchSteering:'pad',touchSensitivity:1,bindings:{...DEFAULT_BINDINGS}};
}
export function validateSettings(input: unknown): Settings {
  const out=defaultSettings();
  if (!input || typeof input!=='object') return out;
  const v=input as Record<string,unknown>;
  if(v.version!==1) return out;
  if(QUALITY_NAMES.includes(v.quality as QualityName)) out.quality=v.quality as QualityName;
  if(['auto','webgl2','webgpu'].includes(v.api as string)) out.api=v.api as Settings['api'];
  if(['pad','buttons'].includes(v.touchSteering as string)) out.touchSteering=v.touchSteering as TouchSteering;
  const bounds: Record<string,[number,number]>={renderScale:[0.5,1.5],fov:[45,95],textScale:[0.85,1.4],targetFps:[0,144],master:[0,1],engine:[0,1],environment:[0,1],music:[0,1],siren:[0,1],vehicles:[0,1],ui:[0,1],deadzone:[0,0.4],touchSensitivity:[0.5,2]};
  for(const [key,[min,max]] of Object.entries(bounds)) if(typeof v[key]==='number'&&Number.isFinite(v[key])) (out as unknown as Record<string,unknown>)[key]=Math.min(max,Math.max(min,v[key] as number));
  for(const key of ['cameraShake','wreckSlowMotion','reducedMotion','muted','reducedAudio','audioCaptions','musicEnabled','invertSteering','abs','traction','stability','automatic','steeringHelp','cornerAssist','hintFirstDrive','hintCheckpoint','hintEnergy','hintDamage'] as const) if(typeof v[key]==='boolean') out[key]=v[key];
  // 0 is automatic; anything set by hand stays within what can be drawn.
  if(typeof v.renderDistanceM==='number'&&v.renderDistanceM>0&&Number.isFinite(v.renderDistanceM))out.renderDistanceM=Math.min(RENDER_DISTANCE_M.max,Math.max(RENDER_DISTANCE_M.min,Math.round(v.renderDistanceM)));
  if(typeof v.resolutionLines==='number'&&v.resolutionLines>0&&Number.isFinite(v.resolutionLines))out.resolutionLines=Math.min(RESOLUTION_LINES.max,Math.max(RESOLUTION_LINES.min,Math.round(v.resolutionLines)));
  if(typeof v.autopilotKmh==='number')out.autopilotKmh=autopilotSpeed(v.autopilotKmh);
  if(v.bindings && typeof v.bindings==='object'){
    const saved=v.bindings as Record<string,unknown>,actions=Object.keys(DEFAULT_BINDINGS) as Action[],used=new Set<string>(),merged:Partial<Record<Action,string>>={};
    const give=(action:Action,code:unknown)=>{if(typeof code!=='string'||!BINDABLE.test(code)||used.has(code)||arrowAlternateConflict(action,code))return;merged[action]=code;used.add(code);};
    // Keep every usable choice. Older versions allowed an arrow to trigger a second, conflicting action;
    // repair those entries just like the controls dialog rejects them so arrows always drive alone.
    for(const action of actions)give(action,saved[action]);
    // An action from after the save (or with a bad entry) gets its default key when free, and otherwise the first free spare key.
    for(const action of actions)if(!merged[action])give(action,DEFAULT_BINDINGS[action]);
    for(const action of actions)if(!merged[action])give(action,SPARE_KEYS.find(code=>!used.has(code)));
    if(actions.every(action=>merged[action]))out.bindings=merged as Record<Action,string>;
  }
  return out;
}
/** Arrow keys always drive (input.ts), whatever the bindings say. */
export const ARROW_ALTERNATES:Readonly<Record<string,Action>>={ArrowUp:'throttle',ArrowDown:'brake',ArrowLeft:'left',ArrowRight:'right'};
/** The driving action an arrow key already performs, when binding it to a different action would fire both. */
export function arrowAlternateConflict(action:Action,code:string):Action|null {
  const built=ARROW_ALTERNATES[code];
  return built&&built!==action?built:null;
}
const SETTINGS_KEY='transcanada-race:settings:v1';
/** The saved settings exactly as they were written, so a repair can be told from what the player chose (movedBindings). */
export function loadStoredSettings():unknown {try{return JSON.parse(localStorage.getItem(SETTINGS_KEY)||'null');}catch{return defaultSettings();}}
export function loadSettings():Settings {return validateSettings(loadStoredSettings());}
/** The player's own bindings that a repair moved because an arrow key always drives (validateSettings). */
export function movedBindings(stored:unknown,settings:Settings):{action:Action;was:string;now:string}[] {
  const saved=(stored as {bindings?:Record<string,unknown>}|null)?.bindings;
  if(!saved||typeof saved!=='object')return [];
  const moved:{action:Action;was:string;now:string}[]=[];
  for(const action of Object.keys(DEFAULT_BINDINGS) as Action[]){
    const was=saved[action];
    if(typeof was!=='string'||!BINDABLE.test(was)||!arrowAlternateConflict(action,was))continue;
    const now=settings.bindings[action];
    if(now!==was)moved.push({action,was,now});
  }
  return moved;
}
export function saveSettings(settings:Settings):boolean {try{localStorage.setItem(SETTINGS_KEY,JSON.stringify(validateSettings(settings)));return true;}catch{return false;}}
const KEY_NAMES:Record<string,string>={ShiftLeft:'Shift',ShiftRight:'Right Shift',Space:'Space',Escape:'Esc',Equal:'+',Minus:'−',BracketLeft:'[',BracketRight:']',ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→'};
let layoutLabels:ReadonlyMap<string,string>|null=null;
/**
 * Bindings are stored as physical key codes (WASD stays in the same place on
 * AZERTY or Dvorak). Where the browser exposes the keyboard layout, labels show
 * the character printed on the player's own key instead of the US one.
 */
export async function loadKeyboardLayout():Promise<boolean>{
  try{
    const keyboard=(navigator as Navigator&{keyboard?:{getLayoutMap?:()=>Promise<ReadonlyMap<string,string>>}}).keyboard;
    if(!keyboard?.getLayoutMap)return false;
    layoutLabels=await keyboard.getLayoutMap();
    return true;
  }catch{return false;}
}
export function keyLabel(code:string):string {
  const named=KEY_NAMES[code];if(named)return named;
  const printed=/^(Key[A-Z]|Digit\d)$/.test(code)?layoutLabels?.get(code):undefined;
  if(printed&&printed.trim())return printed.toUpperCase();
  return code.replace('Key','').replace('Digit','');
}
