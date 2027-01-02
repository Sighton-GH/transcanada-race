import {ResponseRadio} from './response-radio';
import type {Surroundings} from './surroundings';
import {axleDelay,rolling,scrub,type RoadSound} from './road';
import type { Settings } from '../app/settings';
import { SpatialAudioMixer } from './spatial-mixer';
import type { SpatialAudioScene } from './spatial';
import { impactSound,scrapeSound, type ImpactSide } from './impact';
import { presence, smoothstep, engineCycleHz, engineMix, engineSpectrum, firingHz, motorSpectrum, type HarmonicSpectrum } from './timbre';
import { midiHz, musicEvents, musicIntensityTarget, musicTempo, STEPS_PER_BAR, type MusicEvent } from './music';
export interface AudioFrame extends Surroundings { speedMps:number;rpm:number;redline:number;throttle:number;slip:number;nitro:boolean;electric:boolean;cylinders:number;turbo:number;gear:number;rain:number;pursuit:number;cockpit:boolean;timeS?:number;hybrid?:boolean;singleSpeed?:boolean;crackle?:boolean;road?:RoadSound;/** The car rubs along a wall or a barrier: how fast, and how hard it is pushed on it. */scrape?:{slideMps:number;pushMps2:number}|null }
type Bus='engine'|'vehicles'|'environment'|'siren'|'music'|'ui';
type Voice={source:OscillatorNode|AudioBufferSourceNode;gain:GainNode;filter?:BiquadFilterNode};
interface MusicGraph {
  bass:{saw:OscillatorNode;sub:OscillatorNode;filter:BiquadFilterNode;gain:GainNode};
  pads:Array<{oscillators:OscillatorNode[];filter:BiquadFilterNode;gain:GainNode}>;
  arps:Array<{source:OscillatorNode;gain:GainNode}>;arpFilter:BiquadFilterNode;
  lead:{source:OscillatorNode;filter:BiquadFilterNode;gain:GainNode};
  kick:{source:OscillatorNode;gain:GainNode};
  snare:{noise:GainNode;tone:OscillatorNode;toneGain:GainNode};hat:GainNode;
}
/** Music is scheduled this far ahead of the audio clock so frame jitter never delays a note. */
const MUSIC_LOOKAHEAD_S=.16;
/**
 * Original procedural synthesis and composition (G32, D36, D44). No external samples, real
 * emergency recordings or autoplay. The player engine is two independently drifting PeriodicWave layers
 * (on and off load) through an exhaust-tone low-pass, with intake grit amplitude-modulated at the
 * firing frequency, turbo air, blow-off, overrun pops and a torque dip on shifts. Tyres only squeal
 * past the grip peak. The soundtrack is the arrangement in ./music.ts played on a fixed voice pool.
 */
