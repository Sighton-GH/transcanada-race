import type {Surroundings} from './surroundings'

export function canopyHz(kind:string){
 if(/cedar|hemlock|coast/.test(kind))return 530
 if(/pine|fir|spruce|montane/.test(kind))return 1080
 if(/aspen|wood|forest/.test(kind))return 1640
 return 0
}
export const roofPulse=(t:number)=>.62+.22*Math.sin(71.3*t)+.16*Math.sin(43.1*t+Math.sin(9*t))
type Listening=Surroundings & {rain:number;cockpit:boolean;speedMps:number}

// A single low-rate noise source feeds independent resonances. The shortest
// repeat is 73 seconds and the envelopes drift independently of the buffer.
export class PlaceSound {
 private readonly source:AudioBufferSourceNode
 private readonly filters:BiquadFilterNode[]=[]
 private readonly gains:GainNode[]=[]
 private next=0
 constructor(c:AudioContext,out:AudioNode){
  const buffer=c.createBuffer(1,12000*73,12000),data=buffer.getChannelData(0)
  let seed=0x710fe3
  for(let i=0;i<data.length;i++){
   seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5
   data[i]=seed/2147483648
  }
  this.source=c.createBufferSource();this.source.buffer=buffer;this.source.loop=true
  for(const hz of [800,3400,1370,235,110]){
   const filter=c.createBiquadFilter(),gain=c.createGain()
   filter.type='bandpass';filter.frequency.value=hz;filter.Q.value=hz<300?3:.88
   gain.gain.value=0;this.source.connect(filter);filter.connect(gain);gain.connect(out)
   this.filters.push(filter);this.gains.push(gain)
  }
  this.source.start()
 }
 update(f:Listening,t:number,reduced:boolean,cut:boolean){
  if(cut)this.silence(t)
  if(t<this.next)return
  this.next=t+.045
  const open=f.tunnel?(f.gallery?.32:.03):f.underpass?.5:1
  const level=(reduced?.42:1)*(f.cockpit?.54:1)*open
  const gust=.63+.24*Math.sin(.63*t+Math.sin(t*.17))+.12*Math.sin(2.87*t)
  const hz=f.canopy??0,wind=Math.min(1,(f.wind??0)/13)
  this.filters[0].frequency.setTargetAtTime(Math.max(80,hz)*(.7+.6*gust),t,.14)
  this.gains[0].gain.setTargetAtTime(hz?level*wind*gust*.037:0,t,.24)
  this.gains[1].gain.setTargetAtTime(level*(f.river??0)*(.008+.024*(f.drop??0))*(.74+gust*.41),t,.18)
  this.gains[2].gain.setTargetAtTime(f.cockpit?level*f.rain*roofPulse(t)*.062:0,t,.022)
  this.gains[3].gain.setTargetAtTime(level*(f.town??0)*(.012+.008*Math.sin(.91*t)),t,.31)
  const train=Math.max(0,1-(f.trainM??400)/340)
  this.gains[4].gain.setTargetAtTime(level*train*(.06+.035*Math.sin(t*13.67)),t,.045)
 }
 silence(t:number){
  this.next=0
  for(const node of this.gains){node.gain.cancelScheduledValues(t);node.gain.setValueAtTime(0,t)}
 }
 dispose(){
  this.source.stop();this.source.disconnect()
  for(const node of this.filters)node.disconnect()
  for(const node of this.gains)node.disconnect()
 }
}
