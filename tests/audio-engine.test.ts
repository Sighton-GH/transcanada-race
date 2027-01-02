import {describe,expect,it,vi} from 'vitest';
import {GameAudio} from '../src/audio/engine';
import type {AudioFrame} from '../src/audio/engine';
import {defaultSettings} from '../src/app/settings';
import type {SpatialAudioScene,SpatialAudioSource} from '../src/audio/spatial';
/** Web Audio scheduling/graph unit double, not rendered sound or listening evidence. */
class Param {
 value=0;events:Array<{kind:string;value:number;time:number;smoothing?:number}>=[];
 cancelScheduledValues(time:number){this.events.push({kind:'cancel',value:this.value,time});return this;}
 setValueAtTime(value:number,time:number){this.value=value;this.events.push({kind:'set',value,time});return this;}
 linearRampToValueAtTime(value:number,time:number){this.value=value;this.events.push({kind:'ramp',value,time});return this;}
 setTargetAtTime(value:number,time:number,smoothing:number){this.value=value;this.events.push({kind:'target',value,time,smoothing});return this;}
}
class NodeDouble {
 gain=new Param();frequency=new Param();detune=new Param();delayTime=new Param();Q=new Param();pan=new Param();playbackRate=new Param();threshold=new Param();knee=new Param();ratio=new Param();attack=new Param();release=new Param();
 type='';buffer:unknown;loop=false;connections:unknown[]=[];started=0;stopped=0;disconnected=0;
 constructor(readonly kind:string){}
 connect(target:unknown){this.connections.push(target);return target;}
 disconnect(){this.disconnected++;this.connections=[];}
 start(){this.started++;}
 setPeriodicWave(wave:unknown){this.type='custom';this.wave=wave;}
 wave:unknown;
 stop(){this.stopped++;}
}
class ContextDouble {
 currentTime=0;sampleRate=1000;state:AudioContextState='suspended';nodes:NodeDouble[]=[];destination=new NodeDouble('destination');track={stop:vi.fn()};
 resume=vi.fn(async()=>{this.state='running';});suspend=vi.fn(async()=>{this.state='suspended';});close=vi.fn(async()=>{this.state='closed';});
 private create(kind:string){const node=new NodeDouble(kind);this.nodes.push(node);return node;}
 createGain(){return this.create('gain');}createDelay(){return this.create('delay');}createPeriodicWave(real:Float32Array,imag:Float32Array){return{real,imag};}createOscillator(){return this.create('oscillator');}createBufferSource(){return this.create('buffer');}createBiquadFilter(){return this.create('filter');}createStereoPanner(){return this.create('pan');}createDynamicsCompressor(){return this.create('compressor');}
 createBuffer(_channels:number,length:number){return{getChannelData:()=>new Float32Array(length)};}
 createMediaStreamDestination(){return Object.assign(this.create('capture'),{stream:{getTracks:()=>[this.track]}});}
 asContext(){return this as unknown as AudioContext;}
}
const frame:AudioFrame={speedMps:30,rpm:3500,redline:8000,throttle:.5,slip:.2,nitro:false,electric:false,cylinders:8,turbo:.5,gear:3,rain:.2,pursuit:.7,cockpit:false,tunnel:false};
const actor=(id:string):SpatialAudioSource=>({id,kind:'vehicle',position:{x:15,y:0,z:15},velocity:{x:0,y:0,z:-20},rpm:2800,load:.5,cylinders:8,electric:false,turbo:0,tyreSlip:.1,gear:3,siren:false,rotorSpeedRadS:0,occluded:false});
const scene=(timeS:number,sources:SpatialAudioSource[]):SpatialAudioScene=>({timeS,listener:{position:{x:0,y:0,z:0},velocity:{x:0,y:0,z:0},heading:0,cockpit:false},sources});
describe('bounded procedural audio scheduling and lifecycle (mock graph)',()=>{
 it('cannot autoplay from updates and creates one bounded graph only after explicit unlock',async()=>{
  const c=new ContextDouble(),factory=vi.fn(()=>c.asContext()),audio=new GameAudio(defaultSettings(),factory);
  audio.update(frame,scene(0,[actor('nearby')]));audio.playUI();expect(factory).not.toHaveBeenCalled();expect(audio.captureStream()).toBeNull();
  await audio.unlock();const count=audio.nodeCount;expect(count).toBe(c.nodes.length);expect(count).toBeGreaterThan(100);expect(count).toBeLessThan(240);
  for(let i=0;i<300;i++){c.currentTime=i*.1;audio.update(frame,scene(i*.1,Array.from({length:20},(_,n)=>actor(`actor-${Math.floor(i/3)}-${n}`))));expect(audio.diagnostics().spatialIds.length).toBeLessThanOrEqual(8);}
  expect(audio.nodeCount).toBe(count);expect(c.nodes.length).toBe(count);await audio.unlock();expect(factory).toHaveBeenCalledOnce();
  await audio.dispose();expect(c.nodes.every(node=>node.disconnected===1)).toBe(true);expect(c.nodes.filter(node=>node.started>0).every(node=>node.stopped===1)).toBe(true);expect(audio.nodeCount).toBe(0);
 });
 it('mutes the final bus, independently applies all category values and keeps disabled music at zero',async()=>{
  const c=new ContextDouble(),settings={...defaultSettings(),master:.72,engine:.12,vehicles:.23,environment:.34,siren:.45,music:.56,ui:.67,musicEnabled:false},audio=new GameAudio(settings,()=>c.asContext());await audio.unlock();
  const master=c.nodes.find(node=>node.kind==='gain'&&node.connections.some(target=>target instanceof NodeDouble&&target.kind==='compressor'))!;
  const category=c.nodes.filter(node=>node.kind==='gain'&&node.connections.includes(master));
  expect(category.map(node=>node.gain.value)).toEqual([.12,.23,.34,.45,0,.67]);expect(master.gain.value).toBe(.72);
  audio.updateSettings({...settings,muted:true});expect(master.gain.value).toBe(0);expect(master.gain.events.at(-1)?.kind).toBe('ramp');
  audio.updateSettings({...settings,musicEnabled:true});expect(category[4]!.gain.value).toBe(.56);expect(master.gain.value).toBe(.72);await audio.dispose();
 });
 it('holds already-unlocked output during replay buffering without resuming or overriding user mute',async()=>{
  const c=new ContextDouble(),settings={...defaultSettings(),master:.72},audio=new GameAudio(settings,()=>c.asContext());
  const hold=(on:boolean)=>audio.setPlaybackHold(on);
  await audio.unlock();audio.update(frame,scene(0,[actor('active')]));
  const master=c.nodes.find(node=>node.kind==='gain'&&node.connections.some(target=>target instanceof NodeDouble&&target.kind==='compressor'))!;
  hold(true);expect(master.gain.value).toBe(0);expect(c.suspend).not.toHaveBeenCalled();
  audio.updateSettings({...settings,master:.51});expect(master.gain.value).toBe(0);
  hold(false);expect(master.gain.value).toBe(.51);expect(c.resume).toHaveBeenCalledOnce();
  hold(true);audio.updateSettings({...settings,muted:true});hold(false);expect(master.gain.value).toBe(0);
  hold(true);await audio.pause();await audio.unlock();expect(master.gain.value).toBe(0);
  audio.updateSettings(settings);expect(master.gain.value).toBe(.72);await audio.dispose();
 });
 it('creates no ghost siren or rotor merely because pursuit heat is high and releases missing sources',async()=>{
  const c=new ContextDouble(),audio=new GameAudio(defaultSettings(),()=>c.asContext());await audio.unlock();audio.update({...frame,pursuit:1},scene(0,[]));expect(audio.diagnostics().spatialIds).toEqual([]);
  audio.update(frame,scene(.1,[{...actor('actual-police'),siren:true}]));expect(audio.diagnostics().spatialIds).toEqual(['actual-police']);
  c.currentTime=.11;audio.update(frame,scene(.11,[]));expect(audio.diagnostics().spatialIds).toEqual(['actual-police']);c.currentTime=.17;audio.update(frame,scene(.17,[]));expect(audio.diagnostics().spatialIds).toEqual([]);await audio.dispose();
 });
 it('suspends exactly, prevents a delayed unlock from defeating pause, and cleans recording tracks once',async()=>{
  const c=new ContextDouble(),audio=new GameAudio(defaultSettings(),()=>c.asContext());let resume:()=>void=()=>undefined;
  c.resume.mockImplementationOnce(()=>new Promise<void>(resolve=>{resume=()=>{c.state='running';resolve();};}));
  const pending=audio.unlock();await audio.pause();resume();await pending;
  expect(c.state).toBe('suspended');expect(audio.diagnostics().running).toBe(false);audio.update(frame,scene(1,[actor('late')]));expect(audio.diagnostics().spatialIds).toEqual([]);
  await audio.unlock();audio.update(frame,scene(2,[actor('active')]));audio.playUI('service');const stream=audio.captureStream();expect(stream).not.toBeNull();expect(audio.captureStream()).toBe(stream);
  await audio.pause();expect(c.state).toBe('suspended');expect(audio.diagnostics().spatialIds).toEqual([]);
  const gainNodes=c.nodes.filter(node=>node.kind==='gain'&&!node.connections.some(target=>target instanceof NodeDouble&&target.connections.some(next=>next instanceof NodeDouble&&next.kind==='compressor')));
  expect(gainNodes.some(node=>node.gain.value===0)).toBe(true);await audio.dispose();await audio.dispose();expect(c.close).toHaveBeenCalledOnce();expect(c.track.stop).toHaveBeenCalledOnce();await expect(audio.unlock()).rejects.toThrow(/disposed/);
 });
 it('restores the latest running intent if an earlier hardware suspend settles after a newer unlock',async()=>{
  const c=new ContextDouble(),audio=new GameAudio(defaultSettings(),()=>c.asContext());await audio.unlock();let settle:()=>void=()=>undefined;
  c.suspend.mockImplementationOnce(()=>new Promise(resolve=>{settle=()=>{c.state='suspended';resolve();};}));
  const pausing=audio.pause();await audio.unlock();expect(c.state).toBe('running');settle();await pausing;
  expect(c.state).toBe('running');expect(audio.diagnostics().running).toBe(true);expect(c.resume).toHaveBeenCalledTimes(3);await audio.dispose();
 });
 it('lets the already pending newer unlock complete instead of issuing a duplicate resume',async()=>{
  const c=new ContextDouble(),audio=new GameAudio(defaultSettings(),()=>c.asContext());await audio.unlock();let suspend:()=>void=()=>undefined,resume:()=>void=()=>undefined;
  c.suspend.mockImplementationOnce(()=>new Promise(resolve=>{suspend=()=>{c.state='suspended';resolve();};}));const pausing=audio.pause();
  c.resume.mockImplementationOnce(()=>new Promise(resolve=>{resume=()=>{c.state='running';resolve();};}));const unlocking=audio.unlock();
  suspend();await pausing;expect(c.resume).toHaveBeenCalledTimes(2);resume();await unlocking;expect(c.state).toBe('running');expect(audio.diagnostics().running).toBe(true);await audio.dispose();
 });
 it('does not let a corrective resume defeat a still-newer pause',async()=>{
  const c=new ContextDouble(),audio=new GameAudio(defaultSettings(),()=>c.asContext());await audio.unlock();let suspend:()=>void=()=>undefined,resume:()=>void=()=>undefined;
  c.suspend.mockImplementationOnce(()=>new Promise(resolve=>{suspend=()=>{c.state='suspended';resolve();};}));const pausing=audio.pause();await audio.unlock();
  c.resume.mockImplementationOnce(()=>new Promise(resolve=>{resume=()=>{c.state='running';resolve();};}));suspend();
  await vi.waitFor(()=>expect(c.resume).toHaveBeenCalledTimes(3));await audio.pause();resume();await pausing;
  expect(c.state).toBe('suspended');expect(audio.diagnostics().running).toBe(false);await audio.dispose();
 });
 it('shares one corrective resume across multiple old suspends and preserves the latest volume',async()=>{
  const c=new ContextDouble(),audio=new GameAudio(defaultSettings(),()=>c.asContext());await audio.unlock();let first:()=>void=()=>undefined,second:()=>void=()=>undefined,resume:()=>void=()=>undefined;
  c.suspend.mockImplementationOnce(()=>new Promise(resolve=>{first=()=>{c.state='suspended';resolve();};})).mockImplementationOnce(()=>new Promise(resolve=>{second=()=>{c.state='suspended';resolve();};}));
  const a=audio.pause(),b=audio.pause();await audio.unlock();audio.updateSettings({...defaultSettings(),master:.42});
  c.resume.mockImplementationOnce(()=>new Promise(resolve=>{resume=()=>{c.state='running';resolve();};}));first();await vi.waitFor(()=>expect(c.resume).toHaveBeenCalledTimes(3));second();await b;expect(c.resume).toHaveBeenCalledTimes(3);
  resume();await a;const master=c.nodes.find(node=>node.kind==='gain'&&node.connections.some(target=>target instanceof NodeDouble&&target.kind==='compressor'))!;
  expect(c.state).toBe('running');expect(master.gain.value).toBe(.42);await audio.dispose();
 });
 it('does not resume an audio graph disposed while an older suspension was pending',async()=>{
  const c=new ContextDouble(),audio=new GameAudio(defaultSettings(),()=>c.asContext());await audio.unlock();let settle:()=>void=()=>undefined;
  c.suspend.mockImplementationOnce(()=>new Promise(resolve=>{settle=()=>resolve();}));const pausing=audio.pause();await audio.unlock();
  await audio.dispose();settle();await pausing;expect(c.resume).toHaveBeenCalledTimes(2);expect(c.close).toHaveBeenCalledOnce();expect(audio.nodeCount).toBe(0);
 });
 it('does not retry a newer unlock that the browser denied',async()=>{
  const c=new ContextDouble(),audio=new GameAudio(defaultSettings(),()=>c.asContext());await audio.unlock();let suspend:()=>void=()=>undefined;
  c.suspend.mockImplementationOnce(()=>new Promise(resolve=>{suspend=()=>{c.state='suspended';resolve();};}));const pausing=audio.pause();
  c.resume.mockRejectedValueOnce(new Error('Not allowed'));await expect(audio.unlock()).rejects.toThrow('Not allowed');suspend();await pausing;
  expect(c.resume).toHaveBeenCalledTimes(2);expect(c.state).toBe('suspended');expect(audio.diagnostics().running).toBe(false);await audio.dispose();
 });
 it('keeps a newer unlock running when an old cancelled unlock resolves late',async()=>{
  const c=new ContextDouble(),audio=new GameAudio(defaultSettings(),()=>c.asContext());let resume:()=>void=()=>undefined;
  c.resume.mockImplementationOnce(()=>new Promise<void>(resolve=>{resume=()=>{c.state='running';resolve();};}));
  const old=audio.unlock();await audio.pause();await audio.unlock();c.suspend.mockClear();
  resume();await old;expect(c.state).toBe('running');expect(audio.diagnostics().running).toBe(true);expect(c.suspend).not.toHaveBeenCalled();
  audio.update(frame,scene(0,[actor('active')]));expect(audio.diagnostics().spatialIds).toEqual(['active']);await audio.dispose();
 });
 it('resets reused rotor playback rate and does not create a gear transient on a replay cut',async()=>{
  const c=new ContextDouble(),audio=new GameAudio(defaultSettings(),()=>c.asContext());await audio.unlock();
  const moving={...actor('moving-car'),velocity:{x:-40,y:0,z:-40}};audio.update({...frame,gear:2},scene(0,[moving]));
  const rolling=c.nodes.find(node=>node.kind==='buffer'&&node.playbackRate.events.length>0)!;expect(rolling.playbackRate.value).toBeGreaterThan(1);
  const helicopter={...actor('aircraft'),kind:'helicopter' as const,velocity:{x:0,y:0,z:0},rotorSpeedRadS:32};
  audio.update({...frame,gear:6},{...scene(.5,[helicopter]),cut:true});expect(rolling.playbackRate.value).toBe(1);
  expect(c.nodes.some(node=>node.gain.events.some(event=>event.kind==='ramp'&&event.value===.045))).toBe(false);await audio.dispose();
 });
 it('disconnects partially created graphs when a browser node allocation fails',async()=>{
  const c=new ContextDouble(),create=c.createStereoPanner.bind(c);let count=0;c.createStereoPanner=()=>{if(++count===3)throw new Error('Audio device allocation failed');return create();};
  const audio=new GameAudio(defaultSettings(),()=>c.asContext());await expect(audio.unlock()).rejects.toThrow(/allocation/);
  expect(audio.nodeCount).toBe(0);expect(c.nodes.every(node=>node.disconnected===1)).toBe(true);expect(c.nodes.filter(node=>node.started).every(node=>node.stopped===1)).toBe(true);expect(c.close).toHaveBeenCalledOnce();await audio.dispose();
 });
 it('keeps system-interrupted contexts silent and explicitly suspended on pause',async()=>{
  const c=new ContextDouble(),audio=new GameAudio(defaultSettings(),()=>c.asContext());await audio.unlock();Reflect.set(c,'state','interrupted');await audio.pause();expect(c.state).toBe('suspended');expect(audio.diagnostics().running).toBe(false);await audio.dispose();
 });
 it('reduces peak tyre/siren transients and smooths changes without removing source identity',async()=>{
  const capture=async(reducedAudio:boolean)=>{const c=new ContextDouble(),audio=new GameAudio({...defaultSettings(),reducedAudio},()=>c.asContext());await audio.unlock();audio.update({...frame,slip:1,nitro:true},scene(0,[{...actor('unit'),siren:true}]));return{c,audio};};
  const normal=await capture(false),reduced=await capture(true);expect(normal.audio.diagnostics().spatialIds).toEqual(reduced.audio.diagnostics().spatialIds);
  const sirenGain=(c:ContextDouble)=>c.nodes.find(node=>node.kind==='oscillator'&&node.frequency.events.some(event=>event.value>400&&event.value<1000)&&node.connections.some(target=>target instanceof NodeDouble&&target.gain.events.some(event=>event.smoothing===.08||event.smoothing===.2)))!.connections[0] as NodeDouble;
  expect(sirenGain(reduced.c).gain.value).toBeLessThan(sirenGain(normal.c).gain.value);expect(sirenGain(reduced.c).gain.events.at(-1)?.smoothing).toBe(.2);await normal.audio.dispose();await reduced.audio.dispose();
 });
});
describe('G32.06 collision sound from physical contacts (mock graph)',()=>{
 it('scales loudness, brightness and length with the velocity change and muffles it in the cockpit',async()=>{
  const {impactSound,impactCaption}=await import('../src/audio/impact');
  expect(impactSound(1,'front',{cockpit:false,reducedAudio:false})).toBeNull();
  expect(impactSound(Number.NaN,'front',{cockpit:false,reducedAudio:false})).toBeNull();
  const light=impactSound(3,'front',{cockpit:false,reducedAudio:false})!,hard=impactSound(20,'front',{cockpit:false,reducedAudio:false})!;
  expect(hard.gain).toBeGreaterThan(light.gain);expect(hard.lowpassHz).toBeGreaterThan(light.lowpassHz);expect(hard.decayS).toBeGreaterThan(light.decayS);
  expect(hard.gain).toBeLessThanOrEqual(.5);
  const cabin=impactSound(20,'front',{cockpit:true,reducedAudio:false})!;expect(cabin.lowpassHz).toBeLessThan(hard.lowpassHz);expect(cabin.gain).toBeLessThan(hard.gain);
  expect(impactSound(20,'front',{cockpit:false,reducedAudio:true})!.gain).toBeLessThan(hard.gain);
  expect(impactSound(10,'bottom',{cockpit:false,reducedAudio:false})!.lowpassHz).toBeLessThan(impactSound(10,'left',{cockpit:false,reducedAudio:false})!.lowpassHz);
  expect(impactCaption('left')).toBe('Impact on the left');expect(impactCaption('bottom')).toBe('Underbody impact');
 });
 it('plays one bounded burst on the vehicles bus only after unlock and never while paused',async()=>{
  const c=new ContextDouble(),audio=new GameAudio(defaultSettings(),()=>c.asContext());
  expect(audio.playImpact(12,'front',false)).toBe(false);
  await audio.unlock();const before=audio.nodeCount;
  c.currentTime=2;expect(audio.playImpact(12,'front',false)).toBe(true);expect(audio.nodeCount).toBe(before);
  const burst=c.nodes.filter(node=>node.kind==='gain'&&node.gain.events.some(event=>event.kind==='ramp'&&event.value>.1&&event.time>2));
  expect(burst).toHaveLength(1);const events=burst[0]!.gain.events.filter(event=>event.time>=2);
  expect(events.at(-1)).toMatchObject({kind:'ramp',value:0});expect(events.at(-1)!.time).toBeLessThan(3);
  expect(audio.playImpact(.5,'front',false)).toBe(false);
  await audio.pause();expect(audio.playImpact(12,'front',false)).toBe(false);await audio.dispose();
 });
});

