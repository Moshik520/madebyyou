import type { Locator, Page } from '@playwright/test';

export class DesignerPage {
  readonly page: Page;
  readonly title: Locator;
  readonly messageInput: Locator;
  readonly sendButton: Locator;
  readonly closedNotice: Locator;
  readonly newChatLink: Locator;

  constructor(page: Page) {
    this.page = page;
    this.title = page.getByRole('heading', { name: 'סוכן העיצוב' });
    this.messageInput = page.getByLabel('הודעה');
    this.sendButton = page.getByRole('button', { name: 'שליחה' });
    this.closedNotice = page.getByText("הצ'אט פתוח כרגע לחשבונות מאושרים בלבד");
    this.newChatLink = page.getByRole('link', { name: "צ'אט חדש" });
  }

  modeButton(name: 'ליצור מאפס' | 'להעלות תמונה שלי' | 'רק טקסט'): Locator {
    return this.page.getByRole('button', { name });
  }

  async send(message: string) {
    await this.messageInput.fill(message);
    await this.sendButton.click();
  }
}
