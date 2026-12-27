/**
 * Original procedural vehicle timbre (G32, D44). Pure functions: no Web Audio objects, so the
 * spectra and control curves are unit-testable and shared by the player voice and nearby cars.
 *
 * The engine oscillator runs at the four-stroke cycle frequency (rpm / 120). Harmonic h of that
 * fundamental is engine order h / 2, so a car with N cylinders fires at harmonic N. Building the
 * spectrum on the cycle frequency keeps the firing pulse, its overtones and the lower half-order
 * "lope" of an uneven-firing engine phase-locked to one oscillator. The browser band-limits a
 * PeriodicWave, so the high harmonics fold away cleanly instead of aliasing like a raw sawtooth.
 */
export const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
export const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

export interface HarmonicSpectrum { real: Float32Array; imag: Float32Array }
export type EngineLoad = 'on' | 'off';
const MAX_HARMONIC = 96;

/** Deterministic small pseudo-random sequence so a spectrum is identical on every run. */
function seeded(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}

/**
 * Harmonic amplitudes for a combustion engine with the given cylinder count.
 * On load the firing overtones roll off slowly (bright, pressured exhaust); off load they fall
 * away fast and the half-order lope and low mechanical orders dominate (a softer burble).
 */
export function engineSpectrum(cylinders: number, load: EngineLoad): HarmonicSpectrum {
  const n = clamp(Math.round(Number.isFinite(cylinders) ? cylinders : 4), 1, 16);
  const firing = n;
  const size = Math.min(MAX_HARMONIC, firing * 6) + 1;
  const amplitude = new Float32Array(size);
  const random = seeded(7919 * n + (load === 'on' ? 1 : 2));
  const rolloff = load === 'on' ? 1.05 : 1.9;
  for (let m = 1; m * firing < size; m++) amplitude[m * firing] = 1 / m ** rolloff;
  // Half-order components between firing harmonics: the uneven pulse spacing of real engines.
  const lope = load === 'on' ? .3 : .45;
  for (let m = 1; (m - .5) * firing < size; m++) {
    const h = Math.round((m - .5) * firing);
    if (h >= 1 && h < size) amplitude[h] = Math.max(amplitude[h]!, lope / m ** (rolloff + .2));
  }
  // Low crank and cam orders: a little mechanical irregularity so it never sounds like a pure tone.
  for (let h = 1; h < Math.min(size, firing * 2); h++) {
    if (amplitude[h] === 0) amplitude[h] = (load === 'on' ? .05 : .08) * (.4 + random()) / Math.sqrt(h);
  }
  // Gentle extra roll-off above the third firing harmonic so the top end is never fizzy.
  for (let h = firing * 3; h < size; h++) amplitude[h] = amplitude[h]! * Math.exp(-(h - firing * 3) / (firing * (load === 'on' ? 2.2 : 1.2)));
  const real = new Float32Array(size), imag = new Float32Array(size);
  // Spread the phases so the summed wave has no sharp peak (lower crest factor, no clipping click).
  // Both load layers share one phase set so they add coherently while they crossfade.
  const phases = seeded(104729 * n),arrivals=collector(n);
  for (let h = 1; h < size; h++) {
    // Sum the individual cylinders as complex pressure pulses. Preserve
    // crank noise between strong orders instead of assigning random phase
    // to every exhaust harmonic.
    let x=0,y=0;
    for(let i=0;i<n;i++){
      const angle=-2*Math.PI*h*(i+arrivals[i]!)/n;
      const weight=n===8&&[1,2,4,7].includes(i)?.68:1;
      x+=weight*Math.cos(angle);y+=weight*Math.sin(angle);
    }
    const strength=Math.hypot(x,y)/n;
    const phase=strength>.06?Math.atan2(y,x):phases()*Math.PI*2;
    amplitude[h]=Math.max(amplitude[h]!,strength*.68/(1+h/n)**rolloff);
    real[h] = amplitude[h]! * Math.cos(phase); imag[h] = amplitude[h]! * Math.sin(phase);
  }
  return { real, imag };
}

