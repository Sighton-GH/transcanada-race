import { expect, test } from '@playwright/test';
import { attachStartupOnFailure, ready, started } from './drive-fixture';

test.afterEach(async ({ page }, info) => { await attachStartupOnFailure(page, info); });

test('G24 compact menu keeps source credits and saved journeys clickable', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Compact menu regression uses Chromium.');
  await page.setViewportSize({ width: 800, height: 500 });
  await ready(page, 'Minimum');

  await page.getByRole('button', { name: 'Credits & geographic sources' }).click();
  await expect(page.getByRole('dialog')).toContainText('National Road Network');
  await page.getByRole('button', { name: 'Close dialog' }).click();

  await page.getByRole('button', { name: /Start driving/ }).click();
  await page.locator('#start-mode').selectOption('free-drive');
  await page.getByRole('button', { name: /Begin the drive/ }).click();
  const continueJourney = page.getByRole('button', { name: /Continue journey/, includeHidden: true });
  await expect(continueJourney).toBeEnabled();
  const runId = await page.evaluate(() => window.__tcr.snapshot().campaign.runId);

  await page.reload(); await started(page);
  const savedJourney = page.getByRole('button', { name: /Continue journey/ });
  await expect(savedJourney).toBeEnabled();
  await savedJourney.click();
  await expect.poll(() => page.evaluate(() => {
    const marks = performance.getEntriesByName('tcr-restore:before-resume', 'mark');
    return (marks.at(-1) as PerformanceMark | undefined)?.detail?.runId;
  })).toBe(runId);
});
