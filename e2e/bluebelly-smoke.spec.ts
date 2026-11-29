import { test, expect } from '@playwright/test';

test('public dashboard navigation renders', async ({ page }) => {
  const response = await page.goto('/', { waitUntil: 'domcontentloaded' });
  expect(response?.ok()).toBe(true);
  await expect(page.getByRole('link', { name: 'Bluebelly Dashboard', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Bluebelly command', exact: true })).toBeVisible();
});

test('technical scan renders the matrix and supports market-group navigation', async ({ page }) => {
  const response = await page.goto('/market-tools?view=technical-scan', { waitUntil: 'domcontentloaded' });
  expect(response?.ok()).toBe(true);
  await expect(page.getByRole('heading', { name: 'Inside or breaking out?' })).toBeVisible();
  const groups = page.getByRole('navigation', { name: 'Market group' });
  await expect(groups).toBeVisible();
  for (const heading of ['4H', 'D', 'W', 'M']) {
    await expect(page.getByRole('columnheader', { name: heading, exact: true })).toBeVisible();
  }
  await groups.getByRole('link', { name: 'Metals', exact: true }).click();
  await expect(page).toHaveURL(/group=Metals/);
  await expect(page.getByRole('heading', { name: /^Metals · \d+ instruments$/ })).toBeVisible();
});
