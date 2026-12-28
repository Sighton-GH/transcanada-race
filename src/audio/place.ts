import type {Surroundings} from './surroundings'

export function canopyHz(kind:string){
 if(/cedar|hemlock|coast/.test(kind))return 530
 if(/pine|fir|spruce|montane/.test(kind))return 1080
 if(/aspen|wood|forest/.test(kind))return 1640
 return 0
}
export const bankPan=(side:number,cockpit:boolean)=>Math.min(1,Math.max(-1,side))*(cockpit?.32:.68)
export const roofPulse=(t:number)=>.62+.22*Math.sin(71.3*t)+.16*Math.sin(43.1*t+Math.sin(9*t))
type Listening=Surroundings & {rain:number;cockpit:boolean;speedMps:number}

// A single low-rate noise source feeds independent resonances. The shortest
// repeat is 73 seconds and the envelopes drift independently of the buffer.
export class RailApproach {
 private armed=false
 private again=0
 step(distance:number,t:number,blocked:boolean){
  if(distance>=430)this.armed=true
  if(distance>245||!this.armed)return false
  this.armed=false
  if(blocked||t<this.again)return false
  this.again=t+65
  return true
 }
 reset(){this.armed=false}
}
export const waterDrop=(rise:number,span:number)=>Math.min(1,Math.abs(rise)/Math.max(.1,span)*22)
export class PlaceSound {
 private readonly approach=new RailApproach()
 private readonly horns:OscillatorNode[]=[]
 private readonly horn:GainNode
 private readonly source:AudioBufferSourceNode
 private readonly filters:BiquadFilterNode[]=[]
 private readonly gains:GainNode[]=[]
 private next=0
 private nextBird=0
 private seed=319
 private readonly call:OscillatorNode
 private readonly bird:GainNode
 private random(){
  this.seed=(Math.imul(1664525,this.seed)+1013904223)>>>0
  return this.seed/4294967296
 }
 private readonly panners:StereoPannerNode[]=[]
 private bank?:StereoPannerNode
 constructor(c:AudioContext,out:AudioNode,private stereo=false){
  const buffer=c.createBuffer(1,12000*73,12000),data=buffer.getChannelData(0)
  let seed=0x710fe3
  for(let i=0;i<data.length;i++){
   seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5
   data[i]=seed/2147483648
  }
  this.source=c.createBufferSource();this.source.buffer=buffer;this.source.loop=true
  for(const hz of stereo?[800,3400,1370,235,110,940]:[800,3400,1370,235,110]){
   const filter=c.createBiquadFilter(),gain=c.createGain()
   filter.type='bandpass';filter.frequency.value=hz;filter.Q.value=hz<300?3:.88
   gain.gain.value=0;this.source.connect(filter);filter.connect(gain)
   if(stereo&&(hz===800||hz===940||hz===3400)){
    const pan=c.createStereoPanner()
    if(hz===3400)this.bank=pan
    pan.pan.value=hz===3400?0:hz===800?-.59:.59
    gain.connect(pan);pan.connect(out);this.panners.push(pan)
   }else gain.connect(out)
   this.filters.push(filter);this.gains.push(gain)
  }
  this.source.start()
  this.horn=c.createGain();this.horn.gain.value=0;this.horn.connect(out)
  for(const hz of [273,348,458]){
   const voice=c.createOscillator()
   voice.type='triangle';voice.frequency.value=hz;voice.connect(this.horn)
   voice.start();this.horns.push(voice)
  }
  this.call=c.createOscillator();this.bird=c.createGain()
  this.bird.gain.value=0;this.call.connect(this.bird);this.bird.connect(out);this.call.start()
 }
 update(f:Listening,t:number,reduced:boolean,cut:boolean){
  if(cut)this.silence(t)
  if(t<this.next)return
  this.next=t+.045
  const open=f.tunnel?(f.gallery?.32:.03):f.underpass?.5:1
  const level=(reduced?.42:1)*(f.cockpit?.54:1)*open
  const birds=f.birds??0
  if(f.tunnel||birds<.01||f.rain>.22){
   if(this.nextBird){this.bird.gain.cancelScheduledValues(t);this.bird.gain.setTargetAtTime(0,t,.015);this.nextBird=0}
  }else if(!this.nextBird)this.nextBird=t+2+this.random()*4
  else if(t>=this.nextBird){
   const throat=(f.canopy??0)>900?2650:1800
   const length=2+Math.floor(this.random()*4)
   let at=t
   for(let i=0;i<length;i++){
    const hz=throat*(.78+this.random()*.53),span=.054+this.random()*.074
    this.call.frequency.setValueAtTime(hz,at)
    this.call.frequency.exponentialRampToValueAtTime(hz*(1.12+.22*this.random()),at+span*.36)
    this.call.frequency.exponentialRampToValueAtTime(hz*.82,at+span)
    this.bird.gain.setTargetAtTime(.0023*level*birds,at,.009)
    this.bird.gain.setTargetAtTime(0,at+span*.68,.013)
    at+=span+.07+this.random()*.12
   }
   this.nextBird=at+9+this.random()*23
  }
  const gust=.63+.24*Math.sin(.63*t+Math.sin(t*.17))+.12*Math.sin(2.87*t)
  const hz=f.canopy??0,wind=Math.min(1,(f.wind??0)/13)
  this.filters[0].frequency.setTargetAtTime(Math.max(80,hz)*(.7+.6*gust),t,.14)
  this.gains[0].gain.setTargetAtTime(hz?level*wind*gust*(this.stereo?.023:.037):0,t,.24)
  if(this.stereo){
   const right=f.canopyRight??0,breeze=.64+.21*Math.sin(t*.53+.63)+.14*Math.sin(t*2.36)
   this.filters[5].frequency.setTargetAtTime(Math.max(80,right)*(.7+.6*breeze),t,.15)
   this.gains[5].gain.setTargetAtTime(right?level*wind*breeze*.023:0,t,.23)
   this.bank?.pan.setTargetAtTime(bankPan(f.riverSide??0,f.cockpit),t,.32)
  }
  this.gains[1].gain.setTargetAtTime(level*(f.river??0)*(.008+.024*(f.drop??0))*(.74+gust*.41),t,.18)
  this.gains[2].gain.setTargetAtTime(f.cockpit?level*f.rain*roofPulse(t)*.062:0,t,.022)
  this.gains[3].gain.setTargetAtTime(level*(f.town??0)*(.012+.008*Math.sin(.91*t)),t,.31)
  if(this.approach.step(f.trainM??Infinity,t,!!f.tunnel)){
   const duration=.56+this.random()*.49,volume=.006*level
   const envelope=this.horn.gain
   envelope.setValueAtTime(0,t)
   envelope.linearRampToValueAtTime(volume,t+.047)
   envelope.exponentialRampToValueAtTime(volume*.75,t+duration)
   envelope.linearRampToValueAtTime(0,t+duration+.092)
   // Distant face beyond the short wall return on the environment bus.
   if(f.wall){
    const echo=t+duration+.21+this.random()*.22
    envelope.linearRampToValueAtTime(0,echo)
    envelope.linearRampToValueAtTime(volume*.24,echo+.09)
    envelope.exponentialRampToValueAtTime(.000001,echo+.73)
    envelope.setValueAtTime(0,echo+.74)
   }
  }
  const train=Math.max(0,1-(f.trainM??400)/340)
  this.gains[4].gain.setTargetAtTime(level*train*(.06+.035*Math.sin(t*13.67)),t,.045)
 }
 silence(t:number){
  this.next=0;this.nextBird=0
  this.approach.reset();this.horn.gain.cancelScheduledValues(t);this.horn.gain.setValueAtTime(0,t)
  this.call.frequency.cancelScheduledValues(t)
  this.bird.gain.cancelScheduledValues(t);this.bird.gain.setValueAtTime(0,t)
  for(const node of this.gains){node.gain.cancelScheduledValues(t);node.gain.setValueAtTime(0,t)}
 }
 dispose(){
  for(const voice of this.horns){voice.stop();voice.disconnect()}
  this.horn.disconnect()
  this.call.stop();this.call.disconnect();this.bird.disconnect()
  this.source.stop();this.source.disconnect()
  for(const node of this.panners)node.disconnect()
  for(const node of this.filters)node.disconnect()
  for(const node of this.gains)node.disconnect()
 }
}
