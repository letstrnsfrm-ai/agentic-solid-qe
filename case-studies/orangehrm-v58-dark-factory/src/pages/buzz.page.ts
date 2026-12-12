import type { Locator, Page } from '@playwright/test';

export class BuzzPage {
  readonly composer: Locator;
  readonly postButton: Locator;
  private readonly posts: Locator;

  constructor(private readonly page: Page) {
    this.composer = page.locator('textarea').first();
    this.postButton = page.getByRole('button', { name: 'Post', exact: true }).first();
    this.posts = page.locator('.orangehrm-buzz-post');
  }

  async goto(): Promise<void> {
    await this.page.goto('/web/index.php/buzz/viewBuzz');
    await this.composer.waitFor({ state: 'visible', timeout: 20_000 });
  }

  async headingText(): Promise<string> {
    const h = this.page.getByText('Buzz Newsfeed').first();
    await h.waitFor({ state: 'visible', timeout: 20_000 });
    return ((await h.textContent()) ?? '').trim();
  }

  async sortOptions(): Promise<string[]> {
    const buttons = this.page.getByRole('button', { name: /Most (Recent|Liked|Commented) Posts/ });
    await buttons.first().waitFor({ state: 'visible', timeout: 20_000 });
    return (await buttons.allTextContents()).map((t) => t.trim()).filter(Boolean);
  }

  async activateSort(name: string): Promise<string> {
    const btn = this.page.getByRole('button', { name }).first();
    await btn.click();
    await this.page.waitForFunction(
      (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
      800,
    );
    return (await btn.getAttribute('class')) ?? '';
  }

  async feedState(): Promise<string> {
    const empty = this.page.getByText('No Posts Available');
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      if ((await this.posts.count()) > 0) return 'posts';
      if (await empty.isVisible().catch(() => false)) return 'empty';
      await this.page.waitForFunction(
        (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
        400,
      );
    }
    return 'unknown';
  }

  async postCount(): Promise<number> {
    return this.posts.count();
  }

  async typeInComposer(text: string): Promise<void> {
    await this.composer.click();
    await this.composer.fill(text);
  }

  async composerValue(): Promise<string> {
    return this.composer.inputValue();
  }

  async discardComposer(): Promise<void> {
    await this.composer.fill('');
  }

  async anniversariesVisible(): Promise<boolean> {
    const section = this.page.getByText('Upcoming Anniversaries').first();
    await section.scrollIntoViewIfNeeded().catch(() => undefined);
    return section.isVisible().catch(() => false);
  }
}
