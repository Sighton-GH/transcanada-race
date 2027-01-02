/**
 * Why a drive stopped by itself, in words for the player and as details to copy. It is always on, so it only keeps what costs
 * next to nothing: a few numbers a frame, and a line for the rare long one. Nothing is stored or sent.
 *
 * A cause is named only where the evidence shows one; otherwise the text says that it is not known.
 */
import {events} from '../diagnostics/events';
export type StopKind='freeze'|'road-timeout'|'road-unavailable'|'graphics-lost'|'error';
export interface StopReport {kind:StopKind;/** For the player. */text:string;/** For whoever looks into it; plain text, a line for each fact. */details:string}
/** Work of the game on the main thread that took long. */
export interface LongWork {atMs:number;endMs:number;what:string;shaders:number}
export interface Freeze {
 fromMs:number;toMs:number;source:string;
 /** How long the page itself did nothing at all in that time: no timer, no frame. */
 blockedMs:number;
 /** How much further the wall clock went than the page's own. */
 sleptMs:number;
 hidden:boolean;work:readonly LongWork[];
 /** Longest task the browser reports, the game's or not; null where the browser reports none. */
 longTaskMs:number|null;
 shaders:number;
}
/** Work and frames shorter than this are not worth a line. */
export const LONG_WORK_MS=100;
/** A gap between two signs of life longer than this counts as the page doing nothing. */
const GAP_MS=250;
const KEEP=24;
const keep=<T>(list:T[],item:T)=>{list.push(item);if(list.length>KEEP)list.shift();};
const overlap=(from:number,to:number,a:number,b:number)=>Math.max(0,Math.min(to,b)-Math.max(from,a));
const seconds=(ms:number)=>`${(ms/1000).toFixed(ms<10_000?1:0)} s`;
const spoken=(ms:number)=>`${(ms/1000).toFixed(ms<10_000?1:0)} seconds`;
type Memory={usedJSHeapSize:number;jsHeapSizeLimit:number};
const memory=()=>(performance as unknown as {memory?:Memory}).memory;

/** Signs of life, long work and what the player did, for the last stretch of a drive. */
export class StopLog {
 private readonly work:LongWork[]=[];private readonly gaps:{fromMs:number;toMs:number;sleptMs:number}[]=[];private readonly tasks:{atMs:number;ms:number}[]=[];private readonly happened:{atMs:number;text:string}[]=[];
 private aliveMs:number|null=null;private wallMs=0;private hiddenAt:number|null=null;private hiddenFrom=0;private hiddenTo=-1;private shadersThen=0;private observer:PerformanceObserver|null=null;
 /** `shaders`: how many the renderer has built so far. */
 constructor(private readonly shaders:()=>number,signal?:AbortSignal){
  if(typeof document!=='undefined'){
   const seen=()=>{const now=performance.now();if(document.hidden)this.hiddenAt??=now;else if(this.hiddenAt!==null){this.hiddenFrom=this.hiddenAt;this.hiddenTo=now;this.hiddenAt=null;}};
   for(const type of ['visibilitychange','freeze','resume'])document.addEventListener(type,seen,signal?{signal}:undefined);
  }
  if(typeof PerformanceObserver!=='undefined'&&PerformanceObserver.supportedEntryTypes?.includes('longtask'))try{
   this.observer=new PerformanceObserver(list=>this.took(list.getEntries()));this.observer.observe({entryTypes:['longtask']});signal?.addEventListener('abort',()=>this.observer?.disconnect(),{once:true});
  }catch{this.observer=null;}
 }
 private took(entries:readonly PerformanceEntry[]){for(const e of entries)if(e.duration>=LONG_WORK_MS)keep(this.tasks,{atMs:e.startTime,ms:e.duration});}
 /** The drive starts or goes on: what was before is no part of a later freeze. */
 start(nowMs:number):void{this.aliveMs=nowMs;this.wallMs=Date.now()-nowMs;this.shadersThen=this.shaders();}
 /** The page is running; from the drive's timer and from every frame. */
 alive(nowMs:number):void{
  const was=this.aliveMs;this.aliveMs=nowMs;const wall=Date.now()-nowMs;
  if(was!==null&&nowMs-was>GAP_MS)keep(this.gaps,{fromMs:was,toMs:nowMs,sleptMs:Math.max(0,wall-this.wallMs)});
  this.wallMs=wall;
 }
 /** A piece of the game's own work has ended. */
 did(what:string,fromMs:number,toMs:number):void{
  const built=this.shaders();
  if(toMs-fromMs>=LONG_WORK_MS)keep(this.work,{atMs:fromMs,endMs:toMs,what,shaders:built-this.shadersThen});
  this.shadersThen=built;
 }
 /** Something the player did or the game changed, for the lines just before a stop. */
 note(text:string,nowMs=performance.now()):void{keep(this.happened,{atMs:nowMs,text});events.record?.('note',text);}
 freeze(fromMs:number,toMs:number,source:string):Freeze{
  if(this.observer)this.took(this.observer.takeRecords());
  const within=this.gaps.filter(gap=>overlap(fromMs,toMs,gap.fromMs,gap.toMs)>0),tasks=this.tasks.filter(task=>overlap(fromMs,toMs,task.atMs,task.atMs+task.ms)>0),work=this.work.filter(item=>overlap(fromMs,toMs,item.atMs,item.endMs)>0),built=this.shaders()-this.shadersThen;
  return {fromMs,toMs,source,work,blockedMs:within.reduce((sum,gap)=>sum+overlap(fromMs,toMs,gap.fromMs,gap.toMs),0),sleptMs:within.reduce((sum,gap)=>sum+gap.sleptMs,0),
   hidden:this.hiddenAt!==null&&this.hiddenAt<toMs||overlap(fromMs,toMs,this.hiddenFrom,this.hiddenTo)>0,longTaskMs:this.observer?Math.max(0,...tasks.map(task=>overlap(fromMs,toMs,task.atMs,task.atMs+task.ms))):null,
   shaders:work.reduce((sum,item)=>sum+item.shaders,built)};
 }
 /** The last things that happened and the last long pieces of work, as seen from `nowMs`. */
 lines(nowMs:number):string[]{
  const ago=(ms:number)=>`${seconds(Math.max(0,nowMs-ms))} before`,recent=this.happened.filter(item=>nowMs-item.atMs<60_000).slice(-6);
  return [`Just before: ${recent.length?recent.map(item=>`${item.text} (${ago(item.atMs)})`).join('; ')+'.':'nothing in the last minute.'}`,
   `Last long work: ${this.work.length?this.work.slice(-6).map(item=>`${item.what} ${Math.round(item.endMs-item.atMs)} ms${item.shaders>0?` with ${item.shaders} shaders built`:''} (${ago(item.endMs)})`).join('; ')+'.':'none.'}`,
   ...(this.tasks.length?[`Long tasks the browser saw: ${this.tasks.slice(-6).map(task=>`${Math.round(task.ms)} ms (${ago(task.atMs+task.ms)})`).join('; ')}.`]:[]),
   ...(memory()?[`Page memory: ${Math.round(memory()!.usedJSHeapSize/1e6)} MB of at most ${Math.round(memory()!.jsHeapSizeLimit/1e6)} MB.`]:[])];
 }
}

