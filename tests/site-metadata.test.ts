import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LIVE_SITE, PAGES, buildOrigin, headTags, robotsTxt, siteOrigin, sitemapXml } from '../scripts/site-metadata.mjs';
import { externalRuntimeReferences } from '../scripts/runtime-references.mjs';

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
  it('accepts only a plain https site address', () => {
    expect(siteOrigin(undefined)).toBeNull(); expect(siteOrigin(' ')).toBeNull(); expect(siteOrigin('https://race.example.ca/')).toBe('https://race.example.ca');
    for (const wrong of ['race.example.ca', 'http://race.example.ca', 'https://race.example.ca/game', 'https://race.example.ca/?a=1']) expect(() => siteOrigin(wrong)).toThrow(/SITE_URL/);
  });
  it('builds for the live address in the hosting account\'s own build of main, and guesses nowhere else', () => {
    expect(readFileSync('README.md', 'utf8')).toContain(LIVE_SITE); const main = { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' };
    expect(buildOrigin(main)).toBe(LIVE_SITE); expect(buildOrigin({ ...main, SITE_URL: 'https://race.example.ca' })).toBe('https://race.example.ca');
    expect(buildOrigin({ ...main, WORKERS_CI_BRANCH: 'try' })).toBeNull(); expect(buildOrigin({})).toBeNull();
  });
  it('does not count a canonical address as something the game downloads', () => {
    expect(externalRuntimeReferences('<link rel="canonical" href="https://race.example.ca/">')).toEqual([]);
    expect(externalRuntimeReferences('<link rel="stylesheet" href="https://race.example.ca/a.css">')).toHaveLength(1);
  });
});

describe('the pages the build ships', () => {
  const shipped = ['index.html', 'about.html', 'public/404.html'];
  it('gives every page a phone viewport, a title and Canadian English', () => {
    for (const file of shipped) {
      const html = readFileSync(file, 'utf8');
      expect(html, file).toContain('<meta name="viewport" content="width=device-width');
      expect(html, file).toMatch(/<title>[^<]+<\/title>/);
      expect(html, file).toContain('<html lang="en-CA">');
    }
  });
  it('names the browsers the game actually runs in', () => {
    const about = readFileSync('about.html', 'utf8');
    expect(about).toContain('WebAssembly');
    for (const engine of ['Chrome or Edge 97', 'Firefox 102', 'Safari 16']) expect(about, engine).toContain(engine);
  });
  it('gives a browser that cannot read an SVG icon a raster one', () => {
    for (const file of files) {
      expect(readFileSync(file, 'utf8'), file).toContain('rel="icon" href="/icons/icon-192.png"');
    }
  });
  it('points only at files the build actually ships', () => {
    for (const page of files) {
      const html = readFileSync(page, 'utf8');
      for (const [, path] of html.matchAll(/(?:href|src)="(\/[^"]+)"/g)) {
        if (path!.startsWith('/src/') || path!.startsWith('/assets/') || path === '/about' || path === '/') continue;
        expect(existsSync(`public${path}`), `${page} links ${path}`).toBe(true);
      }
    }
    const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8')) as { icons: { src: string }[] };
    for (const icon of manifest.icons) expect(existsSync(`public${icon.src}`), `manifest icon ${icon.src}`).toBe(true);
  });
  it('lets every page be installed to a home screen', () => {
    for (const file of files) {
      const html = readFileSync(file, 'utf8');
      expect(html, file).toContain('rel="manifest" href="/manifest.webmanifest"');
      expect(html, file).toContain('rel="apple-touch-icon" href="/icons/icon-180.png"');
    }
  });
  it('keeps a description from closing the structured-data script', () => {
    const html = '<title>A game</title><meta name="description" content="Fast </script> cars">';
    const ld = (headTags(html, 'index.html', null) as Tag[]).find(t => t.attrs.type === 'application/ld+json')!.children!;
    expect(ld).not.toContain('</script>');
    expect(JSON.parse(ld).description).toBe('Fast </script> cars');
  });
});
