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

test('tapping Upload twice uploads once, and a later tap uploads again', async ({ page }) => {
  let puts = 0;
  let sha: string | undefined;
  await page.route('https://api.github.com/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/repos/me/my-notes') return route.fulfill({ json: { private: true, permissions: { push: true } } });
    if (route.request().method() !== 'PUT') return route.fulfill({ status: 404, json: {} });
    puts++;
    await new Promise((resolve) => setTimeout(resolve, 300));
    // As GitHub does: a second new file at the same path clashes.
    if (sha) return route.fulfill({ status: 422, json: {} });
    sha = 'sha1';
    return route.fulfill({ json: { content: { sha } } });
  });
  await page.goto('/');
  await page.evaluate(async () => {
    localStorage.setItem('notes-live-github', JSON.stringify({ token: 'github_pat_x', repo: 'me/my-notes' }));
    const db = await import('/src/db/db.ts' as string);
    await db.putNotebook({ id: 'notebook-1', title: 'Maths', color: '#c96f5c', createdAt: 1, updatedAt: 1, objectCount: 0 });
  });
  await page.reload();
  const button = page.getByRole('button', { name: 'Upload Maths' });
  await button.evaluate((el: HTMLElement) => {
    el.click();
    el.click();
  });
  await expect(page.getByRole('status')).toHaveText('Uploaded "Maths" to GitHub.');
  // Long enough for a second upload to have clashed.
  await page.waitForTimeout(600);
  await expect(page.locator('.error-banner')).toBeHidden();
  await expect(page.getByRole('status')).toHaveText('Uploaded "Maths" to GitHub.');
  expect(puts).toBe(1);

  // This one fails, and the next must still be let through.
  for (const count of [2, 3]) {
    await button.click();
    await expect.poll(() => puts).toBe(count);
    await expect(page.locator('.error-banner')).toContainText('Could not upload');
  }
});
