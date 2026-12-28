// Query format: ?try=light:a. Overrides are immutable for this drive.
export const choices = {
  shore: ['wet rounded stones in the exposed bank strip'],
  joints: ['route bridge expansion strips'],
  verge: ['retain old grass until replacement is ready', 'prime nearby strips during scene warmup and retain replacements'],
  bounce: ['sample mapped terrain albedo and slope at probes'],
  film: ['soft highlight rolloff and lifted toe', 'strong midtone separation'],
  place: ['habitat, roof, river, rail and covered-road acoustics', 'stereo roadside habitats and riverbank direction'],
  studio: ['showroom, elevation profile and camera controls'],
  hud: ['quiet until something changes', 'paint matched instrument strip', 'high contrast instruments'],
  prepare: ['idle material warmup and measured loading', 'idle lower-detail road kit and synthetic wire and concrete layouts'],
  textures: ['predict road direction and speed', 'bounded shared array pages', 'predict in bounded pages and reclaim out-of-view requests'],
  mirrors: ['trim and halve cadence', 'share rear projection', 'rotate independent projections across three frames'],
  water: ['moving shoals and rippled ice margins', 'current breaking over measured shoals'],
  night: ['distribute lamps by cell', 'bake street pools at tile load', 'fade street lighting toward first excluded lamp', 'baked lamp window shared by all lit materials'],
  weather: ['gusts, spray, snow wake, leaves, insects and glass mist'],
  road: ['aggregate, worn paint, drying lines and winter glaze','time-dependent wheel film with gravel margins', 'swept rear axle drying with rainfall recovery'],
  shadows: ['tile canopy shade', 'near depth rays', 'retain alternating stable far shadow layers','height-dependent contact hardening'],
  grass: ['wind combed meadow roughness', 'extend triangular blades', 'staggered lodging','prepare strips early along travel direction'],
  forest: ['two camera angles with relief', 'crossed tapered limbs', 'spiral branch clusters', 'ferns in wet stands and young conifers under pine, spruce and larch'],
  clouds: ['quarter dome march in 16 strips', 'two painted decks', 'slow sky atlas', 'shared projected cloud field for dome and moving shadows'],
  light: ['tile canopy probes and warm bounce', 'slope and albedo bounce', 'directional dome fill','directional sky plus canopy probes'],
} as const
type Key = keyof typeof choices
type Choice = 'now' | 'a' | 'b' | 'c' | 'd'
// now preserves the existing path. Experimental paths opt in pending profiling.
export function selectTrials(query: string) {
  const result = Object.create(null) as Record<Key, Choice>
  for (const key of Object.keys(choices) as Key[]) result[key] = 'now'
  for (const entry of (new URLSearchParams(query).get('try') ?? '').split(',')) {
    const [name, pick, extra] = entry.split(':')
    const key = name as Key
    if (extra !== undefined || !Object.hasOwn(choices, key)) continue
    if (pick === 'now' || (/^[abcd]$/.test(pick) && pick.charCodeAt(0)-97 < choices[key].length))
      result[key] = pick as Choice
  }
  return Object.freeze(result)
}
export const trials = selectTrials(typeof location === 'undefined' ? '' : location.search)
