import type {Settings} from '../app/settings';
export interface AudioFrame {speedMps:number;rpm:number;redline:number;throttle:number;slip:number;nitro:boolean;electric:boolean;cylinders:number;turbo:number;gear:number;rain:number;pursuit:number;cockpit:boolean;tunnel:boolean;}
type Voice={source:OscillatorNode|AudioBufferSourceNode;gain:GainNode;filter?:BiquadFilterNode};
/** Original procedural synthesis. No remote samples, copyrighted music or real police recordings. */
export class GameAudio {
  context:AudioContext|null=null; private master!:GainNode;private compressor!:DynamicsCompressorNode;
  private voices:Record<string,Voice>={};private settings:Settings;private previousGear=0;private musicStep=0;private nextBeat=0;private running=false;
  private recordDestination:MediaStreamAudioDestinationNode|null=null;
  constructor(settings:Settings){this.settings=settings;}
  async unlock():Promise<void>{
    if(!this.context){
      this.context=new AudioContext();const c=this.context;this.master=c.createGain();this.compressor=c.createDynamicsCompressor();
      this.compressor.threshold.value=-15;this.compressor.knee.value=12;this.compressor.ratio.value=6;this.compressor.attack.value=0.004;this.compressor.release.value=0.16;
      this.master.connect(this.compressor);this.compressor.connect(c.destination);
      this.osc('engine','sawtooth',90);this.osc('harmonic','triangle',180);this.osc('electric','sine',600);this.osc('turbo','sine',1600);
      this.noise('wind','lowpass',500);this.noise('road','bandpass',260);this.noise('tyres','bandpass',1800);this.noise('rain','lowpass',2500);this.noise('boost','highpass',2800);
      this.osc('siren','sine',500);this.noise('rotor','lowpass',140);this.osc('bass','triangle',55);this.osc('pad','sine',220);this.osc('arp','sine',440);
      this.updateSettings(this.settings);
    }
    await this.context.resume();this.running=true;this.nextBeat=this.context.currentTime;
  }
  private osc(name:string,type:OscillatorType,hz:number){const c=this.context!;const o=c.createOscillator(),g=c.createGain();o.type=type;o.frequency.value=hz;g.gain.value=0;o.connect(g);g.connect(this.master);o.start();this.voices[name]={source:o,gain:g};}
  private noise(name:string,type:BiquadFilterType,hz:number){const c=this.context!,b=c.createBuffer(1,c.sampleRate*2,c.sampleRate),a=b.getChannelData(0);let seed=7021;for(let i=0;i<a.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;a[i]=seed/2147483648-1;}
    const o=c.createBufferSource(),f=c.createBiquadFilter(),g=c.createGain();o.buffer=b;o.loop=true;f.type=type;f.frequency.value=hz;f.Q.value=0.5;g.gain.value=0;o.connect(f);f.connect(g);g.connect(this.master);o.start();this.voices[name]={source:o,gain:g,filter:f};}
  updateSettings(settings:Settings){this.settings=settings;if(this.context)this.master.gain.setTargetAtTime(settings.master,this.context.currentTime,0.06);}
  private gain(name:string,value:number,time=0.06){const v=this.voices[name];if(v&&this.context)v.gain.gain.setTargetAtTime(Math.max(0,Math.min(0.6,value)),this.context.currentTime,time);}
  private frequency(name:string,value:number,time=0.035){const source=this.voices[name]?.source;if(source instanceof OscillatorNode&&this.context)source.frequency.setTargetAtTime(Math.max(20,Math.min(12000,value)),this.context.currentTime,time);}
  update(f:AudioFrame){
    if(!this.context||!this.running||this.context.state!=='running')return;
    const c=this.context,t=c.currentTime,s=this.settings,inside=f.cockpit?0.55:1,speed=Math.min(1.5,Math.abs(f.speedMps)/90);
    const rpm=Math.max(500,f.rpm),load=0.25+Math.max(0,f.throttle)*0.75;
    this.frequency('engine',rpm/60*Math.max(2,f.cylinders/2));this.frequency('harmonic',rpm/60*2);
    this.gain('engine',f.electric?0:s.engine*0.1*load*inside);this.gain('harmonic',f.electric?0:s.engine*0.06*inside);
    this.frequency('electric',140+rpm*0.085);this.gain('electric',f.electric?s.engine*0.08*load*inside:0);
    this.frequency('turbo',1100+f.turbo*2200);this.gain('turbo',f.electric?0:f.turbo*s.engine*0.028);
    this.gain('wind',Math.pow(speed,1.55)*s.environment*0.18*inside);this.voices.wind!.filter!.frequency.setTargetAtTime(180+speed*1400,t,0.08);
    this.gain('road',speed*s.environment*0.10);this.gain('tyres',Math.min(1,Math.abs(f.slip))*s.engine*0.16);
    this.gain('rain',f.rain*s.environment*0.12*inside);this.gain('boost',f.nitro?s.engine*0.05:0);
    this.frequency('siren',650+Math.sin(t*3.1)*230);this.gain('siren',f.pursuit>0.2?s.siren*Math.min(0.11,f.pursuit*0.1):0);
    this.gain('rotor',f.pursuit>0.7?s.environment*(0.065+Math.sin(t*29)*0.025):0);
    if(f.gear!==this.previousGear){this.previousGear=f.gear;const g=this.voices.road!.gain.gain;g.setValueAtTime(0.1*s.engine,t);g.setTargetAtTime(speed*s.environment*0.1,t+0.035,0.02);}
    // An original 16-bar generative harmonic sequence; tempo follows game intensity.
    const chordRoots=[48,44,51,46],root=chordRoots[Math.floor(this.musicStep/16)%4]!,notes=[0,7,12,15,7,19,12,7];
    if(t>=this.nextBeat){this.musicStep++;this.nextBeat=t+60/(102+f.pursuit*24)/2;const hz=(m:number)=>440*2**((m-69)/12);this.frequency('bass',hz(root-12),0.08);this.frequency('pad',hz(root+7),0.15);this.frequency('arp',hz(root+notes[this.musicStep%notes.length]!),0.025);}
    const music=s.musicEnabled?s.music:0;
    this.gain('bass',music*0.18);this.gain('pad',music*0.07);this.gain('arp',music*(0.035+speed*0.025)*(0.55+0.45*Math.sin((t-this.nextBeat)*12)**2));
    if(f.tunnel)this.voices.road!.filter!.Q.setTargetAtTime(2.5,t,0.1);else this.voices.road!.filter!.Q.setTargetAtTime(0.5,t,0.1);
  }
  async pause(){this.running=false;if(this.context?.state==='running')await this.context.suspend();}
  /** A real browser audio capture for development evidence, not a replacement soundtrack. */
  captureStream():MediaStream|null {if(!this.context)return null;if(!this.recordDestination){this.recordDestination=this.context.createMediaStreamDestination();this.compressor.connect(this.recordDestination);}return this.recordDestination.stream;}
  get nodeCount(){return Object.keys(this.voices).length;}
  async dispose(){this.running=false;for(const v of Object.values(this.voices)){try{v.source.stop();}catch{/* already stopped */}v.source.disconnect();v.gain.disconnect();v.filter?.disconnect();}this.voices={};await this.context?.close();this.context=null;}
}