it('keeps a distant warning among four Minimum voices in traffic',async()=>{
 const c=new ContextDouble(),audio=new GameAudio({...defaultSettings(),quality:'Minimum'},()=>c.asContext());
 await audio.unlock();
 const sources=Array.from({length:12},(_,i)=>actor('car-'+i));
 sources.push({...actor('warning'),siren:true,position:{x:0,y:0,z:180}});
 audio.update(frame,scene(0,sources));
 expect(audio.diagnostics().spatialIds).toHaveLength(4);
 expect(audio.diagnostics().spatialIds).toContain('warning');
 await audio.dispose();
});
it('rubs along a barrier as long as it is told so, louder with speed, and never over a crash',async()=>{
  const {impactSound,scrapeSound}=await import('../src/audio/impact');
  const c=new ContextDouble(),audio=new GameAudio(defaultSettings(),()=>c.asContext()),o={cockpit:false,reducedAudio:false};
  expect(scrapeSound(1,20,o)).toBeNull();expect(scrapeSound(40,20,o)!.gain).toBeGreaterThan(scrapeSound(15,20,o)!.gain);expect(scrapeSound(90,500,o)!.gain).toBeLessThan(impactSound(20,'front',o)!.gain);
  const scrape={slideMps:30,pushMps2:20},gain=scrapeSound(30,20,o)!.gain,rubs=()=>c.nodes.flatMap(n=>n.kind==='gain'?n.gain.events.filter(e=>e.kind==='target'&&e.value===gain):[]).length;
  await audio.unlock();c.currentTime=5;audio.update(frame);expect(rubs()).toBe(0);audio.update({...frame,scrape});expect(rubs()).toBe(1);
  c.currentTime=6;audio.playImpact(20,'left',false);audio.update({...frame,scrape});expect(rubs()).toBe(1);
  c.currentTime=8;audio.update({...frame,scrape});expect(rubs()).toBe(2);await audio.dispose();
});

