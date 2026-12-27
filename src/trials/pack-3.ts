// Read once. Keep collision geometry opt-in until the replay loader can select a ruleset.
export const choices = {
  roads: {default:'now', now:'Original profile', a:'Bounded earthworks', b:'Gaussian terrain fit', c:'Relax existing profile',d:'Smooth earthwork fit before projection'},
  ends: {default:'now', now:'Original returns', a:'Extend deck', b:'Solid approach',c:'Extend beyond blocked footing'},
  rivers: {default:'now', now:'Stored levels', a:'Low channel', b:'Connected channels', c:'Fill missing samples'},
  seams:{default:"now",now:"Single surface",a:"Split pavement into lane strips"},
  slopes: {default:'a', now:'Existing plants', a:'Habitat rules', b:'Repeated groves'},
} as const;
export function select(query:string) {
  const args = new URLSearchParams(query).get('try')?.split(',') ?? [];
  const pick = (key:keyof typeof choices) => {
    const v = args.find(s=>s.startsWith(key+':'))?.slice(key.length+1);
    return v && /^[abcd]$/.test(v) && Object.hasOwn(choices[key],v) ? v : choices[key].default;
  };
  return {seams:pick('seams'),roads:pick('roads'),ends:pick('ends'),rivers:pick('rivers'),slopes:pick('slopes')};
}
export const trials = select(globalThis.location?.search ?? '');
