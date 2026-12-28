import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Words that GLSL ES 3.00 (3.8) or WGSL keeps for itself and that somebody could take for a name. A shader that uses one doesn't compile, and all that wears it is missing from the picture. */
const KEPT = new Set(`active alias asm attribute buffer case cast class coherent common const continue default discard enum extern external filter fixed flat fn goto half highp hvec2 hvec3 hvec4 in inline inout input
interface invariant layout let long loop lowp mediump move namespace noinline out output override partial partition patch precise precision private protected public readonly resource restrict return sample
sampler self shared short sizeof smooth snorm static subroutine super superp switch target template this trait typedef union unorm unsigned using var varying volatile where while workgroup writeonly yield`.split(/\s+/));
/** `${f}name=` is how the shared shaders write a declaration for both languages. */
const DECLARED = [/(?<![\w.'])(?:float|int|uint|bool|[iub]?vec[234]|mat[234])\s+([A-Za-z_]\w*)\s*[=;,(]/g, /\$\{\w+\}\s*([A-Za-z_]\w*)\s*=/g];
const files = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(join(folder, e.name)) : /\.(ts|fx|glsl|wgsl)$/.test(e.name) ? [join(folder, e.name)] : []);

describe('names in the shaders', () => {
  it('are free in both shading languages', () => {
    const wrong: string[] = []; let seen = 0;
    for (const file of files('src/render')) {
      const text = readFileSync(file, 'utf8');
      for (const pattern of DECLARED) for (const hit of text.matchAll(pattern)) {
        seen++;
        if (KEPT.has(hit[1]!)) wrong.push(`${file}:${text.slice(0, hit.index).split('\n').length} ${hit[1]}`);
      }
    }
    expect(seen).toBeGreaterThan(500);
    expect(wrong).toEqual([]);
  });
});