it('does not carry future skid decay into a replay cut or resume, while continuous sliding still fades',async()=>{
 const c=new ContextDouble(),audio=new GameAudio({...defaultSettings(),reducedAudio:false},()=>c.asContext());
 const gain=()=>((Reflect.get(audio,'voices') as Record<string,{gain:NodeDouble}>).squeal.gain.gain.value);
 const skid={...frame,slip:1,rain:0,cockpit:false};
 await audio.unlock();
 audio.update(skid,{...scene(0,[]),cut:true});
 const peak=gain();expect.soft(peak).toBeCloseTo(.085,7);
 for(let i=1;i<=60;i++){c.currentTime=i*.1;audio.update(skid,scene(i*.1,[]));}
 expect.soft(gain()/peak).toBeCloseTo(Math.exp(-2.4*6),7);
 c.currentTime=6.1;audio.update(skid,{...scene(0,[]),cut:true});
 expect.soft(gain()).toBeCloseTo(.085,7);
 for(let i=1;i<=30;i++){c.currentTime=6.1+i*.1;audio.update(skid,scene(i*.1,[]));}
 expect.soft(gain()).toBeLessThan(.001);
 await audio.pause();await audio.unlock();audio.update(skid,scene(0,[]));
 expect(gain()).toBeCloseTo(.085,7);
 await audio.dispose();
});
it('cancels old throttle, shift and pop schedules at a scene cut without erasing a legitimate new crash',async()=>{
 const c=new ContextDouble(),audio=new GameAudio({...defaultSettings(),reducedAudio:false},()=>c.asContext());await audio.unlock();
 const voices=Reflect.get(audio,'voices') as Record<string,{gain:NodeDouble}>;
 const power={...frame,rpm:6500,throttle:.9,turbo:.8,crackle:true,gear:2};
 audio.update(power,scene(0,[]));c.currentTime=.1;
 audio.update({...power,throttle:0,gear:3},scene(.1,[]));
 for(const key of ['bov','pop','shift'])expect(voices[key].gain.gain.events.some(e=>e.value>0)).toBe(true);
 c.currentTime=.12;audio.playImpact(20,'front',false);
 const impactEvents=[...voices.impact.gain.gain.events];
 audio.update({...power,gear:6},{...scene(10,[]),cut:true});
 for(const key of ['bov','pop','shift']){
  const events=voices[key].gain.gain.events.filter(e=>e.time===.12);
  expect.soft(events.some(e=>e.kind==='cancel')).toBe(true);
  expect.soft(events.at(-1)?.value).toBe(0);
 }
 expect(voices.impact.gain.gain.events).toEqual(impactEvents);
 const mix=Reflect.get(audio,'engineMixGain') as NodeDouble;
 expect(mix.gain.value).toBe(1);
 await audio.dispose();
});
it('does not let a paused previous crash suppress scraping in a different replay scene',async()=>{
 const {scrapeSound}=await import('../src/audio/impact');
 const c=new ContextDouble(),audio=new GameAudio({...defaultSettings(),reducedAudio:false},()=>c.asContext());await audio.unlock();
 c.currentTime=2;audio.playImpact(20,'front',false);await audio.pause();await audio.unlock();
 const scrape={slideMps:30,pushMps2:20},gain=scrapeSound(30,20,{cockpit:false,reducedAudio:false})!.gain;
 const impact=(Reflect.get(audio,'voices') as Record<string,{gain:NodeDouble}>).impact.gain.gain;
 const before=impact.events.length;
 audio.update({...frame,scrape},{...scene(0,[]),cut:true});
 expect(impact.events.slice(before).some(e=>e.kind==='target'&&e.value===gain)).toBe(true);
 await audio.dispose();
});

