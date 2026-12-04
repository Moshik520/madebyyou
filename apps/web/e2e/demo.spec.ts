import { expect, test, type Page } from '@playwright/test';
import { RegisterPage } from './pages/RegisterPage';

/**
 * A visitor can use the design chat without an account. Behind the scenes the
 * chat runs on an anonymous session, but the site still treats them as signed
 * out, and the visit is tagged with where it came from.
 */

const DESIGN_URL = /\/design\/[0-9a-f-]+$/;

async function expectSignedOut(page: Page) {
  const navbar = page.getByRole('navigation', { name: 'ניווט ראשי' });
  await expect(navbar.getByRole('link', { name: 'התחברות' })).toBeVisible();
  await expect(navbar.getByRole('button', { name: 'התנתקות' })).toHaveCount(0);
  await expect(navbar.getByRole('link', { name: 'ההזמנות שלי' })).toHaveCount(0);
}

test('the demo button opens the chat without signing in and keeps the ref', async ({ page }) => {
  await page.goto('/?ref=cv');

  const sessionRequest = page.waitForRequest('**/api/auth/guest');
  await page.getByRole('button', { name: 'נסו את הדמו בלי הרשמה' }).click();

  expect((await sessionRequest).postDataJSON()).toEqual({ ref: 'cv' });

  await expect(page).toHaveURL(DESIGN_URL);
  await expectSignedOut(page);
});

test('starting a design signed out goes straight into the chat', async ({ page }) => {
  await page.goto('/products/ceramic-mug/design');

  await expect(page).toHaveURL(DESIGN_URL);
  await expectSignedOut(page);
});

test('a design started signed out moves to the account opened to order it', async ({ page }) => {
  await page.goto('/products/ceramic-mug/design');
  await expect(page).toHaveURL(DESIGN_URL);
  const designPath = new URL(page.url()).pathname;

  const projectId = designPath.split('/').pop()!;

  await page.goto(`/register?next=${encodeURIComponent(designPath)}`);

  // Back on the same design, which the new account can now open.
  const reload = page.waitForResponse(
    (r) => r.url().endsWith(`/api/design-projects/${projectId}`) && r.request().method() === 'GET',
  );
  await new RegisterPage(page).register(`anon-${Date.now()}@example.com`, 'password123');

  await expect(page).toHaveURL(designPath);
  expect((await reload).status()).toBe(200);
  await expect(page.getByRole('button', { name: 'התנתקות' })).toBeVisible();
});

test('a busy demo says so instead of failing silently', async ({ page }) => {
  await page.route('**/api/auth/guest', (route) =>
    route.fulfill({
      status: 429,
      json: { error: { code: 'TOO_MANY_GUESTS', message: 'הדמו עמוס כרגע. נסו שוב בעוד כמה דקות.' } },
    }),
  );

  await page.goto('/');
  await page.getByRole('button', { name: 'נסו את הדמו בלי הרשמה' }).click();

  await expect(page.getByRole('alert')).toHaveText('הדמו עמוס כרגע. נסו שוב בעוד כמה דקות.');
  await expect(page).toHaveURL('/');
});
