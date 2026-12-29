// Branches subdivide towards a shared outlet. Distance along the river controls phase.
export function tributary(along: number, away: number, seed: number) {
  const trunk = along + away * .33 + Math.sin(away / 74 + seed) * 23;
  let depth = 0;
  for (let j = 0; j < 4; j++) {
    const spacing = 420 / 2 ** j;
    const branch = trunk + Math.max(0, away - 70 * j) * Math.sin(j + seed) * .35;
    const d = Math.abs(branch / spacing - Math.round(branch / spacing)) * spacing;
    depth += Math.exp(-d / (spacing * .08)) / (1 + j);
  }
  return (.45 - depth) * Math.min(1, away / 60);
}
