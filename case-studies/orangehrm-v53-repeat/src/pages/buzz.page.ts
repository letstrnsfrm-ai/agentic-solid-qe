import type { Locator, Page } from '@playwright/test';

/**
 * Buzz page orchestrator (Newsfeed, post filters, composer).
 * Locators and actions only — no assertions.
 *
 * The Post button in the composer carries no disabled state in the live UI
 * (no `disabled` attribute, no `aria-disabled`, class unchanged with empty
 * or filled text — verified by DOM probe 28 Nov 2026 and re-probed 5 Dec
 * 2026: buzzPostDisabledEmpty=false), so no isPostButtonDisabled() helper
 * is offered here. Buzz tests never post.
 */
export class BuzzPage {
  readonly heading: Locator;
  readonly newsfeedTitle: Locator;
  readonly newsfeed: Locator;
  readonly composerTextarea: Locator;
  readonly postButton: Locator;
  readonly mostRecentButton: Locator;
  readonly mostLikedButton: Locator;
  readonly mostCommentedButton: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.locator('h6.oxd-text', { hasText: 'Buzz' });
    this.newsfeedTitle = page.locator('.orangehrm-buzz-newsfeed-title');
    this.newsfeed = page.locator('.orangehrm-buzz-newsfeed');
    this.composerTextarea = page.locator('textarea.oxd-buzz-post-input');
    this.postButton = page.locator('.orangehrm-buzz-create-post button.oxd-button', { hasText: 'Post' });
    this.mostRecentButton = page.locator('button.oxd-button', { hasText: 'Most Recent Posts' });
    this.mostLikedButton = page.locator('button.oxd-button', { hasText: 'Most Liked Posts' });
    this.mostCommentedButton = page.locator('button.oxd-button', { hasText: 'Most Commented Posts' });
  }

  async open(): Promise<void> {
    await this.page.goto('/web/index.php/buzz/viewBuzz');
  }

  /** Click the "What's on your mind?" box to expand the composer. Creates nothing. */
  async openComposer(): Promise<void> {
    await this.composerTextarea.click();
  }

  async showMostRecent(): Promise<void> {
    await this.mostRecentButton.click();
  }

  async showMostLiked(): Promise<void> {
    await this.mostLikedButton.click();
  }

  /** The active filter carries the `label-warn` button style; the rest are `text` style. */
  async isFilterActive(filterName: string): Promise<boolean> {
    const className = await this.page
      .locator('button.oxd-button', { hasText: filterName })
      .first()
      .evaluate((el) => el.className);
    return className.includes('label-warn');
  }
}
