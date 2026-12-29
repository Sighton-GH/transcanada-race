export const stages = ['check', 'ground', 'design', 'land', 'package', 'horizon', 'leg', 'audit', 'make-leg'];
export function selection(args: string[]) {
  function get(name: string, fallback: number) {
    const i = args.indexOf('--' + name);
    if (i < 0)
      return fallback;
    const j = stages.indexOf(args[i + 1]);
    if (j < 0)
      throw Error('Choose --' + name + ' from ' + stages.join(', '));
    return j;
  }
  const only = get('only', -1), a = only >= 0 ? only : get('from', 0), b = only >= 0 ? only : get('to', stages.length - 1);
  if (a > b)
    throw Error('--from comes after --to');
  return stages.slice(a, b + 1);
}
