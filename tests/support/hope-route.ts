import { readFileSync } from 'node:fs';
import { WorldRoute, prepareHopeCorridor, type RoutePackage } from '../../src/world/route';

/** The Horseshoe Bay to Hope section, as the game prepares it. */
export function hopeDrive(): WorldRoute {
  const data = JSON.parse(readFileSync('assets/geodata/hope-drive/world/route-b49a78331277f987.json', 'utf8')) as RoutePackage, source = new WorldRoute(structuredClone(data));
  prepareHopeCorridor(data);
  return new WorldRoute(data, source);
}
