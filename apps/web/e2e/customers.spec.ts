import { expect, test } from '@playwright/test';

/**
 * The page lists whatever customers shared. The list is stubbed so the test
 * checks our page, not what happens to be in the database.
 */
const post = {
  id: 'stub-post',
  designVersionId: 'stub-version',
  text: 'הכנתי ספל לאבא שלי ליום ההולדת, והוא לא מפסיק לשתות ממנו.',
  authorName: 'דנה',
  productName: 'Ceramic Mug 11oz',
  productSlug: 'ceramic-mug',
  imageUrl: '/how/6-order.webp',
  createdAt: '2026-01-01T00:00:00.000Z',
};

test('the customers page shows shared designs with the first name only', async ({ page }) => {
  await page.route('**/api/showcase', (route) => route.fulfill({ json: { posts: [post] } }));

  await page.goto('/');
  await page
    .getByRole('navigation', { name: 'ניווט ראשי' })
    .getByRole('link', { name: 'הלקוחות שלנו' })
    .click();

  await expect(page.getByRole('heading', { name: 'הלקוחות שלנו' })).toBeVisible();
  await expect(page.getByText(post.text)).toBeVisible();
  await expect(page.getByText('דנה', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ceramic Mug 11oz' })).toHaveAttribute(
    'href',
    '/products/ceramic-mug',
  );
  // A visitor cannot remove anyone's post.
  await expect(page.getByRole('button', { name: 'הסרה' })).toHaveCount(0);
});

test('the customers page invites designing when nothing is shared yet', async ({ page }) => {
  await page.route('**/api/showcase', (route) => route.fulfill({ json: { posts: [] } }));

  await page.goto('/customers');

  await expect(page.getByText('עוד אין כאן עיצובים')).toBeVisible();
  await expect(page.getByRole('link', { name: 'להתחיל לעצב' })).toBeVisible();
});
