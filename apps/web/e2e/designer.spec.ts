import { expect, test } from './fixtures/auth';
import { CatalogPage } from './pages/CatalogPage';
import { DesignerPage } from './pages/DesignerPage';
import { ProductPage } from './pages/ProductPage';

/**
 * The design chat calls paid models, so it is open only to approved accounts.
 * A freshly registered test user is not approved, which the first test relies
 * on. The second one stands in for an approved user by stubbing the account
 * and the chat endpoints: what it checks is our chat UI, not a model's wording.
 */

const emptyConversation = {
  brief: {
    artworkSource: null,
    subject: null,
    style: null,
    colorPalette: [],
    mood: null,
    negative: null,
  },
  mode: null,
  purpose: null,
  purposeCategory: null,
  imageKind: null,
  currentVersionId: null,
  sourceImage: null,
  fontOptions: ['rubik', 'karantina', 'secular'],
  upgradeRoundsLeft: 2,
  messages: [],
  versions: [],
  upgradeRounds: [],
};

const afterIntake = {
  ...emptyConversation,
  purpose: 'מתנה לאבא',
  purposeCategory: 'GIFT',
  fontOptions: ['amatic', 'suez', 'rubik'],
  brief: { ...emptyConversation.brief, subject: 'geometric wolf' },
  messages: [
    {
      id: 'stub-user',
      role: 'USER',
      content: 'מתנה לאבא, זאב גיאומטרי',
      designVersionId: null,
      upgradeRoundId: null,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'stub-assistant',
      role: 'ASSISTANT',
      content: 'הבנתי: זאב גיאומטרי כמתנה לאבא. עכשיו אפשר לבחור איך להתחיל.',
      designVersionId: null,
      upgradeRoundId: null,
      createdAt: '2026-01-01T00:00:01.000Z',
    },
  ],
  turn: null,
  mentionsImage: true,
};

async function openDesigner(page: import('@playwright/test').Page) {
  const catalogPage = new CatalogPage(page);
  const productPage = new ProductPage(page);

  await catalogPage.goto();
  await catalogPage.openFirstProduct();
  await productPage.startDesigningLink.click();
  // The start page creates the design, then redirects to its own address.
  await page.waitForURL('**/design/**');
}

test('an account that is not approved can still use the chat', async ({
  signedInPage: page,
}) => {
  const designerPage = new DesignerPage(page);

  await openDesigner(page);

  // Unapproved accounts share the daily budget instead of being shut out.
  await expect(designerPage.title).toBeVisible();
});

test('after describing the idea, an approved user picks one of three paths', async ({
  signedInPage: page,
}) => {
  const designerPage = new DesignerPage(page);

  // Stand in for an approved account. The app reads the flag from /auth/me.
  await page.route('**/api/auth/me', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { user: Record<string, unknown> };
    await route.fulfill({ response, json: { user: { ...body.user, aiAccess: true } } });
  });
  await page.route('**/api/design-projects/*/conversation', (route) =>
    route.fulfill({ json: emptyConversation }),
  );
  await page.route('**/api/design-projects/*/messages', (route) =>
    route.fulfill({ status: 201, json: afterIntake }),
  );

  await page.reload();
  await openDesigner(page);

  await expect(designerPage.title).toBeVisible();
  await expect(designerPage.newChatLink).toBeVisible();

  await designerPage.send('מתנה לאבא, זאב גיאומטרי');

  await expect(page.getByText('עכשיו אפשר לבחור איך להתחיל')).toBeVisible();
  await expect(designerPage.modeButton('ליצור מאפס')).toBeVisible();
  await expect(designerPage.modeButton('להעלות תמונה שלי')).toBeVisible();
  await expect(designerPage.modeButton('רק טקסט')).toBeVisible();

  // Picking a path replaces the text box with buttons.
  await expect(designerPage.messageInput).toHaveCount(0);
});
