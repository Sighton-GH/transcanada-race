import { afterEach, describe, expect, it, vi } from 'vitest';

/** A fetch that answers every sheet with the same few bytes, remembering what it was asked for. */
function countingFetch(failFirst = false) {
  const asked: string[] = [];
  let failures = failFirst ? 1 : 0;
  const fetch = vi.fn(async (url: string) => {
    asked.push(url);
    if (failures-- > 0) return new Response(null, { status: 503 });
    return new Response(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' }), { status: 200 });
  });
  return { fetch, asked };
}

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe('the shared far tree sheets', () => {
  it('downloads each sheet once, however many parts of the picture ask for it', async () => {
    const { fetch, asked } = countingFetch();
    vi.stubGlobal('fetch', fetch);
    const { treeSheetUrl } = await import('../src/render/look/tree-sheets');
    const [colour, shape] = await Promise.all([treeSheetUrl('half-far-colour'), treeSheetUrl('half-far-shape')]);
    const again = await treeSheetUrl('half-far-colour');
    expect(asked).toHaveLength(2);
    expect(asked[0]).toContain('half-far-colour');
    expect(asked[1]).toContain('half-far-shape');
    // Both parts of the picture get the same URL for the same sheet, and different sheets stay apart.
    expect(again).toBe(colour);
    expect(shape).not.toBe(colour);
  });

  it('asks again after a failed download instead of remembering the failure', async () => {
    const { fetch, asked } = countingFetch(true);
    vi.stubGlobal('fetch', fetch);
    const { treeSheetUrl } = await import('../src/render/look/tree-sheets');
    await expect(treeSheetUrl('half-far-shape')).rejects.toThrow('Tree sheet unavailable (503): half-far-shape');
    await expect(treeSheetUrl('half-far-shape')).resolves.toBeTypeOf('string');
    expect(asked).toHaveLength(2);
  });
});
