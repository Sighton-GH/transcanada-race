import {radio} from '../trials/pack-5';
export function sirenHz(model:string|undefined,cylinders:number,time:number,phase:number){
 if(radio!=='now'){
  if(model==='aid-fire')return 430+118*Math.sin(time*1.75+phase);
  if(model==='aid-ambulance')return 685+107*Math.tanh(5*Math.sin(time*4.5+phase));
  if(model==='police-interceptor')return 708+156*Math.sin(time*5.3+phase);
  if(model==='police-swat'||model==='police-armoured')return 485+144*Math.sin(time*2+phase);
 }
 return cylinders===2?790+Math.sin(time*3.4+phase)*150:620+Math.sin(time*2.3+phase)*170;
}
export function emergencyTone(model:string,active:boolean){
 return active&&(model.startsWith('police-')||radio!=='now'&&(model==='aid-fire'||model==='aid-ambulance'));
}
// Breath-like bands driven by a descending glottal pulse, without speech samples.
export function loudspeaker(c:AudioContext,bus:GainNode,start:number){
 const pulse=c.createOscillator();pulse.type='sawtooth';
 pulse.frequency.setValueAtTime(143,start);pulse.frequency.linearRampToValueAtTime(96,start+.74);
 for(const band of [620,1360,2420]){
  const f=c.createBiquadFilter(),g=c.createGain();
  f.type='bandpass';f.Q.value=6;g.gain.value=0;
  for(let i=0;i<3;i++){
   const t=start+i*.235;
   f.frequency.setValueAtTime(band*(i===1?1.14:.92),t);
   f.frequency.linearRampToValueAtTime(band*.81,t+.19);
   g.gain.setValueAtTime(.0001,t);g.gain.linearRampToValueAtTime(radio==='b'?.008:.015,t+.033);
   g.gain.exponentialRampToValueAtTime(.0001,t+.2);
  }
  pulse.connect(f).connect(g).connect(bus);
 }
 pulse.start(start);pulse.stop(start+.75);
}
