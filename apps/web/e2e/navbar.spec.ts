import { expect, test } from '@playwright/test';
import { Navbar } from './pages/Navbar';

test('the navbar links scroll to their section, from any page', async ({ page }) => {
  const navbar = new Navbar(page);

  await page.goto('/');
  await navbar.howItWorksLink.click();
  await expect(page.locator('#how')).toBeInViewport();

  // From another page the link goes home first, then scrolls.
  await page.goto('/cart');
  await navbar.productsLink.click();
  await expect(page).toHaveURL(/\/#products$/);
  await expect(page.locator('#products')).toBeInViewport();
});

test('the how-it-works section walks through six steps with screenshots', async ({ page }) => {
  await page.goto('/#how');

  const steps = page.locator('#how li');
  await expect(steps).toHaveCount(6);
  await expect(steps.first().locator('img')).toHaveAttribute('src', '/how/1-product.webp');

  const response = await page.request.get('/how/6-order.webp');
  expect(response.ok()).toBe(true);
});
