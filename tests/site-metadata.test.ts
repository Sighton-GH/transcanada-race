import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PAGES, headTags, robotsTxt, siteOrigin, sitemapXml } from '../scripts/site-metadata.mjs';
import { externalRuntimeReferences } from '../scripts/runtime-references.mjs';
import { RACE_SECTIONS } from '../src/race/legs';

interface Tag { tag: string; attrs: Record<string, string>; children?: string }
const files = Object.keys(PAGES) as string[];
const tagsOf = (file: string, origin: string | null) => headTags(readFileSync(file, 'utf8'), file, origin) as Tag[];

describe('what search engines read', () => {
  it('gives every page its own title, description and heading', () => {
    const seen = new Set<string>();
    for (const file of files) {
      const html = readFileSync(file, 'utf8'), title = html.match(/<title>([^<]+)/)![1]!, description = html.match(/name="description" content="([^"]+)/)![1]!;
      expect(title).toContain('TransCanada Race'); expect(title.length).toBeLessThanOrEqual(65);
      expect(description.length).toBeGreaterThan(70); expect(description.length).toBeLessThanOrEqual(160);
      expect(html.match(/<h1\b/g)).toHaveLength(1); seen.add(title);
    }
    expect(seen.size).toBe(files.length);
    expect(readFileSync('index.html', 'utf8')).toContain('href="/about"');
  });
  it('adds absolute addresses only when the public address is known', () => {
    for (const file of files) {
      expect(JSON.stringify(tagsOf(file, null))).not.toMatch(/canonical|og:image|og:url/);
      const tags = tagsOf(file, 'https://race.example.ca');
      expect(tags.find(t => t.attrs.rel === 'canonical')?.attrs.href).toBe(`https://race.example.ca${PAGES[file]}`);
      expect(tags.find(t => t.attrs.property === 'og:image')?.attrs.content).toBe('https://race.example.ca/og-image.jpg');
      expect(JSON.parse(tags.find(t => t.attrs.type === 'application/ld+json')!.children!)).toMatchObject({ '@type': 'VideoGame', name: 'TransCanada Race' });
    }
    expect(robotsTxt(null)).not.toContain('Sitemap'); expect(robotsTxt('https://race.example.ca')).toContain('Sitemap: https://race.example.ca/sitemap.xml');
    expect(sitemapXml('https://race.example.ca')).toContain('<loc>https://race.example.ca/about</loc>');
  });
  it('shows a share picture that names the race there is', () => {
    // "From Horseshoe Bay to Prince Edward Island" is drawn into the picture, where no search for words finds it.
    // When the race starts or ends elsewhere, draw it again, then change this.
    const jpeg = readFileSync('public/og-image.jpg'), first = RACE_SECTIONS[0]!.leg, last = RACE_SECTIONS.at(-1)!.leg;
    let at = 2;
    while (jpeg[at + 1]! < 0xc0 || jpeg[at + 1]! > 0xc2) at += 2 + jpeg.readUInt16BE(at + 2);
    expect([jpeg.readUInt16BE(at + 7), jpeg.readUInt16BE(at + 5)]).toEqual([1200, 630]);
    expect(createHash('sha256').update(jpeg).digest('hex')).toBe('0bffc3a6929a1cb7ea20575e02493e8d7aac251f8089dc967b21ae1ef16ac14a');
    expect(first.from).toBe('Horseshoe Bay'); expect(last.places.some(p => p.name === 'Prince Edward Island border')).toBe(true);
    for (const file of files) expect(readFileSync(file, 'utf8')).toContain('Prince Edward Island');
  });
  it('accepts only a plain https site address', () => {
    expect(siteOrigin(undefined)).toBeNull(); expect(siteOrigin(' ')).toBeNull(); expect(siteOrigin('https://race.example.ca/')).toBe('https://race.example.ca');
    for (const wrong of ['race.example.ca', 'http://race.example.ca', 'https://race.example.ca/game', 'https://race.example.ca/?a=1']) expect(() => siteOrigin(wrong)).toThrow(/SITE_URL/);
  });
  it('does not count a canonical address as something the game downloads', () => {
    expect(externalRuntimeReferences('<link rel="canonical" href="https://race.example.ca/">')).toEqual([]);
    expect(externalRuntimeReferences('<link rel="stylesheet" href="https://race.example.ca/a.css">')).toHaveLength(1);
  });
});