export class GameAudio {
  private radio=new ResponseRadio(); response(c:import("../race/types").CampaignState,v:import("../vehicles").VehicleState){this.radio.update(this.context,this.buses.siren,this.noiseBuffer,c,v)}
  context:AudioContext|null=null;
  private master!:GainNode;private compressor!:DynamicsCompressorNode;
  private readonly nodes=new Set<AudioNode>();private readonly sources=new Set<AudioScheduledSourceNode>();
  private voices:Record<string,Voice>={};private buses:Partial<Record<Bus,GainNode>>={};private spatial:SpatialAudioMixer|null=null;
  private settings:Settings;private previousGear:number|null=null;
  private running=false;private playbackHeld=false;private wantRunning=false;private generation=0;private resumedGeneration=0;private correctingGeneration:number|null=null;private disposed=false;
  private noiseBuffer:AudioBuffer|null=null;private recordDestination:MediaStreamAudioDestinationNode|null=null;
  // Player engine graph.
  private engineMixGain!:GainNode;private engineTone!:BiquadFilterNode;private engineCabin!:BiquadFilterNode;private environmentCabin!:BiquadFilterNode;
  private intakeDepth!:GainNode;private intakeModulator!:OscillatorNode;private slipTime=0;private bridge?:boolean;private stripPhase=0;
  private waves=new Map<string,PeriodicWave>();private waveKey='';
  private previousSpeed=0;private settled=0;private lastControl=-1;
  private room!:DelayNode;private wet!:GainNode;private bounce!:GainNode;private nextCall=0;
  private body!:BiquadFilterNode;
  private previousThrottle=0;private previousTurbo=0;private popSeed=40503;
  // Soundtrack state.
  private music:MusicGraph|null=null;private musicStep=0;private musicNext=0;private musicLevel=0;private musicIntensity=0;private musicHeat=0;private lastUpdate:number|null=null;private padFlip=0;private arpFlip=0;
  private readonly envelopes:AudioParam[]=[];
  constructor(settings:Settings,private readonly createContext:()=>AudioContext=()=>new AudioContext()){this.settings={...settings};}
  private node<T extends AudioNode>(node:T):T{this.nodes.add(node);return node;}
  private source<T extends AudioScheduledSourceNode>(source:T):T{this.nodes.add(source);this.sources.add(source);return source;}
  /** Called only by a user action. Ordinary simulation/render updates cannot create or resume a context. */
  async unlock():Promise<void>{
    if(this.disposed)throw new Error('Audio has been disposed');
    this.cancelReplayImpactTail();
    if(!this.context)this.initialize();
    const context=this.context!,generation=++this.generation;this.wantRunning=true;
    await this.resumeDesired(context,generation);
  }
  private async resumeDesired(context:AudioContext,generation:number):Promise<void>{
    await context.resume();
    if(this.disposed||context!==this.context)return;
    if(generation!==this.generation||!this.wantRunning){if(!this.wantRunning)await this.suspendDesired(context,this.generation);return;}
    this.running=true;this.resumedGeneration=generation;this.musicNext=0;this.lastUpdate=null;this.applyVolumes();
  }
  private async suspendDesired(context:AudioContext,generation:number):Promise<void>{
    const state=()=>context.state;if(state()==='closed'||state()==='suspended')return;
    await context.suspend();
    // A completed, newer user unlock may have been overtaken by this old hardware request.
    // Do not start sound for a denied or still-pending unlock, or override a later pause/disposal.
    const current=this.generation;
    if(this.disposed||context!==this.context||current===generation||!this.wantRunning||!this.running||this.resumedGeneration!==current||state()!=='suspended'||this.correctingGeneration===current)return;
    this.correctingGeneration=current;
    try{await this.resumeDesired(context,current);}
    catch(error){if(!this.disposed&&current===this.generation)this.running=false;throw error;}
    finally{if(this.correctingGeneration===current)this.correctingGeneration=null;}
  }
  private initialize():void{
    const c=this.createContext();this.context=c;
    try{
      this.master=this.node(c.createGain());this.master.gain.value=0;this.compressor=this.node(c.createDynamicsCompressor());
      // A gentle bus glue that leaves headroom; a fast, low threshold made the engine and music modulate each other.
      this.compressor.threshold.value=-6;this.compressor.knee.value=8;this.compressor.ratio.value=3;this.compressor.attack.value=.02;this.compressor.release.value=.3;
      this.master.connect(this.compressor);this.compressor.connect(c.destination);
      for(const bus of ['engine','vehicles','environment','siren','music','ui'] as const){const gain=this.node(c.createGain());gain.gain.value=0;gain.connect(this.master);this.buses[bus]=gain;}
      this.noiseBuffer=c.createBuffer(1,c.sampleRate*13,c.sampleRate);const data=this.noiseBuffer.getChannelData(0);let seed=7021;
      for(let i=0;i<data.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;data[i]=seed/2147483648-1;}
      this.spatial=new SpatialAudioMixer(c,this.buses.vehicles!,this.buses.siren!,this.noiseBuffer,this.economy);
      this.buildEngine(c);this.buildEnvironment(c);this.buildMusic(c);
      this.osc('ui','sine',550,this.buses.ui!);
      this.applyVolumes();
    }catch(error){this.releaseNodes();this.context=null;void c.close().catch(()=>undefined);throw error;}
  }
  private filter(type:BiquadFilterType,hz:number,q:number,destination:AudioNode):BiquadFilterNode{
    const filter=this.node(this.context!.createBiquadFilter());filter.type=type;filter.frequency.value=hz;filter.Q.value=q;filter.connect(destination);return filter;
  }
  private buildEngine(c:AudioContext):void{
    const bus=this.buses.engine!;
    this.engineCabin=this.filter('lowpass',16000,.5,bus);
    // Keep sub-audible crank orders at idle out of the speakers; lift the exhaust body a little.
    const rumble=this.filter('highpass',32,.7,this.engineCabin),body=this.body=this.filter('peaking',110,.68,rumble);body.gain.value=1.5;
    this.engineMixGain=this.node(c.createGain());this.engineMixGain.gain.value=1;this.engineMixGain.connect(body);
    this.engineTone=this.filter('lowpass',900,.7,this.engineMixGain);
    this.osc('engineOn','sine',30,this.engineTone);this.osc('engineOff','sine',30,this.engineTone);this.osc('electric','sine',300,this.engineTone);
    // Independent, band-limited irregularity on the audio clock. These
    // are cents of detune, not an additive low frequency sound.
    for(const [i,name] of ['engineOn','engineOff','electric'].entries()){
      const voice=this.voices[name]!.source as OscillatorNode;
      const depth=this.node(c.createGain());depth.gain.value=[590,880,215][i]!;
      depth.connect(voice.detune);
      const wobble=this.filter('lowpass',i===1?17:8,.45,depth);
      const noise=this.source(c.createBufferSource());noise.buffer=this.noiseBuffer;noise.loop=true;
      noise.playbackRate.value=.83+i*.1337;noise.connect(wobble);noise.start(0,2.4*i);
    }
    this.noise('intake','bandpass',600,this.engineMixGain,1.2);
    this.intakeModulator=this.source(c.createOscillator());this.intakeModulator.type='sine';this.intakeModulator.frequency.value=60;
    this.intakeDepth=this.node(c.createGain());this.intakeDepth.gain.value=0;this.intakeModulator.connect(this.intakeDepth);this.intakeDepth.connect(this.voices.intake!.gain.gain);this.intakeModulator.start();
    this.noise('turbo','bandpass',2600,this.engineMixGain,1.1);this.noise('bov','bandpass',2200,this.engineMixGain,.7);this.noise('pop','lowpass',1600,this.engineMixGain,1.5);this.noise('boost','highpass',2800,this.engineMixGain,.5);
    // Tyres and the gear-change clunk sit on the engine/tyres bus but outside the shift dip.
    this.noise('squeal','bandpass',920,this.engineCabin,4.8);
    this.noise('tyres','bandpass',1200,this.engineCabin,1);
    this.noise('shift','bandpass',140,this.engineCabin,1);
    this.noise('joint','lowpass',310,this.engineCabin,1.3);
    this.noise('impact','lowpass',900,this.buses.vehicles!);
  }
  private buildEnvironment(c:AudioContext):void{
    this.environmentCabin=this.filter('lowpass',16000,.5,this.buses.environment!);
    // Only the driving buses excite the shared space. The return follows
    // their user gains, and the master still controls the whole result.
    this.room=this.node(c.createDelay(.24));this.room.delayTime.value=.045;
    for(const bus of ['engine','environment','vehicles','siren'] as const)this.buses[bus]!.connect(this.room);
    this.wet=this.node(c.createGain());this.wet.gain.value=0;
    this.bounce=this.node(c.createGain());this.bounce.gain.value=0;
    const tone=this.filter('lowpass',1800,.6,this.bounce);
    this.room.connect(tone);this.bounce.connect(this.room);tone.connect(this.wet);
    this.wet.connect(this.filter('highpass',105,.65,this.master));
    this.noise('river','bandpass',620,this.environmentCabin,.52);
    this.noise('town','lowpass',430,this.environmentCabin,.75);
    this.noise('train','bandpass',190,this.environmentCabin,1);
    this.osc('bird','sine',1600,this.environmentCabin);
    this.noise('spray','bandpass',1700,this.environmentCabin,.75);
    this.noise('wind','bandpass',400,this.environmentCabin,.6);this.noise('road','lowpass',300,this.environmentCabin,.7);this.noise('rain','lowpass',2500,this.environmentCabin,.5);
  }
  private buildMusic(c:AudioContext):void{
    // Fixed mix trim before the user's independent music slider.
    const bus=this.node(c.createGain());bus.gain.value=.13;bus.connect(this.buses.music!);
    const envelope=(gain:GainNode)=>{gain.gain.value=0;this.envelopes.push(gain.gain);return gain;};
    const gainTo=(destination:AudioNode)=>{const gain=envelope(this.node(c.createGain()));gain.connect(destination);return gain;};
    const oscTo=(type:OscillatorType,destination:AudioNode)=>{const source=this.source(c.createOscillator());source.type=type;source.frequency.value=110;source.connect(destination);source.start();return source;};
    // Echo shared by arpeggio and lead: a dotted-eighth feel at the base tempo.
    const delay=this.node(c.createDelay(1));delay.delayTime.value=.39;const feedback=this.node(c.createGain());feedback.gain.value=.32;const wet=this.node(c.createGain());wet.gain.value=.24;
    const echoTone=this.filter('lowpass',2600,.5,feedback);delay.connect(echoTone);feedback.connect(delay);delay.connect(wet);wet.connect(bus);
    const bassGain=gainTo(bus),bassFilter=this.filter('lowpass',420,2.2,bassGain);
    const bass={saw:oscTo('sawtooth',bassFilter),sub:oscTo('sine',bassGain),filter:bassFilter,gain:bassGain};
    const chorus=this.source(c.createOscillator());chorus.type='sine';chorus.frequency.value=.31;const chorusDepth=this.node(c.createGain());chorusDepth.gain.value=7;chorus.connect(chorusDepth);chorus.start();
    const pads=[0,1].map(()=>{const gain=gainTo(bus),filter=this.filter('lowpass',1100,.6,gain),oscillators=[0,1,2].map(i=>{const source=oscTo('sawtooth',filter);source.detune.value=(i-1)*6;chorusDepth.connect(source.detune);return source;});return{oscillators,filter,gain};});
    const arpFilter=this.filter('lowpass',2400,1.4,bus);arpFilter.connect(delay);
    const arps=[0,1].map(()=>{const gain=gainTo(arpFilter);return{source:oscTo('square',gain),gain};});
    const leadGain=gainTo(bus),leadFilter=this.filter('lowpass',2200,.9,leadGain);leadGain.connect(delay);
    const lead={source:oscTo('sawtooth',leadFilter),filter:leadFilter,gain:leadGain};
    const vibrato=this.source(c.createOscillator());vibrato.type='sine';vibrato.frequency.value=5.2;const vibratoDepth=this.node(c.createGain());vibratoDepth.gain.value=9;vibrato.connect(vibratoDepth);vibratoDepth.connect(lead.source.detune);vibrato.start();
    const kickGain=gainTo(bus),kick={source:oscTo('sine',kickGain),gain:kickGain};
    const snareNoise=gainTo(bus),snareFilter=this.filter('bandpass',1900,.8,snareNoise),snareToneGain=gainTo(bus),hat=gainTo(bus),hatFilter=this.filter('highpass',7200,.7,hat);
    for(const destination of [snareFilter,hatFilter]){const source=this.source(c.createBufferSource());source.buffer=this.noiseBuffer;source.loop=true;source.connect(destination);source.start(0,destination===hatFilter?.71:1.33);}
    this.music={bass,pads,arps,arpFilter,lead,kick,snare:{noise:snareNoise,tone:oscTo('triangle',snareToneGain),toneGain:snareToneGain},hat};
  }
  private osc(name:string,type:OscillatorType,hz:number,destination:AudioNode):void{
    const c=this.context!,source=this.source(c.createOscillator()),gain=this.node(c.createGain());source.type=type;source.frequency.value=hz;gain.gain.value=0;source.connect(gain);gain.connect(destination);source.start();this.voices[name]={source,gain};
  }
  private noise(name:string,type:BiquadFilterType,hz:number,destination:AudioNode,q=.5):void{
    const c=this.context!,source=this.source(c.createBufferSource()),filter=this.node(c.createBiquadFilter()),gain=this.node(c.createGain());source.buffer=this.noiseBuffer;source.loop=true;source.playbackRate.value=.913+.01731*Object.keys(this.voices).length;filter.type=type;filter.frequency.value=hz;filter.Q.value=q;gain.gain.value=0;source.connect(filter);filter.connect(gain);gain.connect(destination);source.start(0,Object.keys(this.voices).length*.097%1.9);this.voices[name]={source,gain,filter};
  }
  private busValue(parameter:AudioParam,value:number):void{
    const time=this.context!.currentTime;parameter.cancelScheduledValues(time);parameter.setValueAtTime(parameter.value,time);parameter.linearRampToValueAtTime(value,time+.012);
  }
  private applyVolumes():void{
    if(!this.context)return;const s=this.settings;
    this.busValue(this.master.gain,this.running&&!this.playbackHeld&&!s.muted?s.master:0);
    const tail=this.replayImpactTail!==undefined;
    for(const bus of ['engine','vehicles','environment','siren','ui'] as const)this.busValue(this.buses[bus]!.gain,tail&&bus!=='vehicles'?0:s[bus]);
    this.busValue(this.buses.music!.gain,!tail&&s.musicEnabled?s.music:0);
    this.compressor.threshold.setTargetAtTime(s.reducedAudio?-14:-6,this.context.currentTime,.04);this.compressor.ratio.setTargetAtTime(s.reducedAudio?8:3,this.context.currentTime,.04);
  }
  /** Keep the gesture-unlocked graph silent while a replay cannot advance. */
  setPlaybackHold(held:boolean):void{
    if(this.playbackHeld===held)return;
    this.playbackHeld=held;
    if(this.context)this.busValue(this.master.gain,this.running&&!held&&!this.settings.muted?this.settings.master:0);
  }
  updateSettings(settings:Settings):void{this.settings={...settings};this.applyVolumes();}
  private gain(name:string,value:number,time=.06):void{const voice=this.voices[name];if(voice&&this.context)voice.gain.gain.setTargetAtTime(Math.max(0,Math.min(.6,value)),this.context.currentTime,time);}
  private frequency(name:string,value:number,time=.035):void{const source=this.voices[name]?.source;if(source&&'frequency'in source&&this.context)source.frequency.setTargetAtTime(Math.max(5,Math.min(12000,value)),this.context.currentTime,time);}
  private wave(key:string,spectrum:()=>HarmonicSpectrum):PeriodicWave{
    let wave=this.waves.get(key);if(!wave){const {real,imag}=spectrum();wave=this.context!.createPeriodicWave(real,imag);this.waves.set(key,wave);}return wave;
  }
  /** Engine timbre follows the car's cylinder count; waves are cached, never per frame. */
  private engineWaves(cylinders:number):void{
    const n=Math.max(1,Math.min(16,Math.round(cylinders)||4)),key=`engine-${n}`;if(key===this.waveKey)return;this.waveKey=key;
    (this.voices.engineOn!.source as OscillatorNode).setPeriodicWave(this.wave(`${key}-on`,()=>engineSpectrum(n,'on')));
    (this.voices.engineOff!.source as OscillatorNode).setPeriodicWave(this.wave(`${key}-off`,()=>engineSpectrum(n,'off')));
    (this.voices.electric!.source as OscillatorNode).setPeriodicWave(this.wave('motor',motorSpectrum));
  }
  private random():number{this.popSeed=(Math.imul(this.popSeed,1664525)+1013904223)>>>0;return this.popSeed/4294967296;}
  private get economy(){return this.settings.quality==='Minimum'||this.settings.quality==='Low';}
  update(frame:AudioFrame,scene?:SpatialAudioScene):void{
    if(!this.context||!this.running||this.context.state!=='running'||this.replayImpactTail!==undefined)return;
    const c=this.context,time=c.currentTime,s=this.settings,reduced=s.reducedAudio,inside=frame.cockpit?.6:1,speedMps=Math.abs(frame.speedMps),speed=Math.min(1.5,speedMps/90),rpm=Math.max(300,frame.rpm),load=Math.max(0,Math.min(1,frame.throttle));
    if(frame.scrape)this.rub(frame.scrape,frame.cockpit);
    const cut=!!scene?.cut||this.lastControl<0;
    const dt=cut?0:Math.max(0,Math.min(.2,time-this.lastControl));
    if(cut){
      this.previousGear=null;this.previousThrottle=0;this.previousTurbo=0;this.settled=0;this.slipTime=0;this.stripPhase=time;
      // A seek is not a continuation of the earlier pedal/gear event. Do not
      // clear the impact voice here: physics may have just emitted a valid
      // new-scene collision before this first control update.
      for(const key of ['bov','pop','shift']){
        const voice=this.voices[key]!;
        voice.gain.gain.cancelScheduledValues(time);voice.gain.gain.setValueAtTime(0,time);
        voice.filter?.frequency.cancelScheduledValues(time);
      }
      const dip=this.engineMixGain.gain;dip.cancelScheduledValues(time);dip.setValueAtTime(1,time);
    }
    const stable=Math.abs(speedMps-this.previousSpeed)<.55*dt+.001&&Math.abs(load-this.previousThrottle)<.05;
    this.settled+=((stable?1:0)-this.settled)*(1-Math.exp(-dt/(stable?2.1:.09)));
    this.previousSpeed=speedMps;this.lastControl=time;
    this.engineWaves(frame.cylinders);
    const mix=engineMix(rpm,frame.redline,load,frame.cylinders),cycle=engineCycleHz(rpm),fire=firingHz(rpm,frame.cylinders),combustion=!frame.electric;
    const drive=presence(speedMps,load,this.settled),level=combustion?mix.level*drive*inside:0;
    this.frequency('engineOn',cycle,.033);this.frequency('engineOff',cycle,.036);
    this.gain('engineOn',level*mix.onLoad*.4,.055);this.gain('engineOff',level*mix.offLoad*.33,.09);
    this.engineTone.frequency.setTargetAtTime(combustion?mix.toneHz*.77:2400,time,.065);
    this.body.frequency.setTargetAtTime(85+Math.min(105,fire*.36)+load*24,time,.12);
    // On electric cars reuse the air path for broad, load-dependent drive
    // noise. Keep the narrow motor order low even at full power.
    const intake=inside*(combustion?(.009+.092*mix.intake)*(.4+drive)
      :.64*drive*load*smoothstep(0,4,speedMps));
    this.gain('intake',intake,.05);this.intakeDepth.gain.setTargetAtTime(combustion?intake*.72:0,time,.05);
    this.intakeModulator.frequency.setTargetAtTime(Math.min(1800,fire),time,.03);
    this.voices.intake!.filter!.frequency.setTargetAtTime(Math.min(2400,combustion?320+fire*2.8:410+rpm*.065),time,.06);
    this.frequency('electric',73+rpm*.049);
    const motor=(frame.electric?1:frame.hybrid?.34:0)*smoothstep(0,4,speedMps);
    this.gain('electric',motor*(.0015+.044*drive*load)*inside,.09);
    const turbo=combustion?Math.max(0,Math.min(1,frame.turbo)):0;
    const surge=Math.min(1,Math.max(0,turbo-this.previousTurbo)/Math.max(.01,dt));
    this.voices.turbo!.filter!.frequency.setTargetAtTime(780+turbo*970,time,.08);
    this.gain('turbo',turbo*(.08+surge)*(reduced?.009:.021)*inside,.085);
    const lifted=this.previousThrottle>.45&&load<.12;
    if(lifted&&this.previousTurbo>.45&&combustion){
      const air=this.voices.bov!,gain=air.gain.gain,filter=air.filter!.frequency;
      filter.cancelScheduledValues(time);filter.setTargetAtTime(1400+this.random()*700,time,.009);
      filter.setTargetAtTime(570+this.random()*270,time+.023,.07);
      gain.cancelScheduledValues(time);gain.setTargetAtTime(this.previousTurbo*(reduced?.016:.038)*inside,time,.009);
      gain.setTargetAtTime(0,time+.03+this.random()*.044,.06);
    }
    if(lifted&&frame.crackle&&combustion&&mix.rpmFraction>.45&&!reduced){
      const gain=this.voices.pop!.gain.gain,filter=this.voices.pop!.filter!.frequency;
      const at=time+.055+this.random()*.11;
      filter.setTargetAtTime(430+this.random()*560,at,.003);
      gain.setTargetAtTime((.022+this.random()*.026)*inside,at,.002);gain.setTargetAtTime(0,at+.007,.012);
    }
    this.previousThrottle=load;this.previousTurbo=turbo;
    const tyre=scrub(frame.road?.slip,frame.slip,speedMps);
    this.slipTime=tyre.squeal>.05?this.slipTime+dt:0;
    const grip=inside*(reduced?.44:1)*(1-.65*(frame.road?.snow??0));
    const pitch=tyre.pitchHz*(.88+this.random()*.17);
    this.voices.squeal!.filter!.frequency.setTargetAtTime(pitch,time,.057);
    this.gain('squeal',tyre.squeal**1.5*.085*grip*Math.exp(-this.slipTime*2.4),.05);
    this.voices.tyres!.filter!.frequency.setTargetAtTime(tyre.pitchHz*.81,time,.1);
    this.gain('tyres',tyre.scrub*grip*.045,reduced?.13:.06);
    const road=rolling(speedMps,frame.rain,frame.road);
    this.engineCabin.frequency.setTargetAtTime(frame.cockpit?1550:16000,time,.11);
    this.environmentCabin.frequency.setTargetAtTime(frame.cockpit?1700:14500,time,.12);
    this.voices.wind!.filter!.frequency.setTargetAtTime(230+speed*860,time,.12);
    this.gain('wind',Math.min(1,speed)**1.7*.15*(frame.cockpit?.46:1),.12);
    this.voices.road!.filter!.frequency.setTargetAtTime(road.hz,time,.12);
    this.gain('road',road.level*inside,.1);
    (this.voices.road!.source as AudioBufferSourceNode).playbackRate.setTargetAtTime(1.21+.027*Math.sin(time*.81),time,.2);
    (this.voices.wind!.source as AudioBufferSourceNode).playbackRate.setTargetAtTime(1.18+.039*Math.sin(time*.63),time,.2);
    this.gain('spray',road.spray*inside,.1);
    this.voices.spray!.filter!.frequency.setTargetAtTime(frame.road?.gravel?980:1900,time,.08);
    this.voices.rain!.filter!.frequency.setTargetAtTime(frame.cockpit?810:2600,time,.12);
    this.gain('rain',frame.rain*.071*inside);
    this.gain('boost',frame.nitro?(reduced?.012:.025)*inside:0,reduced?.16:.06);
    const joint=this.voices.joint!.gain.gain;
    if(scene?.cut||dt===0){this.bridge=undefined;joint.cancelScheduledValues(time);joint.setTargetAtTime(0,time,.01);}
    if(frame.road&&speedMps>1&&this.bridge!==undefined&&this.bridge!==frame.road.bridge){
      const delay=axleDelay(frame.road.wheelbase,speedMps);
      for(const t of [time,time+delay]){
        joint.setTargetAtTime(.085*grip*frame.road.contact,t,.002);
        joint.setTargetAtTime(0,t+.009,.022);
      }
    }
    this.bridge=frame.road?.bridge;
    // Schedule across the next frame, including multiple ridges at high speed.
    if(road.strip>0){
      const period=.42/Math.min(200,speedMps);
      this.stripPhase=Math.max(time,this.stripPhase);
      while(this.stripPhase<time+Math.min(dt,.06)){
        joint.setTargetAtTime(.09*grip*road.strip,this.stripPhase,.001);
        joint.setTargetAtTime(0,this.stripPhase+period*.36,.002);
        this.stripPhase+=period;
      }
    }
    // Siren/rotor audio is exclusively positional actor audio. Heat alone never creates a phantom source.

    if(scene)this.spatial!.update(scene,{reducedEffects:reduced,economy:this.economy});else this.spatial!.silence();
    if(combustion&&!frame.singleSpeed&&this.previousGear!==null&&frame.gear!==this.previousGear){
      this.voices.shift!.filter!.frequency.setTargetAtTime(100+70*this.random(),time,.003);
      const parameter=this.voices.shift!.gain.gain;parameter.cancelScheduledValues(time);parameter.setValueAtTime(0,time);parameter.linearRampToValueAtTime((reduced?.017:.033)*inside*(.7+.3*this.random()),time+.006);parameter.linearRampToValueAtTime(0,time+.06+.05*this.random());
      const dip=this.engineMixGain.gain;dip.cancelScheduledValues(time);dip.setTargetAtTime(reduced?.6:.4,time,.012);dip.setTargetAtTime(1,time+.075,.05);
    }
    this.previousGear=frame.gear;
    this.surroundings(frame,time,inside,!!scene?.cut);
    this.scheduleMusic(frame,time);
  }
  private surroundings(f:AudioFrame,time:number,inside:number,cut:boolean){
    const hall=f.tunnel?Math.min(1,(f.tunnelLengthM??120)/250):0;
    const width=Math.max(4,Math.min(24,f.tunnelWidthM??10));
    const share=f.gallery?.54:1;
    const delay=f.tunnel?(width*1.65+hall*16)/343:.039;
    this.room.delayTime.setTargetAtTime(delay,time,.12);
    this.bounce.gain.setTargetAtTime(f.tunnel?(.19+.34*hall)*share:0,time,.085);
    this.wet.gain.setTargetAtTime(f.tunnel?(.25+.18*hall)*share:f.wall?.105:0,time,.065);
    const outside=f.tunnel?0:inside;
    this.gain('river',.022*(f.river??0)*outside,.18);
    this.gain('town',.018*(f.town??0)*outside,.28);
    this.gain('train',.084*outside*(1-smoothstep(25,230,f.trainM??Infinity)),.14);
    const bird=this.voices.bird!,call=bird.gain.gain;
    if(cut||!f.birds||!outside||f.rain>.2){
      if(this.nextCall){call.cancelScheduledValues(time);call.setTargetAtTime(0,time,.014);this.nextCall=0;}
    }else if(!this.nextCall)this.nextCall=time+1+this.random()*6;
    else if(time>=this.nextCall){
      const hz=1350+this.random()*650;
      this.frequency('bird',hz,.009);
      (bird.source as OscillatorNode).frequency.setTargetAtTime(hz*1.24,time+.028,.033);
      call.setTargetAtTime(.002*f.birds*outside,time,.016);call.setTargetAtTime(0,time+.075,.035);
      this.nextCall=time+9+this.random()*21;
    }
  }
  /** Lookahead sequencer: notes are placed on the audio clock, so tempo is steady whatever the frame rate. */
  private scheduleMusic(frame:AudioFrame,time:number):void{
    const s=this.settings,dt=this.lastUpdate===null?0:Math.max(0,Math.min(.5,time-this.lastUpdate));this.lastUpdate=time;
    const target=musicIntensityTarget(frame.speedMps,frame.pursuit);this.musicIntensity+=(target-this.musicIntensity)*(1-Math.exp(-dt/4));
    this.musicHeat+=(Math.max(0,Math.min(1,frame.pursuit))-this.musicHeat)*(1-Math.exp(-dt/6));
    if(!this.music||!s.musicEnabled||s.music<=0||s.muted){this.musicNext=0;return;}
    if(this.musicNext<time-.2){this.musicNext=time+.05;if(this.musicStep%STEPS_PER_BAR!==0)this.musicStep+=STEPS_PER_BAR-this.musicStep%STEPS_PER_BAR;this.musicLevel=Math.round(this.musicIntensity);}
    const {stepS}=musicTempo(this.musicHeat);
    while(this.musicNext<time+MUSIC_LOOKAHEAD_S){
      if(this.musicStep%STEPS_PER_BAR===0)this.musicLevel=Math.round(this.musicIntensity);
      for(const event of musicEvents(this.musicStep,this.musicLevel))this.playNote(event,this.musicNext,stepS);
      this.musicStep++;this.musicNext+=stepS;
    }
  }
  private playNote(event:MusicEvent,at:number,stepS:number):void{
    const m=this.music!,v=event.velocity,length=event.steps*stepS,level=this.musicLevel;
    switch(event.voice){
      case 'pad':{
        const pad=m.pads[this.padFlip^=1]!;pad.oscillators.forEach((source,i)=>source.frequency.setValueAtTime(midiHz(event.midi[i%event.midi.length]!),at));
        pad.filter.frequency.setTargetAtTime(700+level*450+this.musicHeat*500,at,.4);
        pad.gain.gain.setTargetAtTime(v*.075,at,.22);pad.gain.gain.setTargetAtTime(0,at+length*.9,.35);break;}
      case 'bass':{
        const hz=midiHz(event.midi[0]!);m.bass.saw.frequency.setTargetAtTime(hz,at,.003);m.bass.sub.frequency.setTargetAtTime(hz,at,.003);
        m.bass.filter.frequency.setTargetAtTime(260+level*160,at,.05);
        m.bass.gain.gain.setTargetAtTime(v*.2,at,.005);m.bass.gain.gain.setTargetAtTime(0,at+length*.82,.04);break;}
      case 'arp':{
        const arp=m.arps[this.arpFlip^=1]!;arp.source.frequency.setValueAtTime(midiHz(event.midi[0]!),at);
        m.arpFilter.frequency.setTargetAtTime(1400+level*500+this.musicHeat*700,at,.3);
        arp.gain.gain.setTargetAtTime(v*.05,at,.003);arp.gain.gain.setTargetAtTime(0,at+.018,.07+.03*(3-level));break;}
      case 'lead':{
        m.lead.source.frequency.setTargetAtTime(midiHz(event.midi[0]!),at,.022);
        m.lead.gain.gain.setTargetAtTime(v*.07,at,.025);m.lead.gain.gain.setTargetAtTime(0,at+length*.88,.07);break;}
      case 'kick':
        m.kick.source.frequency.setValueAtTime(150,at);m.kick.source.frequency.setTargetAtTime(44,at,.028);
        m.kick.gain.gain.setTargetAtTime(v*.42,at,.0015);m.kick.gain.gain.setTargetAtTime(0,at+.01,.1);break;
      case 'snare':
        m.snare.noise.gain.setTargetAtTime(v*.17,at,.001);m.snare.noise.gain.setTargetAtTime(0,at+.006,.055);
        m.snare.tone.frequency.setValueAtTime(210,at);m.snare.tone.frequency.setTargetAtTime(165,at,.03);
        m.snare.toneGain.gain.setTargetAtTime(v*.11,at,.001);m.snare.toneGain.gain.setTargetAtTime(0,at+.004,.04);break;
      case 'hat':
        m.hat.gain.setTargetAtTime(v*.06,at,.0008);m.hat.gain.setTargetAtTime(0,at+.002,.022);break;
    }
  }
  /** Short interface tone. The race start counts with a low beep on 3, 2, 1 and a longer high tone at GO. */
  playUI(kind:'confirm'|'service'|'error'|'countdown'|'go'='confirm'):void{
    if(!this.context||!this.running||this.context.state!=='running'||this.replayImpactTail!==undefined)return;
    const time=this.context.currentTime,voice=this.voices.ui!,start=kind==='countdown'||kind==='go';
    this.frequency('ui',{confirm:650,service:480,error:240,countdown:440,go:880}[kind],.005);
    const level=(this.settings.reducedAudio?.025:.06)*(start?1.6:1),length=kind==='go'?.42:kind==='countdown'?.16:.075;
    voice.gain.gain.cancelScheduledValues(time);voice.gain.gain.setValueAtTime(0,time);voice.gain.gain.linearRampToValueAtTime(level,time+.006);if(start)voice.gain.gain.setValueAtTime(level,time+length*.6);voice.gain.gain.linearRampToValueAtTime(0,time+length);
  }
  /** One-shot collision burst from the physics contact's velocity change (G32.06). */
  private impactUntil=0;private replayImpactTail?:ReturnType<typeof setTimeout>;
  playImpact(deltaVMps:number,side:ImpactSide,cockpit:boolean):boolean{
    if(!this.context||!this.running||this.context.state!=='running'||this.replayImpactTail!==undefined)return false;
    const sound=impactSound(deltaVMps,side,{cockpit,reducedAudio:this.settings.reducedAudio});if(!sound)return false;
    const time=this.context.currentTime,voice=this.voices.impact!,parameter=voice.gain.gain;
    this.impactUntil=time+sound.attackS+sound.decayS;
    voice.filter!.frequency.cancelScheduledValues(time);voice.filter!.frequency.setValueAtTime(sound.lowpassHz,time);voice.filter!.frequency.linearRampToValueAtTime(Math.max(120,sound.lowpassHz*.35),time+sound.decayS);
    parameter.cancelScheduledValues(time);parameter.setValueAtTime(0,time);parameter.linearRampToValueAtTime(sound.gain,time+sound.attackS);parameter.linearRampToValueAtTime(0,time+sound.attackS+sound.decayS);
    return true;
  }
  /** Frame after frame while the car rubs along something: it swells, and dies away a moment after the last. Never over a crash that still sounds. */
  private rub({slideMps,pushMps2}:{slideMps:number;pushMps2:number},cockpit:boolean):void{
    if(!this.context||this.context.currentTime<this.impactUntil)return;
    const sound=scrapeSound(slideMps,pushMps2,{cockpit,reducedAudio:this.settings.reducedAudio});if(!sound)return;
    const time=this.context.currentTime,voice=this.voices.impact!,parameter=voice.gain.gain;
    voice.filter!.frequency.cancelScheduledValues(time);voice.filter!.frequency.setTargetAtTime(sound.lowpassHz,time,.05);
    parameter.cancelScheduledValues(time);parameter.setTargetAtTime(sound.gain,time,.04);parameter.setTargetAtTime(0,time+.12,.09);
  }
  /** Let only a just-played terminal collision finish its bounded envelope.
   * No engine, traffic, ambience, music or previous room echo follows the
   * stopped replay. A seek, exit, unlock or dispose cancels this tail now. */
  async finishReplayImpact():Promise<void>{
    if(this.replayImpactTail!==undefined)return;
    const c=this.context;
    if(!c||!this.running||c.state!=='running'){await this.pause();return;}
    const time=c.currentTime,left=Math.min(.6,Math.max(0,this.impactUntil-time));
    if(left<=0){await this.pause();return;}
    for(const p of [...Object.entries(this.voices).filter(([key])=>key!=='impact').map(([,v])=>v.gain.gain),...this.envelopes,this.intakeDepth.gain,this.bounce.gain,this.wet.gain]){
      p.cancelScheduledValues(time);p.setValueAtTime(0,time);
    }
    this.spatial?.silence();
    const generation=this.generation;
    const timer=setTimeout(()=>{if(this.replayImpactTail!==timer||generation!==this.generation)return;this.replayImpactTail=undefined;void this.pause().catch(error=>console.warn('Replay impact tail pause failed',error));},Math.ceil(left*1000));
    this.replayImpactTail=timer;this.applyVolumes();
  }
  private cancelReplayImpactTail():void{
    if(this.replayImpactTail===undefined)return;
    clearTimeout(this.replayImpactTail);this.replayImpactTail=undefined;this.impactUntil=0;
    const time=this.context?.currentTime,impact=this.voices.impact?.gain.gain;
    if(time!==undefined&&impact){impact.cancelScheduledValues(time);impact.setValueAtTime(0,time);}
  }
  async pause():Promise<void>{
    this.cancelReplayImpactTail();
    const generation=++this.generation;this.wantRunning=false;this.running=false;this.playbackHeld=false;this.lastControl=-1;this.bridge=undefined;this.previousGear=null;this.previousThrottle=0;this.previousTurbo=0;this.slipTime=0;this.stripPhase=0;this.impactUntil=0;this.nextCall=0;this.musicNext=0;this.lastUpdate=null;
    if(!this.context)return;const context=this.context,time=context.currentTime;
    this.master.gain.cancelScheduledValues(time);this.master.gain.setValueAtTime(0,time);
    for(const parameter of [...Object.values(this.voices).map(voice=>voice.gain.gain),...this.envelopes]){parameter.cancelScheduledValues(time);parameter.setValueAtTime(0,time);}
    this.engineMixGain.gain.cancelScheduledValues(time);this.engineMixGain.gain.setValueAtTime(1,time);this.intakeDepth.gain.cancelScheduledValues(time);this.intakeDepth.gain.setValueAtTime(0,time);
    for(const g of [this.bounce,this.wet]){g.gain.cancelScheduledValues(time);g.gain.setValueAtTime(0,time);}
    this.spatial?.silence();await this.suspendDesired(context,generation);
  }
  /** A real post-mix stream for browser waveform evidence; creating it never starts sound. */
  captureStream():MediaStream|null{
    if(!this.context)return null;if(!this.recordDestination){this.recordDestination=this.node(this.context.createMediaStreamDestination());this.compressor.connect(this.recordDestination);}return this.recordDestination.stream;
  }
  get nodeCount():number{return this.nodes.size+(this.spatial?.nodeCount??0);}
  diagnostics(){return{nodes:this.nodeCount,spatialIds:this.spatial?.assignedIds??[],state:this.context?.state??'locked',running:this.running,muted:this.settings.muted,musicLevel:this.musicLevel};}
  private releaseNodes():void{
    this.spatial?.dispose();this.spatial=null;
    for(const source of this.sources){try{source.stop();}catch{/* already stopped */}}
    for(const node of this.nodes)node.disconnect();this.nodes.clear();this.sources.clear();this.voices={};this.buses={};this.noiseBuffer=null;this.music=null;this.envelopes.length=0;this.waves.clear();this.waveKey='';
    for(const track of this.recordDestination?.stream.getTracks()??[])track.stop();this.recordDestination=null;
  }
  async dispose():Promise<void>{
    if(this.disposed)return;this.cancelReplayImpactTail();this.disposed=true;this.generation++;this.wantRunning=false;this.running=false;this.releaseNodes();const context=this.context;this.context=null;if(context&&context.state!=='closed')await context.close();
  }
}
