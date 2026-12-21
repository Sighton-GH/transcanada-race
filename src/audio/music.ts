/**
 * Original adaptive racing soundtrack (D36, G32). Composition and arrangement data written for
 * this repository; no melody, chord chart or recording is copied from existing music.
 *
 * "Coast Range" is in D minor at about 116 BPM. It loops an eight-bar phrase; the arrangement
 * thickens in four layers as the race gets faster and a pursuit heats up:
 *   0  standing or slow: pad chords, a soft eighth-note arpeggio and long bass notes
 *   1  cruising: kick and off-beat hats, pulsing eighth-note bass
 *   2  fast: snare backbeat, sixteenth arpeggio, four-on-the-floor kick
 *   3  flat out or chased: the lead melody joins (it also returns at level 2 on alternate phrases)
 * Pure data and scheduling decisions only; src/audio/engine.ts plays the events on a fixed
 * voice pool with envelopes.
 */
export type MusicVoice = 'bass' | 'pad' | 'arp' | 'lead' | 'kick' | 'snare' | 'hat';
export interface MusicEvent { voice: MusicVoice; midi: readonly number[]; velocity: number; steps: number }
export const STEPS_PER_BAR = 16;
export const PHRASE_BARS = 8;
export const MAX_LEVEL = 3;

interface Chord { root: number; pad: readonly number[]; arp: readonly number[] }
// MIDI numbers. Pad voicings sit around middle C; arpeggios climb over two octaves.
const CHORDS: readonly Chord[] = [
  { root: 38, pad: [62, 65, 69], arp: [62, 65, 69, 76, 74, 69] },       // Dm(add9)
  { root: 34, pad: [62, 65, 69], arp: [58, 62, 65, 69, 70, 65] },       // Bbmaj7
  { root: 33, pad: [60, 65, 69], arp: [57, 60, 65, 69, 72, 69] },       // F/A
  { root: 36, pad: [60, 62, 67], arp: [60, 62, 67, 72, 74, 67] },       // Csus2
  { root: 38, pad: [62, 65, 69], arp: [62, 65, 69, 74, 72, 69] },       // Dm
  { root: 31, pad: [62, 65, 70], arp: [55, 58, 62, 65, 70, 65] },       // Gm7
  { root: 34, pad: [62, 65, 69], arp: [58, 62, 65, 70, 69, 65] },       // Bbmaj7
  { root: 33, pad: [62, 64, 67], arp: [57, 62, 64, 67, 69, 64] },       // A7sus4
];
// Lead melody, one entry per bar: [step, midi, length in steps].
const LEAD: readonly (readonly (readonly [number, number, number])[])[] = [
  [[0, 69, 6], [6, 72, 2], [8, 74, 4], [12, 76, 4]],
  [[0, 77, 6], [6, 76, 2], [8, 74, 6], [14, 72, 2]],
  [[0, 69, 8], [8, 72, 4], [12, 77, 4]],
  [[0, 76, 6], [6, 74, 2], [8, 72, 4], [12, 67, 4]],
  [[0, 69, 4], [4, 74, 4], [8, 77, 4], [12, 76, 2], [14, 74, 2]],
  [[0, 74, 6], [6, 70, 2], [8, 67, 4], [12, 70, 4]],
  [[0, 69, 6], [6, 70, 2], [8, 72, 4], [12, 74, 4]],
  [[0, 76, 8], [8, 73, 4], [12, 69, 4]],
];
// Bass pattern offsets from the chord root over one bar of sixteenths (null = rest).
const BASS_PULSE: readonly (number | null)[] = [0, null, 0, null, 12, null, 0, null, 0, null, 0, null, 7, null, 12, null];
const BASS_DRIVE: readonly (number | null)[] = [0, 0, 12, 0, 0, 12, 0, 7, 0, 0, 12, 0, 7, 0, 12, 10];

