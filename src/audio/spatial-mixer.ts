import {sirenHz} from './response-tones';
import {radio} from '../trials/pack-5';
import { selectSpatialSources, SPATIAL_VOICE_LIMIT } from './spatial';
import type { SpatialAudioScene, SpatialAudioSource, SpatialMix } from './spatial';
import { engineCycleHz, engineSpectrum } from './timbre';
interface Tone { source: OscillatorNode; gain: GainNode }
interface Noise { source: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode }
interface Slot {
  phase:number; id: string | null; releaseAt: number | null; waveKey: string;
  engine: Tone; rolling: Noise; siren: Tone;
  vehicleFilter: BiquadFilterNode; sirenFilter: BiquadFilterNode;
  vehiclePan: StereoPannerNode; sirenPan: StereoPannerNode;
  rotorModulator: OscillatorNode; rotorDepth: GainNode;
}
export interface SpatialMixerOptions { reducedEffects: boolean; economy?:boolean }
/** Fixed reusable graph. Silent or distant actors do not allocate new Web Audio nodes. */
export class SpatialAudioMixer {
  private readonly nodes = new Set<AudioNode>();
  private readonly sources = new Set<AudioScheduledSourceNode>();
  private readonly slots: Slot[] = [];
  private disposed = false;
  private lastCount=-1;
  private lastTime: number | null = null;
  private readonly waves = new Map<number, PeriodicWave>();
  constructor(private readonly context: AudioContext, private readonly vehicleBus: GainNode, private readonly sirenBus: GainNode, private readonly noiseBuffer: AudioBuffer, economy=false) {
    try{for (let i = 0; i < (economy?4:SPATIAL_VOICE_LIMIT); i++) this.slots.push(this.createSlot(i));}catch(error){this.dispose();throw error;}
  }
  private node<T extends AudioNode>(node:T):T { this.nodes.add(node);return node; }
  private source<T extends AudioScheduledSourceNode>(node:T):T { this.nodes.add(node);this.sources.add(node);return node; }
  private tone(destination:AudioNode,type:OscillatorType,frequency:number):Tone {
    const source=this.source(this.context.createOscillator()),gain=this.node(this.context.createGain());source.type=type;source.frequency.value=frequency;gain.gain.value=0;source.connect(gain);gain.connect(destination);source.start();return{source,gain};
  }
  private createSlot(index:number):Slot {
    const c=this.context,vehicleFilter=this.node(c.createBiquadFilter()),sirenFilter=this.node(c.createBiquadFilter());
    vehicleFilter.type='lowpass';vehicleFilter.frequency.value=15000;vehicleFilter.Q.value=.5;sirenFilter.type='lowpass';sirenFilter.frequency.value=15000;sirenFilter.Q.value=.5;
    const vehiclePan=this.node(c.createStereoPanner()),sirenPan=this.node(c.createStereoPanner());vehicleFilter.connect(vehiclePan);vehiclePan.connect(this.vehicleBus);sirenFilter.connect(sirenPan);sirenPan.connect(this.sirenBus);
    const engine=this.tone(vehicleFilter,'sawtooth',90),siren=this.tone(sirenFilter,'sine',620);
    const source=this.source(c.createBufferSource()),filter=this.node(c.createBiquadFilter()),gain=this.node(c.createGain());source.buffer=this.noiseBuffer;source.loop=true;filter.type='bandpass';filter.frequency.value=1300;filter.Q.value=.6;gain.gain.value=0;source.connect(filter);filter.connect(gain);gain.connect(vehicleFilter);source.start(0,index*.173);
    const rotorModulator=this.source(c.createOscillator()),rotorDepth=this.node(c.createGain());rotorModulator.type='sine';rotorModulator.frequency.value=24;rotorDepth.gain.value=0;rotorModulator.connect(rotorDepth);rotorDepth.connect(gain.gain);rotorModulator.start();
    return{phase:0,id:null,releaseAt:null,waveKey:'',engine,rolling:{source,filter,gain},siren,vehicleFilter,sirenFilter,vehiclePan,sirenPan,rotorModulator,rotorDepth};
  }
  private parameter(parameter:AudioParam,value:number,smoothing=.045):void { parameter.setTargetAtTime(value,this.context.currentTime,smoothing); }
  private clear(slot:Slot,immediate=false):void {
    const now=this.context.currentTime;
    for(const parameter of [slot.engine.gain.gain,slot.rolling.gain.gain,slot.siren.gain.gain,slot.rotorDepth.gain]){
      parameter.cancelScheduledValues(now);
      if(immediate)parameter.setValueAtTime(0,now);else{parameter.setValueAtTime(parameter.value,now);parameter.linearRampToValueAtTime(0,now+.04);}
    }
  }
  update(scene:SpatialAudioScene,options:SpatialMixerOptions):void {
    if(this.disposed)return;
    const now=this.context.currentTime;
    if(scene.cut||(this.lastTime!==null&&(scene.timeS<this.lastTime||scene.timeS-this.lastTime>1)))this.silence();
    // Smooth parameters on the audio clock between 30 Hz position samples.
    const dt=this.lastTime===null?0:scene.timeS-this.lastTime;
    if(dt>0&&dt<.032&&scene.sources.length===this.lastCount)return;
    this.lastCount=scene.sources.length;
    this.lastTime=scene.timeS;
    const limit=options.economy?4:SPATIAL_VOICE_LIMIT;
    while(this.slots.length<limit)this.slots.push(this.createSlot(this.slots.length));
    const selected=selectSpatialSources(scene,new Set(this.slots.flatMap(slot=>slot.id?[slot.id]:[])),limit),selectedIds=new Set(selected.map(item=>item.source.id));
    for(const slot of this.slots){
      if(slot.releaseAt!==null&&now>=slot.releaseAt){slot.id=null;slot.releaseAt=null;}
      if(slot.id&&!selectedIds.has(slot.id)&&slot.releaseAt===null){this.clear(slot);slot.releaseAt=now+.05;}
    }
    for(const {source,mix}of selected){
      let slot=this.slots.find(item=>item.id===source.id);
      if(!slot){slot=this.slots.find(item=>item.id===null);if(!slot)continue;slot.id=source.id;slot.phase=[...source.id].reduce((sum,char)=>sum+char.charCodeAt(0),0)*.13;slot.releaseAt=null;this.clear(slot,true);}
      if(slot.releaseAt!==null){slot.releaseAt=null;for(const parameter of [slot.engine.gain.gain,slot.rolling.gain.gain,slot.siren.gain.gain,slot.rotorDepth.gain])parameter.cancelScheduledValues(now);}
      this.apply(slot,source,mix,scene.timeS,options,1/Math.sqrt(Math.max(1,selected.length/2)),scene.listener.cockpit);
    }
  }
  private apply(slot:Slot,source:SpatialAudioSource,mix:SpatialMix,timeS:number,options:SpatialMixerOptions,crowd:number,cockpit:boolean):void {
    const smooth=options.reducedEffects?.14:.045,attenuation=mix.attenuation*crowd;
    const cutoff=Math.min(mix.lowpassHz,cockpit?2200:15000);
    this.parameter(slot.vehiclePan.pan,mix.pan,.08);this.parameter(slot.sirenPan.pan,mix.pan,.08);this.parameter(slot.sirenFilter.frequency,cutoff,.1);if(source.kind==='helicopter')this.parameter(slot.vehicleFilter.frequency,cutoff,.1);
    if(source.kind==='helicopter'){
      const bladePass=Math.max(2,source.rotorSpeedRadS/(2*Math.PI)*4);
      slot.engine.source.type='triangle';slot.waveKey='';this.parameter(slot.engine.source.frequency,bladePass*2*mix.doppler,.08);this.parameter(slot.engine.gain.gain,.075*attenuation,smooth);
      slot.rolling.filter.type='lowpass';this.parameter(slot.rolling.source.playbackRate,mix.doppler,.08);this.parameter(slot.rolling.filter.frequency,310*mix.doppler,.1);this.parameter(slot.rolling.gain.gain,.11*attenuation,smooth);
      this.parameter(slot.rotorModulator.frequency,bladePass*mix.doppler,.08);this.parameter(slot.rotorDepth.gain,.045*attenuation*(options.reducedEffects?.25:1),smooth);this.parameter(slot.siren.gain.gain,0,smooth);
    }else{
      const load=.22+source.load*.78;
      // Same band-limited engine spectrum as the player (src/audio/timbre.ts), never a raw sawtooth buzz.
      const waveKey=source.electric?'motor':`engine-${Math.max(1,Math.min(16,source.cylinders||4))}`;
      if(slot.waveKey!==waveKey){slot.waveKey=waveKey;if(source.electric)slot.engine.source.type='sine';else slot.engine.source.setPeriodicWave(this.engineWave(Math.max(1,Math.min(16,source.cylinders||4))));}
      const drift=1+.004*Math.sin(timeS*2.9+slot.phase)+.002*Math.sin(timeS*5.3-slot.phase);
      const pitch=(source.electric?110+source.rpm*.046:engineCycleHz(source.rpm))*drift;
      this.parameter(slot.vehicleFilter.frequency,Math.min(cutoff,source.electric?6000:700+source.rpm*.45*(.6+.4*load)),.1);
      this.parameter(slot.engine.source.frequency,Math.min(12000,pitch*mix.doppler),.035);this.parameter(slot.engine.gain.gain,(source.electric?.009:.036)*load*attenuation,smooth);
      slot.rolling.filter.type='bandpass';this.parameter(slot.rolling.filter.frequency,(550+Math.min(1,Math.abs(source.tyreSlip))*2200)*mix.doppler,.06);
      const speed=Math.hypot(source.velocity.x,source.velocity.z),slip=Math.min(1,Math.abs(source.tyreSlip));
      this.parameter(slot.rolling.gain.gain,attenuation*(Math.min(1,speed/35)*.056+slip*(options.reducedEffects?.04:.10)),smooth);this.parameter(slot.rolling.source.playbackRate,mix.doppler,.08);this.parameter(slot.rotorDepth.gain,0,smooth);
      const identityPhase=slot.phase;
      // A motorcycle's siren is higher and quicker than a car's, so the two can be told apart by ear.
      this.parameter(slot.siren.source.frequency,sirenHz(source.model,source.cylinders,timeS,identityPhase)*mix.doppler,.055);
      this.parameter(slot.siren.gain.gain,source.siren?(radio==="b"?.026:.039)*mix.attenuation*(options.reducedEffects?.45:1):0,options.reducedEffects?.2:.08);
    }
  }
  private engineWave(cylinders:number):PeriodicWave {
    let wave=this.waves.get(cylinders);if(!wave){const {real,imag}=engineSpectrum(cylinders,'on');wave=this.context.createPeriodicWave(real,imag);this.waves.set(cylinders,wave);}return wave;
  }
  silence():void { for(const slot of this.slots){this.clear(slot,true);slot.id=null;slot.releaseAt=null;}this.lastTime=null; }
  get nodeCount():number{return this.nodes.size;}
  get assignedIds():readonly string[]{return this.slots.flatMap(slot=>slot.id?[slot.id]:[]);}
  dispose():void {
    if(this.disposed)return;this.disposed=true;this.silence();
    for(const source of this.sources){try{source.stop();}catch{/* already stopped */}}
    for(const node of this.nodes)node.disconnect();this.nodes.clear();this.sources.clear();
  }
}