it('lets only a real terminal collision finish its audio envelope and suspends within .6 seconds',async()=>{
 vi.useFakeTimers();
 const c=new ContextDouble(),audio=new GameAudio(defaultSettings(),()=>c.asContext());
 try{
  await audio.unlock();c.currentTime=2;audio.update(frame,scene(0,[{...actor('warning'),siren:true}]));audio.playImpact(18,'front',false);
  const voices=Reflect.get(audio,'voices') as Record<string,{gain:NodeDouble}>,impact=voices.impact.gain.gain;
  const scheduled=[...impact.events];
  await audio.finishReplayImpact();
  expect(impact.events).toEqual(scheduled);
  const oldUi=[...voices.ui.gain.gain.events];
  audio.playUI('go');
  expect.soft(voices.ui.gain.gain.events).toEqual(oldUi);
  expect.soft(audio.playImpact(12,'rear',false)).toBe(false);
  expect.soft(impact.events).toEqual(scheduled);
  expect(Object.entries(voices).filter(([key])=>key!=='impact').every(([,voice])=>voice.gain.gain.value===0)).toBe(true);
  expect(audio.diagnostics().spatialIds).toEqual([]);
  const buses=Reflect.get(audio,'buses') as Record<string,NodeDouble>;
  expect(Object.entries(buses).filter(([key])=>key!=='vehicles').every(([,node])=>node.gain.value===0)).toBe(true);
  expect(buses.vehicles.gain.value).toBeGreaterThan(0);
  audio.update(frame,scene(.1,[actor('must-not-play')]));expect(audio.diagnostics().spatialIds).toEqual([]);
  await vi.advanceTimersByTimeAsync(300);expect(c.state).toBe('running');
  await vi.advanceTimersByTimeAsync(300);expect(c.state).toBe('suspended');expect(impact.value).toBe(0);
 }finally{await audio.dispose();vi.useRealTimers();}
});
it('cancels a pending replay impact tail on seek/pause or restart without muting the next drive',async()=>{
 vi.useFakeTimers();
 const c=new ContextDouble(),audio=new GameAudio(defaultSettings(),()=>c.asContext());
 try{
  await audio.unlock();audio.playImpact(18,'front',false);await audio.finishReplayImpact();
  const impact=(Reflect.get(audio,'voices') as Record<string,{gain:NodeDouble}>).impact.gain.gain;
  await audio.unlock();
  expect(impact.value).toBe(0);expect(c.state).toBe('running');
  await vi.advanceTimersByTimeAsync(650);expect(c.state).toBe('running');expect(c.suspend).not.toHaveBeenCalled();
  audio.playImpact(18,'front',false);await audio.finishReplayImpact();await audio.pause();
  expect(impact.value).toBe(0);expect(c.state).toBe('suspended');
  await audio.unlock();await vi.advanceTimersByTimeAsync(650);expect(c.state).toBe('running');
  await audio.finishReplayImpact();expect(c.state).toBe('suspended'); // no actual impact remains
 }finally{await audio.dispose();vi.useRealTimers();}
});
