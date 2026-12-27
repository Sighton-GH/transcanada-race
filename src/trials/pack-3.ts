// Replay playback interpolates recorded transforms without advancing physics.
export const choices = {
  towns:{default:'a',now:'Generic town treatments',a:'Local town profiles',b:'Core and highway frontage gradients'},
  lots:{default:'b',now:'Short building banks',a:'Wide commercial pads',b:'Grade mapped lots to four percent'},
  roads: {default:'g', now:'Original profile', a:'Bounded earthworks', b:'Gaussian terrain fit', c:'Relax existing profile',d:'Smooth earthwork fit before projection',e:'Fit between clearance limits',f:'Propagate grade limits from both ends before fitting',g:'Best ride between fixed heights: no road dropped or made worse'},
  ends: {default:'c', now:'Original returns', a:'Extend deck', b:'Solid approach',c:'Extend beyond blocked footing',d:'Sweep between stations for skew crossings'},
  rivers: {default:'b', now:'Stored levels', a:'Low channel', b:'Connected channels', c:'Fill missing samples',d:'Pool uphill runs before joining rivers'},
  seams:{default:"a",now:"Single surface",a:"Split pavement into lane strips",b:"Centre texture on each lane through tapers"},
  slopes: {default:'a', now:'Existing plants', a:'Habitat rules', b:'Repeated groves',c:'Sheltered groves aligned with contours'},
} as const;
export function select(query:string) {
  const args = new URLSearchParams(query).get('try')?.split(',') ?? [];
  const pick = (key:keyof typeof choices) => {
    const v = args.find(s=>s.startsWith(key+':'))?.slice(key.length+1);
    return v && /^(now|[a-z])$/.test(v) && Object.hasOwn(choices[key],v) ? v : choices[key].default;
  };
  return {towns:pick('towns'),lots:pick('lots'),seams:pick('seams'),roads:pick('roads'),ends:pick('ends'),rivers:pick('rivers'),slopes:pick('slopes')};
}
export const trials = select(globalThis.location?.search ?? '');
