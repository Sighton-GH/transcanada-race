/**
 * Finds what WebGPU refuses and WebGL lets pass: a new value given to a name declared with `let` in the same or an outer
 * block. The shader is then never made, and one such shader leaves the whole picture undrawn.
 */
export function writesToFixed(wgsl:string):string[]{
 const found:string[]=[],source=wgsl.replace(/\/\/[^\n]*/g,'').replace(/^#.*$/gm,''),blocks:Map<string,boolean>[]=[new Map()];
 for(const m of source.matchAll(/([{}])|\b(let|var)(?:<[^>]*>)?\s+(\w+)|(?<![\w.])(\w+)(?:\.\w+|\[[^\]]*\])?\s*(?:[-+*/]?=(?!=)|\+\+|--)/g)){
  if(m[1]==='{')blocks.push(new Map());
  else if(m[1]==='}'){if(blocks.length>1)blocks.pop();}
  else if(m[2])blocks.at(-1)!.set(m[3]!,m[2]==='let');
  else if([...blocks].reverse().find(names=>names.has(m[4]!))?.get(m[4]!))found.push(m[4]!);
 }
 return found;
}