export interface MusicTempo { bpm: number; stepS: number }
/** Tempo rises a little with pursuit heat; it never jumps, because heat itself is smoothed. */
export function musicTempo(pursuit: number): MusicTempo {
  const bpm = 116 + 10 * Math.min(1, Math.max(0, Number.isFinite(pursuit) ? pursuit : 0));
  return { bpm, stepS: 60 / bpm / 4 };
}

/** Target arrangement intensity 0..3 from road speed and pursuit heat. */
export function musicIntensityTarget(speedMps: number, pursuit: number): number {
  const kmh = Math.abs(Number.isFinite(speedMps) ? speedMps : 0) * 3.6, heat = Math.min(1, Math.max(0, Number.isFinite(pursuit) ? pursuit : 0));
  return Math.min(MAX_LEVEL, .35 + kmh / 150 * 1.25 + heat * 1.6);
}

/** Notes that start on a given sixteenth step. `level` is fixed for a bar so layers enter on the downbeat. */
export function musicEvents(step: number, level: number): MusicEvent[] {
  const s = ((Math.floor(step) % STEPS_PER_BAR) + STEPS_PER_BAR) % STEPS_PER_BAR;
  const bar = Math.floor(step / STEPS_PER_BAR), barInPhrase = ((bar % PHRASE_BARS) + PHRASE_BARS) % PHRASE_BARS, phrase = Math.floor(bar / PHRASE_BARS);
  const chord = CHORDS[barInPhrase]!, l = Math.max(0, Math.min(MAX_LEVEL, Math.round(level)));
  const events: MusicEvent[] = [];
  if (s === 0) events.push({ voice: 'pad', midi: chord.pad, velocity: .55 + .1 * l, steps: STEPS_PER_BAR });
  // Bass: whole-bar roots when calm, then a pulse, then a driving line.
  if (l === 0) { if (s === 0 || s === 8) events.push({ voice: 'bass', midi: [chord.root], velocity: .6, steps: 7 }); }
  else {
    const pattern = l >= 2 ? BASS_DRIVE : BASS_PULSE, offset = pattern[s];
    if (offset !== null && offset !== undefined) events.push({ voice: 'bass', midi: [chord.root + offset], velocity: (s % 4 === 0 ? .8 : .62) + .05 * l, steps: l >= 2 ? 1 : 2 });
  }
  // Arpeggio: eighths, then sixteenths from level 2.
  const arpEvery = l >= 2 ? 1 : 2;
  if (s % arpEvery === 0) {
    const index = Math.floor(s / arpEvery) % chord.arp.length;
    events.push({ voice: 'arp', midi: [chord.arp[index]!], velocity: (l === 0 ? .4 : .5) * (s % 4 === 0 ? 1 : .78), steps: arpEvery });
  }
  // Drums.
  if (l >= 1) {
    if (s === 0 || s === 8 || (l >= 2 && (s === 4 || s === 12)) || (l === 1 && s === 10 && barInPhrase % 2 === 1)) events.push({ voice: 'kick', midi: [], velocity: s === 0 ? 1 : .85, steps: 1 });
    if (l >= 2 ? true : s % 4 === 2) events.push({ voice: 'hat', midi: [], velocity: s % 4 === 2 ? .7 : s % 2 === 0 ? .35 : .22, steps: 1 });
  }
  if (l >= 2) {
    if (s === 4 || s === 12) events.push({ voice: 'snare', midi: [], velocity: 1, steps: 1 });
    else if (barInPhrase === PHRASE_BARS - 1 && s >= 13) events.push({ voice: 'snare', midi: [], velocity: .45 + .15 * (s - 13), steps: 1 });
  }
  // Lead melody: always at level 3, and on alternate phrases at level 2.
  if (l >= 3 || (l === 2 && phrase % 2 === 1)) {
    for (const [at, midi, length] of LEAD[barInPhrase]!) if (at === s) events.push({ voice: 'lead', midi: [midi], velocity: .75, steps: length });
  }
  return events;
}

export const midiHz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
