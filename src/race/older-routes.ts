/**
 * Identities of the race road in earlier releases (`joinedRouteHash`, src/world/race-world.ts). A save that names one
 * of them still loads, and a replay still opens: the cars stand on the same ground, and the road only goes on
 * where it used to end.
 *
 * Kept by hand, and only ever added to: when a release makes the road longer, the identity it had until then
 * (`routeHash` in src/race/generated/race-index.ts) is written here first. It cannot be worked out later, because
 * the last section of a release counts with its whole length, and with less of it once another follows. The bake
 * (`npm run race:bake`) stops until that has been done. The road also gets another identity when the route of any
 * of its sections is built again: write the old one here then too, as long as cars still stand on the same ground.
 */
export const OLDER_ROUTE_HASHES: readonly string[] = [
  // Horseshoe Bay to Hope, then to Cache Creek, Kamloops, and on by one section each time.
  'f1ea631e4adf78087f22e7aa4fae80803bf38f6971fbe45de1579e9de1f3e87c',
  '2f0cf252319714d841d6588e9c2d5fd14b0580652eb25c1417118509e0cc96f6',
  'c39be1e34d3f6ce26a181867209e9397eaf6dfdaf7f3673df5252c020ee6e29b',
  '9da8c0bce6d71ea6b5c70901aed6e20a3ea60dd4c8c206fc4a3bc645a8830069',
  '47322f2cf9810743c23322c63b25b0720adbd4df6c0b5898d22698e0b49a41f3',
  '81d07e4c8197a188fa5c936a8bad1262d9feb1870d8f9c2c5b85938d03f0d037',
  // Seven sections, with the finish in Banff.
  'c90498795fb40f5c1e07217ebcf7716f4751850f4e7c842ce19c9de42271aa2e',
];
