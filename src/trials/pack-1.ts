// Query format: ?try=grass:b,shadows:c. Overrides are immutable for this drive.
export const choices = {
  reuse: ['camera scratch','presentation buffers','both'],
  recovery: ['three millisecond deadline','retain just two fixed steps after a hitch'],
  garbage: ['reuse frame scratch', 'packed vehicle transforms', '15 Hz telemetry'],
  upload: ['deadline queue', 'worker transfers', 'split colliders'],
  record: ['ordered tile bundles', 'ordered material bundles', 'frozen visibility cache'],
  grass: ['coverage fade', 'speed lead', 'far cards'],
  shadows: ['fade', 'canopy shade', 'both'],
  sharp: ['Babylon TAA', 'full-size motion-compensated resolve', 'adaptive sharpening'],
  auto: ['prepare neighbouring Auto models and loaded shaders'],
  light: ['vertex openness', 'tile grid', 'screen contact'],
  clouds: ['periodic lit clouds'],
  phone: ['top bar', 'inline numbers', 'tap panel'],
  textures: ['Basis with source fallback'],
  low: ['visibility', 'mirror reuse', 'minimap cadence'],
} as const
type Key = keyof typeof choices
type Choice = 'now' | 'a' | 'b' | 'c'
// now preserves the existing path. Experimental paths opt in pending profiling.
export function selectTrials(query: string,touch=false) {
  const result = Object.create(null) as Record<Key, Choice>
  for (const key of Object.keys(choices) as Key[]) result[key] = 'now'
  if(touch)result.phone='b'
  for (const entry of (new URLSearchParams(query).get('try') ?? '').split(',')) {
    const [name, pick, extra] = entry.split(':')
    const key = name as Key
    if (extra !== undefined || !Object.hasOwn(choices, key)) continue
    if (pick === 'now' || (/^[abc]$/.test(pick) && pick.charCodeAt(0)-97 < choices[key].length))
      result[key] = pick as Choice
  }
  return Object.freeze(result)
}
export const trials = selectTrials(typeof location === 'undefined' ? '' : location.search,typeof navigator!=='undefined'&&navigator.maxTouchPoints>0)
