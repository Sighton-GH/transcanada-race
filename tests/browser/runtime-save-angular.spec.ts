import { createHash } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { ready } from './drive-fixture';

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${canonical(object[key])}`).join(',')}}`;
}

test('a checksum-valid overflowing angular velocity cannot replace a paused drive', async ({ page }, info) => {
  await ready(page, 'Minimum');
  await page.getByRole('button', { name: /Start driving/ }).click();
  await page.locator('#start-mode').selectOption('free-drive');
  await page.getByRole('button', { name: /Begin the drive/ }).click();
  await expect.poll(() => page.evaluate(() => window.__tcr.diagnostics().mode)).toBe('driving');
  await page.getByRole('button', { name: /Pause/ }).click();
  const before = await page.evaluate(() => window.__tcr.snapshot());
  const validBefore = structuredClone(before);
  const damaged = structuredClone(before);
  damaged.vehicle.angularVelocity = { x: 1e100, y: 0, z: 0 };
  const payload = JSON.stringify({ format: 'transcanada-race-save', version: 1, checksum: createHash('sha256').update(canonical(damaged)).digest('hex'), snapshot: damaged });
  await page.locator('#import-save').setInputFiles({ name: 'invalid-spin.json', mimeType: 'application/json', buffer: Buffer.from(payload) });
  await expect(page.locator('#toast')).toContainText('Vehicle state is missing or invalid');
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await page.evaluate(() => window.__tcr.snapshot())).toEqual(validBefore);
  await page.screenshot({ path: info.outputPath('invalid-save-preserved-drive.png') });
});
