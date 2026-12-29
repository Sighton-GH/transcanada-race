// Optional build-time geometry. Sizes are in metres. Costs budget two triangles per leaf card.
export const trees = {
  'canopy-high': ['bigleaf-maple', 370], 'canopy-middle': ['red-alder', 260], 'canopy-low': ['red-alder', 145],
  palm: ['lombardy-poplar', 58], acacia: ['bigleaf-maple', 225], bamboo: ['lombardy-poplar', 90],
  rubber: ['red-alder', 175], banana: ['bigleaf-maple', 40], fruit: ['red-alder', 126], mangrove: ['red-alder', 150]
} as const;
type Box = [
  material: string,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  depth: number
];
export function dwelling(kind: 'shop' | 'stilt' | 'block' | 'house', levels: number, weather: 'dry' | 'wet' | 'warm') {
  const floor = kind === 'stilt' ? 2.2 : .25, n = kind === 'block' ? Math.max(3, Math.min(5, levels)) : 1;
  const boxes: Box[] = [], wall = weather === 'dry' ? 'ochre' : weather === 'wet' ? 'timber' : 'lime';
  const eave = weather === 'wet' ? 1.6 : 1;
  if (kind === 'stilt')
    for (const x of [-5, 0, 5])
      for (const z of [-4, 0, 4])
        boxes.push(['post', x, floor / 2, z, .25, floor, .25]);
  boxes.push([wall, 0, floor + 1.5 * n, 0, 10, 3 * n, 8]);
  for (let i = 0; i < n; i++) {
    const y = floor + 3 * i;
    boxes.push(['veranda', 0, y, 5, 11, .22, 2], ['rail', 0, y + 1, 6, 11, .09, .09]);
    for (const x of [-5, -2.5, 0, 2.5, 5])
      boxes.push(['post', x, y + 1.5, 5.8, .13, 3, .13]);
    for (const x of [-3, 0, 3])
      boxes.push([kind === 'shop' ? 'shutter' : 'glass', x, y + 1.45, 4.05, 1.8, 1.6, .08]);
  }
  for (let i = 0; i < 5; i++)
    boxes.push(['tile', 0, floor + 3 * n + .16 * i, .6, 10 + 2 * eave - 1.65 * i, .2, 10 + 2 * eave - 1.8 * i]);
  return { boxes, triangles: boxes.length * 12 };
}
export function field(kind: 'rice' | 'vegetables' | 'grass' | 'banana' | 'rubber' | 'fruit', width: number, depth: number) {
  const boxes: Box[] = [], spacing = kind === 'rice' ? 12 : kind === 'grass' ? 1 : kind === 'vegetables' ? 1.5 : 6;
  if (kind === 'rice')
    boxes.push(['water', 0, 0, 0, width, .05, depth]);
  if(kind==='rice')for(const z of [-depth/2,depth/2])boxes.push(['red-earth',0,.15,z,width,.3,.55])
  for (let x = -width / 2; x <= width / 2 && boxes.length < 512; x += spacing) {
    if (kind === 'rice' || kind === 'vegetables')
      boxes.push(['red-earth', x, .15, 0, .55, .3, depth]);
    else
      for (let z = -depth / 2; z < depth / 2 && boxes.length < 512; z += spacing)
        if(kind==='grass')boxes.push([kind,x,.5,z,.25,1,.25])
        else {
          const height=kind==='banana'?2:kind==='rubber'?5:3
          boxes.push(['post',x,height/2,z,.22,height,.22],[kind,x,height,z,3.2,kind==='banana'?.6:2,3.2])
        }
  }
  return { boxes, triangles: boxes.length * 12 };
}
