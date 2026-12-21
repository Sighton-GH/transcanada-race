import type { Settings } from '../app/settings';
import { SpatialAudioMixer } from './spatial-mixer';
import type { SpatialAudioScene } from './spatial';
import { impactSound, type ImpactSide } from './impact';
export interface AudioFrame { speedMps:number;rpm:number;redline:number;throttle:number;slip:number;nitro:boolean;electric:boolean;cylinders:number;turbo:number;gear:number;rain:number;pursuit:number;cockpit:boolean;tunnel:boolean;timeS?:number }
type Bus='engine'|'vehicles'|'environment'|'siren'|'music'|'ui';
type Voice={source:OscillatorNode|AudioBufferSourceNode;gain:GainNode;filter?:BiquadFilterNode};
/** Original procedural synthesis/composition. No external samples, real emergency recordings or autoplay. */
export class GameAudio {
  context:AudioContext|null=null;
  private master!:GainNode;private compressor!:DynamicsCompressorNode;
  private readonly nodes=new Set<AudioNode>();private readonly sources=new Set<AudioScheduledSourceNode>();
  private voices:Record<string,Voice>={};private buses:Partial<Record<Bus,GainNode>>={};private spatial:SpatialAudioMixer|null=null;
  private settings:Settings;private previousGear:number|null=null;private musicStep=0;private nextBeat=0;
  private running=false;private wantRunning=false;private generation=0;private disposed=false;
  private noiseBuffer:AudioBuffer|null=null;private recordDestination:MediaStreamAudioDestinationNode|null=null;
  constructor(settings:Settings,private readonly createContext:()=>AudioContext=()=>new AudioContext()){this.settings={...settings};}
  private node<T extends AudioNode>(node:T):T{this.nodes.add(node);return node;}
  private source<T extends AudioScheduledSourceNode>(source:T):T{this.nodes.add(source);this.sources.add(source);return source;}
  /** Called only by a user action. Ordinary simulation/render updates cannot create or resume a context. */
  async unlock():Promise<void>{
    if(this.disposed)throw new Error('Audio has been disposed');
    if(!this.context)this.initialize();
    const context=this.context!,generation=++this.generation;this.wantRunning=true;
    await context.resume();
    if(this.disposed||generation!==this.generation||!this.wantRunning){if(!this.wantRunning&&context.state!=='closed'&&context.state!=='suspended')await context.suspend();return;}
    this.running=true;this.nextBeat=context.currentTime;this.applyVolumes();
  }
  private initialize():void{
    const c=this.createContext();this.context=c;
    try{
      this.master=this.node(c.createGain());this.master.gain.value=0;this.compressor=this.node(c.createDynamicsCompressor());
      this.compressor.threshold.value=-15;this.compressor.knee.value=12;this.compressor.ratio.value=6;this.compressor.attack.value=.004;this.compressor.release.value=.16;
      this.master.connect(this.compressor);this.compressor.connect(c.destination);
      for(const bus of ['engine','vehicles','environment','siren','music','ui'] as const){const gain=this.node(c.createGain());gain.gain.value=0;gain.connect(this.master);this.buses[bus]=gain;}
      this.noiseBuffer=c.createBuffer(1,c.sampleRate*2,c.sampleRate);const data=this.noiseBuffer.getChannelData(0);let seed=7021;
      for(let i=0;i<data.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;data[i]=seed/2147483648-1;}
      this.osc('engine','sawtooth',90,'engine');this.osc('harmonic','triangle',180,'engine');this.osc('electric','sine',600,'engine');this.osc('turbo','sine',1600,'engine');
      this.noise('wind','lowpass',500,'environment');this.noise('road','bandpass',260,'environment');this.noise('tyres','bandpass',1800,'engine');this.noise('rain','lowpass',2500,'environment');this.noise('boost','highpass',2800,'engine');this.noise('shift','bandpass',180,'engine');this.noise('impact','lowpass',900,'vehicles');
      this.osc('bass','triangle',55,'music');this.osc('pad','sine',220,'music');this.osc('arp','sine',440,'music');this.osc('ui','sine',550,'ui');
      this.spatial=new SpatialAudioMixer(c,this.buses.vehicles!,this.buses.siren!,this.noiseBuffer);
      this.applyVolumes();
    }catch(error){this.releaseNodes();this.context=null;void c.close().catch(()=>undefined);throw error;}
  }
  private osc(name:string,type:OscillatorType,hz:number,bus:Bus):void{
    const c=this.context!,source=this.source(c.createOscillator()),gain=this.node(c.createGain());source.type=type;source.frequency.value=hz;gain.gain.value=0;source.connect(gain);gain.connect(this.buses[bus]!);source.start();this.voices[name]={source,gain};
  }
  private noise(name:string,type:BiquadFilterType,hz:number,bus:Bus):void{
    const c=this.context!,source=this.source(c.createBufferSource()),filter=this.node(c.createBiquadFilter()),gain=this.node(c.createGain());source.buffer=this.noiseBuffer;source.loop=true;filter.type=type;filter.frequency.value=hz;filter.Q.value=.5;gain.gain.value=0;source.connect(filter);filter.connect(gain);gain.connect(this.buses[bus]!);source.start(0,Object.keys(this.voices).length*.097%1.9);this.voices[name]={source,gain,filter};
  }
  private busValue(parameter:AudioParam,value:number):void{
    const time=this.context!.currentTime;parameter.cancelScheduledValues(time);parameter.setValueAtTime(parameter.value,time);parameter.linearRampToValueAtTime(value,time+.012);
  }
  private applyVolumes():void{
    if(!this.context)return;const s=this.settings;
    this.busValue(this.master.gain,this.running&&!s.muted?s.master:0);
    for(const bus of ['engine','vehicles','environment','siren','ui'] as const)this.busValue(this.buses[bus]!.gain,s[bus]);
    this.busValue(this.buses.music!.gain,s.musicEnabled?s.music:0);
    this.compressor.threshold.setTargetAtTime(s.reducedAudio?-21:-15,this.context.currentTime,.04);this.compressor.ratio.setTargetAtTime(s.reducedAudio?8:6,this.context.currentTime,.04);
  }
  updateSettings(settings:Settings):void{this.settings={...settings};this.applyVolumes();}
  private gain(name:string,value:number,time=.06):void{const voice=this.voices[name];if(voice&&this.context)voice.gain.gain.setTargetAtTime(Math.max(0,Math.min(.6,value)),this.context.currentTime,time);}
  private frequency(name:string,value:number,time=.035):void{const source=this.voices[name]?.source;if(source&&'frequency'in source&&this.context)source.frequency.setTargetAtTime(Math.max(20,Math.min(12000,value)),this.context.currentTime,time);}
  update(frame:AudioFrame,scene?:SpatialAudioScene):void{
    if(!this.context||!this.running||this.context.state!=='running')return;
    const c=this.context,time=c.currentTime,s=this.settings,inside=frame.cockpit?.55:1,speed=Math.min(1.5,Math.abs(frame.speedMps)/90),rpm=Math.max(500,frame.rpm),load=.25+Math.max(0,frame.throttle)*.75;
    this.frequency('engine',rpm/60*Math.max(2,frame.cylinders/2));this.frequency('harmonic',rpm/60*2);
    this.gain('engine',frame.electric?0:.1*load*inside);this.gain('harmonic',frame.electric?0:.06*inside);
    this.frequency('electric',140+rpm*.085);this.gain('electric',frame.electric?.08*load*inside:0);
    this.frequency('turbo',1100+frame.turbo*2200);this.gain('turbo',frame.electric?0:frame.turbo*.028);
    this.gain('wind',Math.pow(speed,1.55)*.18*inside);this.voices.wind!.filter!.frequency.setTargetAtTime(180+speed*1400,time,.08);
    this.gain('road',speed*.10);this.gain('tyres',Math.min(1,Math.abs(frame.slip))*(s.reducedAudio?.065:.16),s.reducedAudio?.13:.06);
    this.gain('rain',frame.rain*.12*inside);this.gain('boost',frame.nitro?(s.reducedAudio?.022:.05):0,s.reducedAudio?.16:.06);
    // Siren/rotor audio is exclusively positional actor audio. Heat alone never creates a phantom source.
    if(scene?.cut)this.previousGear=null;
    if(scene)this.spatial!.update(scene,{reducedEffects:s.reducedAudio});else this.spatial!.silence();
    if(this.previousGear!==null&&frame.gear!==this.previousGear){const parameter=this.voices.shift!.gain.gain;parameter.cancelScheduledValues(time);parameter.setValueAtTime(0,time);parameter.linearRampToValueAtTime(s.reducedAudio?.015:.045,time+.006);parameter.linearRampToValueAtTime(0,time+.10);}
    this.previousGear=frame.gear;
    // Original generative harmonic sequence. The sound context pauses with gameplay.
    if(time>=this.nextBeat){this.musicStep++;this.nextBeat=time+60/(102+frame.pursuit*24)/2;const roots=[48,44,51,46],notes=[0,7,12,15,7,19,12,7],root=roots[Math.floor(this.musicStep/16)%roots.length]!,hz=(midi:number)=>440*2**((midi-69)/12);this.frequency('bass',hz(root-12),.08);this.frequency('pad',hz(root+7),.15);this.frequency('arp',hz(root+notes[this.musicStep%notes.length]!),.025);}
    this.gain('bass',.18);this.gain('pad',.07);this.gain('arp',(.035+speed*.025)*(.55+.45*Math.sin((time-this.nextBeat)*12)**2));
    this.voices.road!.filter!.Q.setTargetAtTime(frame.tunnel?2.5:.5,time,.1);
  }
  /** Short interface tone. The race start counts with a low beep on 3, 2, 1 and a longer high tone at GO. */
  playUI(kind:'confirm'|'service'|'error'|'countdown'|'go'='confirm'):void{
    if(!this.context||!this.running||this.context.state!=='running')return;
    const time=this.context.currentTime,voice=this.voices.ui!,start=kind==='countdown'||kind==='go';
    this.frequency('ui',{confirm:650,service:480,error:240,countdown:440,go:880}[kind],.005);
    const level=(this.settings.reducedAudio?.025:.06)*(start?1.6:1),length=kind==='go'?.42:kind==='countdown'?.16:.075;
    voice.gain.gain.cancelScheduledValues(time);voice.gain.gain.setValueAtTime(0,time);voice.gain.gain.linearRampToValueAtTime(level,time+.006);if(start)voice.gain.gain.setValueAtTime(level,time+length*.6);voice.gain.gain.linearRampToValueAtTime(0,time+length);
  }
  /** One-shot collision burst from the physics contact's velocity change (G32.06). */
  playImpact(deltaVMps:number,side:ImpactSide,cockpit:boolean):boolean{
    if(!this.context||!this.running||this.context.state!=='running')return false;
    const sound=impactSound(deltaVMps,side,{cockpit,reducedAudio:this.settings.reducedAudio});if(!sound)return false;
    const time=this.context.currentTime,voice=this.voices.impact!,parameter=voice.gain.gain;
    voice.filter!.frequency.cancelScheduledValues(time);voice.filter!.frequency.setValueAtTime(sound.lowpassHz,time);voice.filter!.frequency.linearRampToValueAtTime(Math.max(120,sound.lowpassHz*.35),time+sound.decayS);
    parameter.cancelScheduledValues(time);parameter.setValueAtTime(0,time);parameter.linearRampToValueAtTime(sound.gain,time+sound.attackS);parameter.linearRampToValueAtTime(0,time+sound.attackS+sound.decayS);
    return true;
  }
  async pause():Promise<void>{
    this.generation++;this.wantRunning=false;this.running=false;this.previousGear=null;
    if(!this.context)return;const time=this.context.currentTime;
    this.master.gain.cancelScheduledValues(time);this.master.gain.setValueAtTime(0,time);
    for(const voice of Object.values(this.voices)){voice.gain.gain.cancelScheduledValues(time);voice.gain.gain.setValueAtTime(0,time);}
    this.spatial?.silence();if(this.context.state!=='closed'&&this.context.state!=='suspended')await this.context.suspend();
  }
  /** A real post-mix stream for browser waveform evidence; creating it never starts sound. */
  captureStream():MediaStream|null{
    if(!this.context)return null;if(!this.recordDestination){this.recordDestination=this.node(this.context.createMediaStreamDestination());this.compressor.connect(this.recordDestination);}return this.recordDestination.stream;
  }
  get nodeCount():number{return this.nodes.size+(this.spatial?.nodeCount??0);}
  diagnostics(){return{nodes:this.nodeCount,spatialIds:this.spatial?.assignedIds??[],state:this.context?.state??'locked',running:this.running,muted:this.settings.muted};}
  private releaseNodes():void{
    this.spatial?.dispose();this.spatial=null;
    for(const source of this.sources){try{source.stop();}catch{/* already stopped */}}
    for(const node of this.nodes)node.disconnect();this.nodes.clear();this.sources.clear();this.voices={};this.buses={};this.noiseBuffer=null;
    for(const track of this.recordDestination?.stream.getTracks()??[])track.stop();this.recordDestination=null;
  }
  async dispose():Promise<void>{
    if(this.disposed)return;this.disposed=true;this.generation++;this.wantRunning=false;this.running=false;this.releaseNodes();const context=this.context;this.context=null;if(context&&context.state!=='closed')await context.close();
  }
}
