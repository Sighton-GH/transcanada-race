export type QualityName = 'Minimum' | 'Low' | 'Medium' | 'High' | 'Ultra' | 'Extreme' | 'Auto' | 'Custom';
export type Action = 'throttle' | 'brake' | 'left' | 'right' | 'nitro' | 'performance' | 'cruise' | 'targetUp' | 'targetDown' | 'service' | 'gearUp' | 'gearDown' | 'camera' | 'pause' | 'photo' | 'limiter' | 'reset';
export const DEFAULT_BINDINGS: Record<Action, string> = { throttle:'KeyW', brake:'KeyS', left:'KeyA', right:'KeyD', nitro:'ShiftLeft', performance:'KeyT', cruise:'KeyC', targetUp:'Equal', targetDown:'Minus', service:'KeyF', gearUp:'KeyE', gearDown:'KeyQ', camera:'KeyV', pause:'Escape', photo:'KeyP', limiter:'KeyL', reset:'KeyR' };
export const QUALITY_NAMES: QualityName[] = ['Minimum','Low','Medium','High','Ultra','Extreme','Auto','Custom'];
export interface Settings {
  version: 1; quality: QualityName; api: 'auto'|'webgl2'|'webgpu'; renderScale: number; fov: number; cameraShake: boolean;
  reducedMotion: boolean; textScale: number; targetFps: number; master: number; engine: number; environment: number;
  music: number; siren: number; vehicles: number; ui: number; muted: boolean; reducedAudio: boolean; audioCaptions: boolean; musicEnabled: boolean; deadzone: number; invertSteering: boolean;
  abs: boolean; traction: boolean; stability: boolean; automatic: boolean; steeringHelp: boolean;
  bindings: Record<Action,string>;
}
export function defaultSettings(): Settings {
  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {version:1,quality:'Auto',api:'auto',renderScale:1,fov:65,cameraShake:!reduced,reducedMotion:reduced,textScale:1,targetFps:60,master:0.65,engine:0.65,environment:0.5,music:0.22,siren:0.25,vehicles:0.55,ui:0.35,muted:false,reducedAudio:false,audioCaptions:true,musicEnabled:true,deadzone:0.12,invertSteering:false,abs:true,traction:true,stability:true,automatic:true,steeringHelp:true,bindings:{...DEFAULT_BINDINGS}};
}
export function validateSettings(input: unknown): Settings {
  const out=defaultSettings();
  if (!input || typeof input!=='object') return out;
  const v=input as Record<string,unknown>;
  if(v.version!==1) return out;
  if(QUALITY_NAMES.includes(v.quality as QualityName)) out.quality=v.quality as QualityName;
  if(['auto','webgl2','webgpu'].includes(v.api as string)) out.api=v.api as Settings['api'];
  const bounds: Record<string,[number,number]>={renderScale:[0.5,1.5],fov:[45,95],textScale:[0.85,1.4],targetFps:[0,144],master:[0,1],engine:[0,1],environment:[0,1],music:[0,1],siren:[0,1],vehicles:[0,1],ui:[0,1],deadzone:[0,0.4]};
  for(const [key,[min,max]] of Object.entries(bounds)) if(typeof v[key]==='number'&&Number.isFinite(v[key])) (out as unknown as Record<string,unknown>)[key]=Math.min(max,Math.max(min,v[key] as number));
  for(const key of ['cameraShake','reducedMotion','muted','reducedAudio','audioCaptions','musicEnabled','invertSteering','abs','traction','stability','automatic','steeringHelp'] as const) if(typeof v[key]==='boolean') out[key]=v[key];
  if(v.bindings && typeof v.bindings==='object'){
    const bindings=v.bindings as Record<string,unknown>;
    // Saves from before an action existed keep their bindings and gain its default key when free.
    const merged={...bindings} as Record<string,unknown>;
    for(const key of Object.keys(DEFAULT_BINDINGS) as Action[]) if(merged[key]===undefined&&!Object.values(bindings).includes(DEFAULT_BINDINGS[key])) merged[key]=DEFAULT_BINDINGS[key];
    // R may already control another action in a version 1 save.
    if(merged.reset===undefined){
      const used=new Set(Object.values(merged));
      merged.reset=Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ',letter=>'Key'+letter).find(code=>!used.has(code));
    }
    const entries=Object.keys(DEFAULT_BINDINGS).map(key=>merged[key]);
    if(entries.every(k=>typeof k==='string'&&/^(Key[A-Z]|Digit\d|Arrow(Up|Down|Left|Right)|Shift(Left|Right)|Space|Escape|Equal|Minus|Bracket(Left|Right))$/.test(k)) && new Set(entries).size===entries.length) out.bindings=Object.fromEntries(Object.keys(DEFAULT_BINDINGS).map(key=>[key,merged[key]])) as Record<Action,string>;
  }
  return out;
}
const SETTINGS_KEY='transcanada-race:settings:v1';
export function loadSettings():Settings {try{return validateSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY)||'null'));}catch{return defaultSettings();}}
export function saveSettings(settings:Settings):boolean {try{localStorage.setItem(SETTINGS_KEY,JSON.stringify(validateSettings(settings)));return true;}catch{return false;}}
export function keyLabel(code:string):string {return code.replace('Key','').replace('Digit','').replace('Arrow','').replace('ShiftLeft','Shift').replace('Equal','+').replace('Minus','−').replace('Escape','Esc');}
