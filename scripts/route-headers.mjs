/**
 * Cache rules for the route packages. Their names carry their own sum, so a browser may keep them for good; but they
 * lie beside route-manifest.json, which changes in place, and a wildcard in public/_headers would catch both.
 */
import { readdirSync } from 'node:fs';
import { appendFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

const IMMUTABLE = '  Cache-Control: public, max-age=31536000, immutable\n';
/** The served paths of every route package under `<outDir>/world`, in order. */
export function routePackages(outDir) {
  const names = readdirSync(join(outDir, 'world'), { recursive: true }).map(String).filter(name => /(^|[\\/])route-[0-9a-f]{12,}\.json$/.test(name));
  return names.map(name => '/' + relative(outDir, join(outDir, 'world', name)).split(sep).join('/')).sort();
}
export const routeRules = outDir => routePackages(outDir).map(path => `${path}\n${IMMUTABLE}`).join('');
export const addRouteHeaders = outDir => appendFile(join(outDir, '_headers'), routeRules(outDir));
