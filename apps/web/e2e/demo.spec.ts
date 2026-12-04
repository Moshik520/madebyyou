import { expect, test } from '@playwright/test';

/**
 * Someone who opens the site from the link on the CV gets into the design chat
 * in one click, as a guest, and the visit is tagged with where it came from.
 */
test('the demo button opens the chat as a guest and keeps the ref', async ({ page }) => {
  await page.goto('/?ref=cv');

  const guestRequest = page.waitForRequest('**/api/auth/guest');
  await page.getByRole('button', { name: 'נסו את הדמו בלי הרשמה' }).click();

  expect((await guestRequest).postDataJSON()).toEqual({ ref: 'cv' });

  await expect(page).toHaveURL(/\/design\/[0-9a-f-]+$/);
  await expect(page.getByText('שלום, אורח')).toBeVisible();
});

test('starting a design signed out offers the guest demo or signing in', async ({ page }) => {
  await page.goto('/products/ceramic-mug/design');

  await expect(page.getByRole('heading', { name: 'כדי לעצב צריך חשבון' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'התחברות' })).toHaveAttribute('href', '/login');

  await page.getByRole('button', { name: 'נסו כאורח' }).click();

  await expect(page).toHaveURL(/\/design\/[0-9a-f-]+$/);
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
