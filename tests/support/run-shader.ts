/** Runs functions written in the common shader language (src/render/look/shader-dialect.ts) as they stand: numbers and vectors, no pictures. */
type Value = number | number[];
type Env = Map<string, Value>;
type Node = (env: Env) => Value;
const each = (f: (...n: number[]) => number) => (...v: Value[]): Value => {
  const size = Math.max(...v.map(a => typeof a === 'number' ? 0 : a.length));
  return size ? Array.from({ length: size }, (_, i) => f(...v.map(a => typeof a === 'number' ? a : a[i]!))) : f(...v as number[]);
};
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x)), vec = (size: number) => (...v: Value[]) => { const all = v.flat(); return all.length === 1 ? Array<number>(size).fill(all[0]!) : all; };
const BUILT_IN: Record<string, (...v: Value[]) => Value> = {
  fract: each(x => x - Math.floor(x)), floor: each(Math.floor), log2: each(Math.log2), exp2: each(x => 2 ** x), abs: each(Math.abs), min: each(Math.min), max: each(Math.max), clamp: each(clamp),
  step: each((e, x) => x < e ? 0 : 1), mix: each((a, b, t) => a + (b - a) * t), smoothstep: each((a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }),
  vec2: vec(2), vec3: vec(3), vec4: vec(4),
};
const TIMES: Record<string, [number, (a: number, b: number) => number]> = { '+': [1, (a, b) => a + b], '-': [1, (a, b) => a - b], '*': [2, (a, b) => a * b], '/': [2, (a, b) => a / b] };

export function shaderFunctions(source: string): Record<string, (...v: Value[]) => Value> {
  const words = source.replace(/\/\*[^]*?\*\/|\/\/[^\n]*/g, '').match(/[A-Za-z_]\w*|\d*\.?\d+\.?|[^\s\w]/g)!, functions = { ...BUILT_IN };
  let at = 0;
  const take = (word?: string) => { const w = words[at++]; if (word !== undefined && w !== word) throw new Error(`Expected ${word}, found ${w} at ${words.slice(Math.max(0, at - 8), at + 3).join(' ')}`); return w!; };
  const primary = (): Node => {
    const w = take(); let node: Node;
    if (w === '-') { const a = primary(); return env => each(x => -x)(a(env)); }
    if (w === '(') { node = expression(0); take(')'); }
    else if (/^[\d.]/.test(w)) { const n = Number(w); node = () => n; }
    else if (words[at] === '(') {
      take('('); const args: Node[] = []; while (words[at] !== ')') { args.push(expression(0)); if (words[at] === ',') take(); } take(')');
      node = env => { const f = functions[w]; if (!f) throw new Error(`Unknown function ${w}`); return f(...args.map(a => a(env))); };
    } else node = env => { const v = env.get(w); if (v === undefined) throw new Error(`Unknown name ${w}`); return v; };
    while (words[at] === '.') { take(); const part = take(), of = node; node = env => { const v = of(env) as number[], out = [...part].map(c => v['xyzw'.indexOf(c)]!); return out.length === 1 ? out[0]! : out; }; }
    return node;
  };
  const expression = (least: number): Node => {
    let left = primary();
    for (let op = TIMES[words[at]!]; op && op[0] > least; op = TIMES[words[at]!]) { take(); const a = left, b = expression(op[0]), f = each(op[1]); left = env => f(a(env), b(env)); }
    return left;
  };
  while (at < words.length) {
    take(); const name = take(), inputs: string[] = [], body: [string, Node][] = []; take('(');
    while (words[at] !== ')') { take(); inputs.push(take()); if (words[at] === ',') take(); }
    take(')'); take('{');
    while (words[at] !== '}') { const first = take(), into = first === 'return' ? '' : take(); if (into) take('='); body.push([into, expression(0)]); take(';'); }
    take('}');
    functions[name] = (...v) => { const env: Env = new Map(inputs.map((n, i) => [n, v[i]!])); for (const [into, node] of body) { const value = node(env); if (!into) return value; env.set(into, value); } throw new Error(`${name} returns nothing`); };
  }
  return functions;
}
