import { expect, it } from 'vitest';
import { homeStyle } from '../src/world/land-homes';
import { roomShare } from '../src/world/land-hours';

it('keeps steep alpine roofs and fewer lit rooms after midnight in local time', () => {
  expect(homeStyle('rockies', .2, .5).pitch).toBeGreaterThan(homeStyle('dry-thompson', .2, .5).pitch);
  expect(roomShare(Date.UTC(2026, 11, 10, 3), -123)).toBeGreaterThan(roomShare(Date.UTC(2026, 11, 10, 10), -123));
});
