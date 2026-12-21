import {describe,expect,it} from 'vitest';
import {engineCycleHz,engineMix,engineSpectrum,firingHz,tyreMix} from '../src/audio/timbre';
import {MAX_LEVEL,musicEvents,musicIntensityTarget,musicTempo,PHRASE_BARS,STEPS_PER_BAR} from '../src/audio/music';
const magnitude=(cylinders:number,load:'on'|'off')=>{const {real,imag}=engineSpectrum(cylinders,load);return Array.from(real,(r,h)=>Math.hypot(r,imag[h]!));};
describe('procedural engine and tyre timbre (pure spectra and control curves, not listening evidence)',()=>{
 it('puts the strongest partial on the firing order for every cylinder count and has no DC',()=>{
  for(const cylinders of [1,3,4,6,8,10,12,16]){const a=magnitude(cylinders,'on');expect(a[0]).toBe(0);expect(a.indexOf(Math.max(...a))).toBe(cylinders);expect(a.every(Number.isFinite)).toBe(true);expect(a.length).toBeLessThanOrEqual(97);}
 });
 it('makes the off-load layer duller than the on-load layer',()=>{
  const centroid=(a:number[])=>a.reduce((sum,v,h)=>sum+v*v*h,0)/a.reduce((sum,v)=>sum+v*v,0);
  for(const cylinders of [4,8,12])expect(centroid(magnitude(cylinders,'off'))).toBeLessThan(centroid(magnitude(cylinders,'on')));
 });
 it('is deterministic',()=>{expect(engineSpectrum(8,'on')).toEqual(engineSpectrum(8,'on'));});
 it('maps RPM to the four-stroke cycle and firing frequencies',()=>{expect(engineCycleHz(6000)).toBe(50);expect(firingHz(6000,8)).toBe(400);expect(engineCycleHz(Number.NaN)).toBe(2.5);});
 it('gets louder and brighter with load and RPM and stays bounded',()=>{
  const idle=engineMix(850,8200,0,8),cruise=engineMix(3400,8200,.25,8),flat=engineMix(8000,8200,1,8);
  expect(idle.level).toBeLessThan(cruise.level);expect(cruise.level).toBeLessThan(flat.level);expect(idle.toneHz).toBeLessThan(flat.toneHz);
  expect(flat.onLoad).toBeGreaterThan(flat.offLoad);expect(idle.offLoad).toBeGreaterThan(idle.onLoad);
  for(const m of [idle,cruise,flat,engineMix(Number.NaN,Number.NaN,Number.NaN,8)])for(const v of Object.values(m)){expect(Number.isFinite(v)).toBe(true);expect(v).toBeGreaterThanOrEqual(0);expect(v).toBeLessThanOrEqual(7000);}
 });
 it('keeps tyres silent through normal grip and squeals only past the grip peak while moving',()=>{
  expect(tyreMix(.05,30).squeal).toBe(0);expect(tyreMix(.3,30).squeal).toBe(1);expect(tyreMix(.3,0).squeal).toBe(0);
  expect(tyreMix(.4,30).pitchHz).toBeGreaterThan(tyreMix(.12,30).pitchHz);expect(tyreMix(Number.NaN,30).squeal).toBe(0);
 });
});
describe('original adaptive soundtrack arrangement',()=>{
 const phrase=(level:number)=>Array.from({length:STEPS_PER_BAR*PHRASE_BARS},(_,step)=>musicEvents(step,level)).flat();
 const voices=(level:number)=>new Set(phrase(level).map(event=>event.voice));
 it('adds layers as the intensity rises',()=>{
  expect([...voices(0)].sort()).toEqual(['arp','bass','pad']);
  expect([...voices(1)].sort()).toEqual(['arp','bass','hat','kick','pad']);
  expect(voices(2).has('snare')).toBe(true);expect(voices(MAX_LEVEL).has('lead')).toBe(true);
  expect(phrase(2).filter(e=>e.voice==='arp').length).toBe(2*phrase(1).filter(e=>e.voice==='arp').length);
 });
 it('brings the lead in on alternate phrases at level 2',()=>{
  const lead=(start:number)=>Array.from({length:STEPS_PER_BAR*PHRASE_BARS},(_,i)=>musicEvents(start+i,2)).flat().some(e=>e.voice==='lead');
  expect(lead(0)).toBe(false);expect(lead(STEPS_PER_BAR*PHRASE_BARS)).toBe(true);
 });
 it('starts a pad chord on every downbeat and keeps notes in a playable range',()=>{
  for(let bar=0;bar<PHRASE_BARS;bar++)expect(musicEvents(bar*STEPS_PER_BAR,0).some(e=>e.voice==='pad'&&e.midi.length===3)).toBe(true);
  for(const event of phrase(MAX_LEVEL)){for(const midi of event.midi){expect(midi).toBeGreaterThanOrEqual(24);expect(midi).toBeLessThanOrEqual(84);}expect(event.velocity).toBeGreaterThan(0);expect(event.velocity).toBeLessThanOrEqual(1);expect(event.steps).toBeGreaterThan(0);}
 });
 it('follows speed and pursuit for intensity and tempo, within bounds',()=>{
  expect(Math.round(musicIntensityTarget(0,0))).toBe(0);expect(Math.round(musicIntensityTarget(28,0))).toBe(1);expect(Math.round(musicIntensityTarget(45,0))).toBe(2);expect(musicIntensityTarget(90,1)).toBe(MAX_LEVEL);
  expect(musicIntensityTarget(Number.NaN,Number.NaN)).toBeGreaterThanOrEqual(0);
  expect(musicTempo(0).bpm).toBe(116);expect(musicTempo(1).bpm).toBe(126);expect(musicTempo(5).bpm).toBe(126);expect(musicTempo(0).stepS).toBeCloseTo(60/116/4);
 });
});
