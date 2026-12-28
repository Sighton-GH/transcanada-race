import {radio} from '../trials/pack-5';
import {loudspeaker} from './response-tones';
import type {CampaignState} from '../race/types';
import type {VehicleState} from '../vehicles';
import {dispatch} from '../ai/dispatch';

// Short, filtered bursts only on changes. The siren bus owns mute, room and volume.
export class ResponseRadio {
 private last='';
 private next=0;
 private flat=false;
 private tick=0;
 update(ctx:AudioContext|null,bus:GainNode|undefined,noise:AudioBuffer|null,c:CampaignState,v:VehicleState){
  if(!ctx||!bus||!noise||ctx.state!=='running')return;
  const t=ctx.currentTime,flat=!!v.damage.flats&&Object.values(v.damage.flats).some(n=>n>0);
  if(flat&&!this.flat)this.burst(ctx,bus,noise,t,180,.095,.16);
  this.flat=flat;
  if(flat&&Math.abs(v.speedMps)>2&&t>=this.tick){
   this.burst(ctx,bus,noise,t,110,.034,.045);
   this.tick=t+Math.max(.055,2.1/Math.abs(v.speedMps));
  }
  if(t<this.next)return;
  this.next=t+.3;
  const text=dispatch(c,v.speedMps).replace(/\d+ m/,'');
  if(text===this.last)return;
  this.last=text;
  if(!text)return;
  if(radio!=='now'&&text.includes('Pull over'))loudspeaker(ctx,bus,t+.18);
  for(let i=0;i<(radio==='b'?4:7);i++)this.burst(ctx,bus,noise,t+i*.115,520+(text.charCodeAt(i)%8)*167,.026,i%3===0?.05:.11);
  for(const hz of [311,391]){
   const o=ctx.createOscillator(),g=ctx.createGain();
   o.type='triangle';o.frequency.value=hz;
   g.gain.setValueAtTime(.001,t);g.gain.linearRampToValueAtTime(.009,t+.035);g.gain.exponentialRampToValueAtTime(.0001,t+.35);
   o.connect(g).connect(bus);o.start(t);o.stop(t+.36);
  }
  this.next=t+3;
 }
 private burst(c:AudioContext,bus:GainNode,noise:AudioBuffer,t:number,hz:number,volume:number,duration:number){
  const s=c.createBufferSource(),f=c.createBiquadFilter(),g=c.createGain();
  s.buffer=noise;f.type='bandpass';f.frequency.setValueAtTime(hz,t);f.frequency.linearRampToValueAtTime(hz*.73,t+duration);
  f.Q.value=2;g.gain.setValueAtTime(.0001,t);g.gain.linearRampToValueAtTime(volume,t+.008);
  g.gain.exponentialRampToValueAtTime(.0001,t+duration);s.connect(f).connect(g).connect(bus);
  s.start(t,t%3,duration);
 }
}
