import { expect, test } from '@playwright/test';

test('just the repository name connects to the token owner, and a wrong one says what to check', async ({ page }) => {
  await page.route('https://api.github.com/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/user') return route.fulfill({ json: { login: 'me' } });
    if (path === '/repos/me/my-notes') return route.fulfill({ json: { private: true, permissions: { push: true } } });
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'GitHub', exact: true }).click();

  await page.getByLabel('Repository').fill('wrong');
  await page.getByLabel('Access token').fill('github_pat_x');
  await page.getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByRole('alert')).toContainText("token's Repository access");

  await page.getByLabel('Repository').fill('my-notes');
  await page.getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByText('Connected to me/my-notes')).toBeVisible();
});
