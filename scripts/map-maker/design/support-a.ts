export type Works = 'bridge' | 'tunnel' | 'wall' | 'road' | 'culvert';
export function support(h: number, water: number, blocked: boolean, limits: Record<string, number>): Works {
  if (water > 0)
    return water < limits.culvert ? 'culvert' : 'bridge';
  if (h > limits.bridge)
    return 'bridge';
  if (h < -limits.tunnel)
    return 'tunnel';
  if (blocked && Math.abs(h) > 1 || Math.abs(h) > limits.wall)
    return 'wall';
  return 'road';
}
