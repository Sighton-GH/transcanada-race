/**
 * Pack 6 is decided: what won is the game's one way. Only the driving display is still a choice, since page styling cannot be
 * drawn where the pictures for the other choices were made. `?try=hud:a` or `?try=hud:b`; the choice holds for the visit.
 */
export const choices = {
  hud: ['quiet until something changes', 'instrument strip in the colour of the car'],
} as const
type Key = keyof typeof choices
type Choice = 'now' | 'a' | 'b'
export function selectTrials(query: string) {
  const result = Object.create(null) as Record<Key, Choice>
  for (const key of Object.keys(choices) as Key[]) result[key] = 'now'
  for (const entry of (new URLSearchParams(query).get('try') ?? '').split(',')) {
    const [name, pick, extra] = entry.split(':')
    const key = name as Key
    if (extra !== undefined || !Object.hasOwn(choices, key)) continue
    if (pick === 'now' || (/^[ab]$/.test(pick) && pick.charCodeAt(0)-97 < choices[key].length))
      result[key] = pick as Choice
  }
  return Object.freeze(result)
}
export const trials = selectTrials(typeof location === 'undefined' ? '' : location.search)
