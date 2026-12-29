import { expect, it } from 'vitest';
import { cases, madeUp } from '../scripts/map-maker/made-up.ts';
import { checkMap } from '../scripts/map-maker/check-map.ts';
import { main } from '../scripts/map-maker/cli.ts';
it('loads the command', () => expect(typeof main).toBe('function'));
it.each(cases)('checks %s', name => expect(checkMap(madeUp(name)).counts.stop > 0).toBe(['loop', 'missing'].includes(name)));
