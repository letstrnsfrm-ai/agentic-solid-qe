import type { Locator, Page } from '@playwright/test';
import { TopbarComponent } from '@components/topbar.component';

/**
 * OrangeHRM Buzz Newsfeed Page Object (SRP: <= 250 lines, zero expect()).
 */
export class BuzzPage {
  readonly topbar: TopbarComponent;
  readonly composerInput: Locator;
  readonly postButton: Locator;
  readonly sharePhotosButton: Locator;
  readonly shareVideoButton: Locator;
  readonly mostRecentButton: Locator;
  readonly mostLikedButton: Locator;
  readonly mostCommentedButton: Locator;
  readonly shareDialog: Locator;
  readonly closeDialogButton: Locator;

  constructor(private readonly page: Page) {
    this.topbar = new TopbarComponent(page);
    this.composerInput = page.getByPlaceholder("What's on your mind?");
    this.postButton = page.getByRole('button', { name: 'Post', exact: true });
    this.sharePhotosButton = page.getByRole('button', { name: 'Share Photos', exact: true });
    this.shareVideoButton = page.getByRole('button', { name: 'Share Video', exact: true });
    this.mostRecentButton = page.getByRole('button', { name: /Most Recent Posts/i });
    this.mostLikedButton = page.getByRole('button', { name: /Most Liked Posts/i });
    this.mostCommentedButton = page.getByRole('button', { name: /Most Commented Posts/i });
    this.shareDialog = page.getByRole('dialog');
    this.closeDialogButton = this.shareDialog.locator('button.oxd-dialog-close-button');
  }

  async open(): Promise<void> {
    await this.page.goto('/web/index.php/buzz/viewBuzz');
  }
}
