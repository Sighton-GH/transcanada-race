/**
 * One shader source for both graphics APIs. The game draws in WebGPU (WGSL) where the browser has it and in
 * WebGL 2 (GLSL) elsewhere, and a look written twice soon looks different in one of them. The parts under
 * src/render/look are written once, in the small common language below, and turned into either.
 *
 * It is GLSL with these limits, which `toWgsl` relies on (tests/shader-dialect.test.ts checks every part for them):
 * - one variable per declaration, always with braces after `if` and `for`, no `?:`, no `mod`, no writing to a swizzle;
 * - functions never change their parameters;
 * - textures only through `tex2(name,uv)`, `tex2Lod(name,uv,level)`, `tex2Grad(name,uv,dx,dy)`, `texLayer(name,uv,layer)`,
 *   `texLayerLod(name,uv,layer,level)`, `texelAt(name,x,y)` and `texCubeLod(name,direction,level)`; inside a branch or
 *   a loop only the forms with a level or with the steps from pixel to pixel (`dx`, `dy`).
 */
export interface ShaderNames {
 /** Material uniforms, by name. */
 readonly uniforms?:readonly string[];
 /** Values handed from the vertex to the fragment stage. */
 readonly varyings?:readonly string[];
 /** Vertex inputs. */
 readonly attributes?:readonly string[];
}
const TYPES:Readonly<Record<string,string>>={float:'f32',int:'i32',bool:'bool',vec2:'vec2f',vec3:'vec3f',vec4:'vec4f',mat3:'mat3x3f',mat4:'mat4x4f'};
const TYPE='(float|int|bool|vec2|vec3|vec4|mat3|mat4)';
/** Splits a call's arguments at its own commas. */
function callArguments(source:string,open:number):{args:string[];end:number}{
 const args:string[]=[];let depth=0,from=open+1;
 for(let i=open;i<source.length;i++){
  const c=source[i];
  if(c==='('||c==='[')depth++;
  else if(c===')'||c===']'){depth--;if(depth===0){args.push(source.slice(from,i));return {args,end:i+1};}}
  else if(c===','&&depth===1){args.push(source.slice(from,i));from=i+1;}
 }
 throw new Error('Unclosed call in a shader part');
}
function replaceCalls(source:string,name:string,write:(...args:string[])=>string):string{
 const find=new RegExp(`\\b${name}\\(`,'g');let out='',at=0;
 for(let m=find.exec(source);m;m=find.exec(source)){
  const {args,end}=callArguments(source,m.index+name.length);
  out+=source.slice(at,m.index)+write(...args.map(a=>replaceCalls(a,name,write)));at=end;find.lastIndex=end;
 }
 return out+source.slice(at);
}
export function toGlsl(source:string):string{
 let s=source;
 s=replaceCalls(s,'tex2Lod',(t,uv,l)=>`textureLod(${t},${uv},${l})`);s=replaceCalls(s,'tex2Grad',(t,uv,x,y)=>`textureGrad(${t},${uv},${x},${y})`);s=replaceCalls(s,'texLayerLod',(t,uv,n,l)=>`textureLod(${t},vec3(${uv},${n}),${l})`);
 s=replaceCalls(s,'texLayer',(t,uv,n)=>`texture(${t},vec3(${uv},${n}))`);s=replaceCalls(s,'texelAt',(t,x,y)=>`texelFetch(${t},ivec2(${x},${y}),0)`);
 s=replaceCalls(s,'texCubeLod',(t,d,l)=>`textureLod(${t},${d},${l})`);return replaceCalls(s,'tex2',(t,uv)=>`texture(${t},${uv})`);
}
export function toWgsl(source:string,names:ShaderNames={}):string{
 let s=source;
 s=replaceCalls(s,'tex2Lod',(t,uv,l)=>`textureSampleLevel(${t},${t}Sampler,${uv},${l})`);s=replaceCalls(s,'tex2Grad',(t,uv,x,y)=>`textureSampleGrad(${t},${t}Sampler,${uv},${x},${y})`);s=replaceCalls(s,'texLayerLod',(t,uv,n,l)=>`textureSampleLevel(${t},${t}Sampler,${uv},int(${n}),${l})`);
 s=replaceCalls(s,'texLayer',(t,uv,n)=>`textureSample(${t},${t}Sampler,${uv},int(${n}))`);s=replaceCalls(s,'texelAt',(t,x,y)=>`textureLoad(${t},vec2<i32>(${x},${y}),0)`);
 s=replaceCalls(s,'texCubeLod',(t,d,l)=>`textureSampleLevel(${t},${t}Sampler,${d},${l})`);s=replaceCalls(s,'tex2',(t,uv)=>`textureSample(${t},${t}Sampler,${uv})`);
 // Functions, then declarations (a parameter list has no `=` or `;`, so it is not mistaken for one).
 s=s.replace(new RegExp(`(^|[};\\n])(\\s*)${TYPE}\\s+(\\w+)\\(([^()]*)\\)\\s*\\{`,'g'),(_,before:string,space:string,type:string,name:string,parameters:string)=>
  `${before}${space}fn ${name}(${parameters.split(',').filter(p=>p.trim()).map(p=>{const [t,n]=p.trim().split(/\s+/);return `${n}: ${TYPES[t!]}`;}).join(',')})->${TYPES[type]} {`);
 s=s.replace(new RegExp(`(^|[;{}(\\n])(\\s*)${TYPE}\\s+(\\w+)\\s*(=|;)`,'g'),(_,before:string,space:string,type:string,name:string,end:string)=>`${before}${space}var ${name}: ${TYPES[type]}${end}`);
 s=s.replace(new RegExp(`\\b${TYPE}\\(`,'g'),(_,type:string)=>`${TYPES[type]}(`);
 s=s.replace(/\binversesqrt\(/g,'inverseSqrt(').replace(/\bdFdx\(/g,'dpdx(').replace(/\bdFdy\(/g,'dpdy(');
 s=replaceCalls(s,'atan',(...args)=>args.length===2?`atan2(${args.join(',')})`:`atan(${args.join(',')})`);
 const prefix=(list:readonly string[]|undefined,holder:string)=>{for(const name of list??[])s=s.replace(new RegExp(`(?<![\\w.])${name}\\b`,'g'),`${holder}.${name}`);};
 prefix(names.uniforms,'uniforms');prefix(names.varyings,'fragmentInputs');prefix(names.attributes,'vertexInputs');
 return s;
}
/** Values shared by a part's functions and its main code, declared before both. */
export function globals(list:Readonly<Record<string,string>>,wgsl:boolean):string{
 return Object.entries(list).map(([name,type])=>wgsl?`var<private> ${name}: ${TYPES[type]};`:`${type} ${name};`).join('\n')+'\n';
}
/** Names either language keeps for itself: a variable called this compiles in one of them only, or in neither. */
const RESERVED=new Set(('attribute const uniform varying layout centroid flat smooth break continue do for while switch case default if else in out inout float int void bool true false invariant discard return struct precision '
 +'common partition active asm class union enum typedef template this resource goto inline noinline public static extern external interface long short double half fixed unsigned superp input output filter sizeof cast namespace using '
 +'sample patch subroutine coherent volatile restrict readonly writeonly shared buffer noperspective atomic_uint '
 +'abstract alignas alignof as async auto await become binding_array catch concept consteval constexpr constinit crate debugger decltype delete demote dynamic_cast explicit export extends extern final finally friend from fxgroup get groupshared highp impl implements import '
 +'instanceof lowp macro match mediump meta mod module move mut mutable new nil noexcept null nullptr of operator package packoffset pass pixelfragment precise premerge priv protected pub ref regardless register reinterpret_cast require self set snorm static_assert std super target '
 +'thread_local throw trait try type typeid typename typeof unless unorm unsafe unsized use virtual where with yield alias fn let loop override var continuing fallthrough diagnostic enable requires const_assert').split(' '));
/** What the common language does not allow, found in a part (for the tests). */
export function dialectProblems(source:string):string[]{
 const problems:string[]=[];
 if(/\?/.test(source))problems.push('uses ?:');
 if(/(?<!\w)mod\(/.test(source))problems.push('uses mod()');
 if(/\.[xyzwrgba]{2,4}\s*[-+*/]?=(?!=)/.test(source))problems.push('writes to a swizzle');
 if(new RegExp(`\\b${TYPE}\\s+\\w+\\s*=[^;(){}]*,\\s*\\w+\\s*=`).test(source))problems.push('declares two variables at once');
 for(const m of source.matchAll(/\b(if|for)\s*\(/g)){const {end}=callArguments(source,m.index!+m[0].length-1);if(!/^\s*\{/.test(source.slice(end)))problems.push(`${m[1]} without braces`);}
 for(const m of source.matchAll(new RegExp(`\\b${TYPE}\\s+(\\w+)\\s*[=;,)(]`,'g')))if(RESERVED.has(m[2]!))problems.push(`${m[2]} is a reserved word`);
 if(/\btexture(Lod|Grad)?\(/.test(source))problems.push('samples a texture directly');
 return problems;
}
