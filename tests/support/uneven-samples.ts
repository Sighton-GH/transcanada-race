/**
 * Finds what WebGPU refuses and WebGL lets pass: a picture read with its own choice of sharpness (textureSample, or a derivative) inside
 * a branch that some pixels of a triangle take and others don't. The shader is then never made, and what it draws stays black.
 */
const EVEN=/^[\s()!&|<>=+\-*/.\d]*(?:uniforms\.\w+(?:\.\w+)?[\s()!&|<>=+\-*/.\d]*)+$/,READS=['textureSample','textureSampleBias','dpdx','dpdy','fwidth'];
/** The offending conditions, each with the read it guards. */
export function unevenSamples(wgsl:string):string[]{
 const found:string[]=[],source=wgsl.replace(/\/\/[^\n]*/g,'').replace(/^#.*$/gm,'');
 // Functions that read a picture themselves count as reads where they are called.
 const reads=new Set(READS);
 for(let grew=true;grew;){grew=false;for(const m of source.matchAll(/\bfn (\w+)\([^{]*\{/g)){if(reads.has(m[1]!))continue;let depth=1,i=m.index+m[0].length;const from=i;for(;depth&&i<source.length;i++)depth+=source[i]==='{'?1:source[i]==='}'?-1:0;if(new RegExp(`\\b(?:${[...reads].join('|')})\\(`).test(source.slice(from,i))){reads.add(m[1]!);grew=true;}}}
 const read=new RegExp(`\\b(${[...reads].join('|')})\\(`,'y'),stack:(string|null)[]=[];let last:string|null=null;
 for(let i=0;i<source.length;i++){
  const c=source[i]!;
  if(c==='{'){stack.push(last);last=null;}else if(c==='}'){const was=stack.pop()??null;last=/^\s*else\b/.test(source.slice(i+1,i+12))?was:null;}
  else if(/[a-z]/i.test(c)&&!/\w/.test(source[i-1]??' ')){
   if(/^(if|while|for)\b/.test(source.slice(i,i+6))){const open=source.indexOf('(',i);let depth=0,j=open;do{depth+=source[j]==='('?1:source[j]===')'?-1:0;j++;}while(depth&&j<source.length);const condition=source.slice(open+1,j-1);last=EVEN.test(condition)||source.startsWith('for',i)?null:condition;i=j-1;continue;}
   read.lastIndex=i;const m=read.exec(source);if(m&&source.slice(i-3,i)!=='fn '){const guard=stack.find(g=>g!==null);if(guard)found.push(`${m[1]} inside if(${guard})`);}
  }
 }
 return found;
}