/** What held the drive up, as far as the evidence goes; `known` false where it does not say. */
export function freezeCause(freeze:Freeze):{text:string;known:boolean;graphics:boolean}{
 const ms=freeze.toMs-freeze.fromMs,said=(text:string,graphics=false)=>({text,known:true,graphics});
 if(ms<0)return said('The computer’s clock jumped back.');
 if(freeze.sleptMs>1000)return said('The computer was asleep, or its clock was changed.');
 if(freeze.hidden)return said('The browser had put this tab to rest in the background.');
 const inFreeze=(item:LongWork)=>overlap(freeze.fromMs,freeze.toMs,item.atMs,item.endMs);
 const longest=freeze.work.reduce<LongWork|null>((most,item)=>!most||inFreeze(item)>inFreeze(most)?item:most,null),took=longest?inFreeze(longest):0;
 if(longest&&took>=ms/2){
  const partly=took<longest.endMs-longest.atMs;
  if(longest.shaders>0&&!partly)return said(`The game was busy ${longest.what} for ${spoken(took)}. It built ${longest.shaders} new graphics programs (shaders) in that time, which is the likely cause.`,true);
  return said(`The game was busy ${longest.what} for ${spoken(took)}${partly?' of the freeze':''}.`,longest.what===WORK.draw);
 }
 // The timer went on all the while, so the game could work: it was the picture that did not come.
 if(freeze.blockedMs<ms/4)return said('The game itself kept running, but the browser asked for no new picture. The graphics card, its driver or the browser did not answer in time.',true);
 if((freeze.longTaskMs??0)>=ms/2)return said(`One task in the page took ${spoken(freeze.longTaskMs!)}, outside the parts of the game that are timed. Which one is not known.`);
 return {text:'The cause is not known. The whole page stood still, and none of the game’s own timed work explains it.',known:false,graphics:false};
}
/** The parts of the game that are timed, as they read in a sentence. */
export const WORK={step:'working out the drive',update:'placing the cars and the scenery',sound:'working out the sound',draw:'drawing the picture',hud:'updating the dials and the map'} as const;

const SAFE='Your car and the race clock stopped with it, so nothing is lost.';
export function freezeText(freeze:Freeze):string{
 const cause=freezeCause(freeze);
 return `The game froze for ${spoken(Math.abs(freeze.toMs-freeze.fromMs))}. ${cause.text} ${SAFE} Choose Continue driving to go on.${cause.graphics?' If it keeps happening, a lower graphics level in Settings helps.':cause.known?'':' If it keeps happening, copy the details below.'}`;
}
/** Facts as `name: value` lines, those without a value left out. */
export function factLines(facts:Readonly<Record<string,string|number|null|undefined|false>>):string[]{return Object.entries(facts).flatMap(([name,value])=>value===null||value===undefined||value===false||value===''?[]:[`${name}: ${value}`]);}
/** The built file this page runs, which names the version exactly; the name of the source file in development. */
export function buildName(url=import.meta.url):string{return url.split(/[?#]/)[0]!.split('/').at(-1)||'unknown';}
export function errorLines(error:unknown):string[]{
 if(error===undefined||error===null)return [];
 return error instanceof Error?[`Error: ${error.name}: ${error.message}`,...(error.stack?[`Stack: ${error.stack.split('\n').slice(0,12).map(line=>line.trim()).join(' | ')}`]:[]),...(error.cause!==undefined?errorLines(error.cause).map(line=>'Caused by '+line):[])]:[`Error: ${String(error)}`];
}
/** All the lines of a report, the ones every stop has first. */
export function stopReport(kind:StopKind,text:string,...lines:readonly (readonly string[])[]):StopReport{
 return {kind,text,details:['TransCanada Race, why the drive stopped',`What the game said: ${text}`,`Stopped at: ${new Date().toISOString()}`,`Build: ${buildName()}`,...(typeof navigator==='undefined'?[]:[`Browser: ${navigator.userAgent}`]),...lines.flat()].join('\n')};
}
