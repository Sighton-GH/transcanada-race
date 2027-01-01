/**
 * What search engines and link previews read: canonical addresses, Open Graph tags, structured
 * data, robots.txt and sitemap.xml. Those need the site's full public address, which only the
 * hosting account knows: set SITE_URL (for example https://race.example.ca) as a build variable.
 * Cloudflare's build of `main` falls back to the live address. Anywhere else without it the pages
 * still build and can be indexed; the tags that need an address are left out
 * rather than guessed.
 */
export const PAGES = { 'index.html': '/', 'about.html': '/about' };

/** Where the owner's own deployment of `main` is played (README.md). */
export const LIVE_SITE = 'https://transcanadarace.sighton.ca';
/** The address to build for: SITE_URL, or the live site when Cloudflare's own build of `main` runs (it sets the WORKERS_CI variables) without one. */
export function buildOrigin(env = process.env) {
  return siteOrigin(env.SITE_URL?.trim() || (env.WORKERS_CI === '1' && env.WORKERS_CI_BRANCH === 'main' ? LIVE_SITE : ''));
}

/** The origin in SITE_URL, or null when it is not set. A wrong value stops the build. */
export function siteOrigin(value = process.env.SITE_URL) {
  if (!value?.trim()) return null;
  let url;
  try { url = new URL(value.trim()); } catch { throw new Error(`SITE_URL is not an address: ${value}`); }
  if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || url.username) throw new Error('SITE_URL must be an https address with no path, such as https://race.example.ca');
  return url.origin;
}
const text = (html, pattern) => html.match(pattern)?.[1] ?? '';

/** Tags to add to a page's head, in Vite's descriptor form. */
export function headTags(html, file, origin) {
  const title = text(html, /<title>([^<]*)<\/title>/), description = text(html, /<meta name="description" content="([^"]*)"/);
  if (!title || !description) throw new Error(`${file} needs a title and a description`);
  const meta = (key, name, content) => ({ tag: 'meta', attrs: { [key]: name, content }, injectTo: 'head' });
  const tags = [meta('property', 'og:type', 'website'), meta('property', 'og:site_name', 'TransCanada Race'), meta('property', 'og:title', title), meta('property', 'og:description', description), meta('name', 'twitter:card', 'summary_large_image')];
  const data = { '@context': 'https://schema.org', '@type': 'VideoGame', name: 'TransCanada Race', description, genre: 'Racing game', gamePlatform: 'Web browser', operatingSystem: 'Any', applicationCategory: 'Game', playMode: 'SinglePlayer', inLanguage: 'en-CA', isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'CAD' } };
  if (origin) {
    const url = origin + PAGES[file], image = `${origin}/og-image.jpg`;
    tags.push({ tag: 'link', attrs: { rel: 'canonical', href: url }, injectTo: 'head' }, meta('property', 'og:url', url), meta('property', 'og:image', image), meta('property', 'og:image:width', '1200'), meta('property', 'og:image:height', '630'), meta('property', 'og:image:alt', 'A car on the Trans-Canada Highway in TransCanada Race'));
    Object.assign(data, { url: `${origin}/`, image });
  }
  tags.push({ tag: 'script', attrs: { type: 'application/ld+json' }, children: JSON.stringify(data).replace(/</g, '\\u003c'), injectTo: 'head' });
  return tags;
}
export function robotsTxt(origin) { return `User-agent: *\nAllow: /\n${origin ? `\nSitemap: ${origin}/sitemap.xml\n` : ''}`; }
export function sitemapXml(origin) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.values(PAGES).map(path => `  <url><loc>${origin}${path}</loc></url>\n`).join('')}</urlset>\n`;
}
/** Vite plugin: fills in both pages and writes robots.txt and sitemap.xml. */
export function siteMetadata() {
  const origin = buildOrigin();
  return {
    name: 'site-metadata', apply: 'build',
    transformIndexHtml(html, context) { return headTags(html, context.path.replace(/^\//, ''), origin); },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robotsTxt(origin) });
      if (origin) this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemapXml(origin) });
    },
  };
}
