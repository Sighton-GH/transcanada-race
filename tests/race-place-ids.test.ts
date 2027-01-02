import { expect, it } from 'vitest';
import { racePlaces } from '../src/race/legs';

/**
 * Every named place on the joined route is a checkpoint, and a checkpoint is identified by its place id (campaign.ts
 * pushes `place-<id>` into the checkpoint record). Two places sharing one id would make two checkpoints look like one.
 * The towns where a section ends and the next begins are named twice, a couple of kilometres apart, so they need two ids.
 */
it('gives every named place on the race route its own id', () => {
  const places = racePlaces();
  const ids = places.map(place => place.id);
  expect(new Set(ids).size).toBe(ids.length);
  // The known pairs, kept as separate checkpoints rather than merged or dropped.
  for (const town of ['salmon-arm', 'revelstoke']) {
    const named = places.filter(place => place.id === town || place.id.startsWith(`${town}-`));
    expect(named.length, town).toBeGreaterThan(1);
    expect(new Set(named.map(place => place.name)).size, town).toBeGreaterThan(1);
    for (let i = 1; i < named.length; i++) expect(named[i]!.startM).toBeGreaterThan(named[i - 1]!.startM);
  }
  // Nothing else moved: the places are still in road order, and the ids are still slugs.
  for (let i = 1; i < places.length; i++) expect(places[i]!.startM).toBeGreaterThan(places[i - 1]!.startM);
  for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
}, 60_000);
