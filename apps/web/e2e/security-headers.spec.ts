import { expect, test, type Page } from '@playwright/test';

/**
 * The site runs under the same security headers as production (vite preview
 * reads security-headers.ts, which nginx is built from). These tests check the
 * headers are sent and that no page trips the Content Security Policy: a
 * policy too strict for the app would block a script, style, font or image,
 * and the page would break quietly.
 */

/** Records every CSP violation the page reports, from before it loads. */
async function watchCsp(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { cspViolations: string[] }).cspViolations = seen;
    document.addEventListener('securitypolicyviolation', (event) => {
      seen.push(`${event.violatedDirective} blocked ${event.blockedURI}`);
    });
  });

  return () =>
    page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations);
}

test('every page is served with the security headers', async ({ page }) => {
  const response = await page.goto('/');
  const headers = response!.headers();

  expect(headers['content-security-policy']).toContain("script-src 'self'");
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['strict-transport-security']).toContain('max-age=');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['referrer-policy']).toBeTruthy();
  expect(headers['permissions-policy']).toContain('camera=()');
});

test('no page breaks the Content Security Policy', async ({ page }) => {
  const violations = await watchCsp(page);

  for (const path of ['/', '/products/ceramic-mug', '/customers', '/cart', '/login']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    expect(await violations(), `on ${path}`).toEqual([]);
  }

  // The designer, with its editor fonts and mockup images.
  await page.goto('/products/ceramic-mug/design');
  await expect(page).toHaveURL(/\/design\/[0-9a-f-]+$/);
  await page.waitForLoadState('networkidle');
  expect(await violations(), 'in the designer').toEqual([]);
});
