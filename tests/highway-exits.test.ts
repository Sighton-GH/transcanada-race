import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { HIGHWAY_1_SIGNS } from '../src/world/generated/highway-1-signs';
import { HOPE_EASTBOUND_EXITS } from '../src/world/generated/original-inventory';

/** Every exit the province numbers on Highway 1, from BC's published exit list
 * (gov.bc.ca "Highway Exits", Trans-Canada Highway 1 table, updated 2025-11-07).
 * Exit 24 is the Ironworkers Memorial crossing itself and has no off-ramp of its
 * own; the Sea-to-Sky move (0/1) is drawn at the start line instead. */
const OFFICIAL = ['1','2A','4','7','8','10','11','13','14','17','18','19','21','22','23','24','25','26','27','28','29','32','33','37','40','44','48','50','53','58','66','73','83','87','90','92','95','99','104','109','116','118','119','120','123','129','135','138','146','151','153','160','165','168','170','399','780'];

describe('Highway 1 exits', () => {
  it('draws an exit tab for every numbered exit from Horseshoe Bay to Hope that has an off-ramp', () => {
    const drawn = new Set(HOPE_EASTBOUND_EXITS.map((e) => e.exit));
    const lowerMainland = OFFICIAL.filter((n) => n !== '1' && n !== '2A' && n !== '24' && n !== '399' && n !== '780');
    const missing = lowerMainland.filter((n) => !drawn.has(n) && !(n === '23' && drawn.has('23A')));
    expect(missing).toEqual([]);
  });

  it('has the Chilliwack Airport exit (120) on the hope leg', () => {
    const exit = HOPE_EASTBOUND_EXITS.find((e) => e.exit === '120');
    expect(exit).toBeDefined();
    expect(exit!.km).toBeGreaterThan(119);
    expect(exit!.km).toBeLessThan(121);
  });

  it('has Golden View Road / Golden Donald Upper Road (exit 780) on the Revelstoke-Golden leg', () => {
    const exits = HIGHWAY_1_SIGNS['hwy1-revelstoke-golden-dev-v1']!.exits;
    const golden = exits.find(([, exit]) => exit === '780');
    expect(golden).toBeDefined();
    // 147.7 km into the leg, which is 805.4 km of the joined route: just east of the Hwy 95 junction at Golden.
    expect(Math.abs(golden![0] - 147730)).toBeLessThan(400);
  });

  it('has no sign pointing at an exit that the inventory does not carry', () => {
    const data = JSON.parse(readFileSync('tools/signs/highway-1-signs.json', 'utf8')) as {
      segments: { id: string; exits: { exit: string }[]; signs: { faces: { exit?: string }[] }[] }[];
    };
    const carried = new Set(data.segments.flatMap((segment) => segment.exits.map((e) => e.exit)));
    const gaps: string[] = [];
    for (const segment of data.segments) {
      for (const sign of segment.signs) for (const face of sign.faces) {
        if (face.exit === undefined) continue;
        for (const part of String(face.exit).split('-')) if (!carried.has(part)) gaps.push(`${segment.id}: ${part}`);
      }
    }
    expect(gaps).toEqual([]);
  });
});