/** Electric motor: a soft fundamental with odd pole-pass partials, no harsh square edge. */
export function motorSpectrum(): HarmonicSpectrum {
  const amplitude = [0, 1, .22, .34, .05, .14, 0, .06];
  return { real: new Float32Array(amplitude.length), imag: Float32Array.from(amplitude) };
}

/** Engine cycle frequency for the PeriodicWave fundamental (see module comment). */
export function engineCycleHz(rpm: number): number { return clamp(Number.isFinite(rpm) ? rpm : 0, 300, 20000) / 120; }
export function firingHz(rpm: number, cylinders: number): number { return engineCycleHz(rpm) * clamp(Math.round(cylinders) || 4, 1, 16); }

export interface EngineMix { level: number; onLoad: number; offLoad: number; toneHz: number; intake: number; rpmFraction: number }
/**
 * How the engine layers blend for an RPM and load. Loudness grows with both, the throttle
 * crossfades the bright on-load layer against the soft off-load layer, and the low-pass tone
 * opens with load and RPM like an exhaust under pressure.
 */
export function engineMix(rpm: number, redline: number, load: number, cylinders: number): EngineMix {
  const top = Math.max(2000, Number.isFinite(redline) ? redline : 7000);
  const r = Number.isFinite(rpm) ? rpm : 0, rpmFraction = clamp((r - 700) / (top - 700), 0, 1);
  const throttle = clamp(Number.isFinite(load) ? load : 0, 0, 1);
  const onLoad = Math.sqrt(throttle), offLoad = 1 - throttle * .85;
  const fire = firingHz(r, cylinders);
  return {
    level: (.38 + .42 * throttle) * (.5 + .5 * rpmFraction),
    onLoad, offLoad, rpmFraction,
    toneHz: clamp(fire * (2 + 4 * throttle) + 260 + 900 * rpmFraction * throttle, 220, 7000),
    intake: throttle * (.25 + .75 * rpmFraction),
  };
}

export interface TyreMix { squeal: number; scrub: number; pitchHz: number }
/**
 * Tyres stay quiet through normal grip and only sing once the slip passes the grip peak
 * (about 6 to 7 degrees, 0.11 rad). A tyre squeal is tonal, so its pitch rises a little with slip.
 */
export function tyreMix(slip: number, speedMps: number): TyreMix {
  const s = Math.abs(Number.isFinite(slip) ? slip : 0), moving = smoothstep(.5, 4, Math.abs(speedMps));
  const squeal = smoothstep(.09, .3, s) * moving;
  return { squeal, scrub: smoothstep(.05, .22, s) * moving, pitchHz: 820 + 380 * smoothstep(.09, .45, s) };
}

/** Pressure envelopes along one 720 degree cycle. The catalogue gives cylinder
 * count, not headers. Model alternating banks for the sixteen and a cross-plane
 * eight with adjacent firings in the same bank. Arrival times are fractions
 * of a firing interval, including unequal collector paths. */
export function collector(cylinders:number):readonly number[]{
  if(cylinders===8)return [0,.13,.07,.02,.11,.04,.09,.15];
  if(cylinders===16)return [0,.08,.02,.10,.04,.09,.01,.12,.01,.09,.03,.11,.05,.10,.02,.13];
  if(cylinders===6)return [0,.03,.01,.04,.02,.05];
  if(cylinders===2)return [0,.21];
  return Array.from({length:cylinders},(_,i)=>i%2*.055);
}

/** At road speed a light, steady pedal should leave space for tyre noise.
 * Respond quickly to a demand for torque, then let a held note recede. */
export function presence(speed:number,load:number,steady:number):number{
  const moving=smoothstep(3,19,speed),pull=smoothstep(.2,.85,load);
  return (.38*(1-moving)+moving*.026+pull*(.35+.24*moving))*(1-.69*steady*pull);
}
