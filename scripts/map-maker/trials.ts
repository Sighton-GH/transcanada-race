export const trials: Record<string, Record<string, string>> = {
  furniture: { now: 'Mapped only', a: 'Fixed verge', b: 'Alternating lamps and driveways' },
  section: { now: 'Standard offsets', a: 'Dense to 720 m', b: 'Compact cuts and benches' },
  osm: { now: 'Undirected length', b: 'Travel time', a: 'Directed length' },
  coverage: {
    now: 'Fifty metre steps', a: 'Shoulder swaths', b: 'Exact grid intervals', c: 'Grid intervals across the full pavement'
  },
  town: { now: 'Given plots', a: 'Branches', b: 'Contour grid', c: 'Layered town' },
  cross: { now: 'Source streets', a: 'Scored diamond', b: 'Free curves' },
  support: { now: 'No inventory', a: 'Thresholds', b: 'Change costs' },
  ground: {
    now: 'Bilinear', e: 'Shape-preserving cubic', a: 'Branch valleys', b: 'Block erosion', c: 'Slope profiles', d: 'Roadside erosion and branches'
  },
  line: { now: 'Corner cutting', a: 'Spiral arcs', c: 'Force relaxation', b: 'Cost corridor', d: 'One curve solved for the whole road' },
  profile: { now: 'Moving mean', a: 'Dynamic programme', c: 'Turning knots', b: 'Least squares' }
};
// Explicit so adding an experiment cannot change established default output.
export const defaults: Record<string, string> = {
  coverage: 'c', osm: 'a', ground: 'd', line: 'b', profile: 'b', support: 'b',
  cross: 'b', town: 'c', section: 'b', furniture: 'b'
};
export function choices(arg = '') {
  const pick: Record<string, string> = {};
  for (const k in trials)
    pick[k] = arg === 'now' ? 'now' : defaults[k];
  for (const v of arg && arg !== 'now' ? arg.split(',') : []) {
    const [k, t, extra] = v.split(':');
    if (extra != null || !Object.hasOwn(trials, k) || !Object.hasOwn(trials[k], t))
      throw Error('Unknown trial ' + v);
    pick[k] = t;
  }
  return pick;
}
