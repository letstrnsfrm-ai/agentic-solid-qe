import { test, expect } from '@fixtures/app.fixture';
import { Wave3DataBuilder } from '@data/wave3.builder';

test.use({ storageState: '.auth/standard.json' });

test.describe('OrangeHRM Buzz Newsfeed Module [@smoke @regression]', () => {
  test('Buzz newsfeed renders topbar, composer input, and Post action @p0 @smoke', async ({ buzzPage }) => {
    const data = Wave3DataBuilder.buzz();
    await test.step('Open Buzz Newsfeed', async () => {
      await buzzPage.open();
    });
    await test.step('Verify Buzz topbar, post composer, and Post action', async () => {
      await expect(buzzPage.topbar.pageTitleHeading).toContainText(data.topbarTitle);
      await expect(buzzPage.composerInput).toBeVisible();
      await expect(buzzPage.postButton).toBeVisible();
    });
  });

  test('Buzz sort filters display Most Recent, Most Liked, and Most Commented options @regression', async ({
    buzzPage,
  }) => {
    await test.step('Open Buzz Newsfeed and inspect feed sort controls', async () => {
      await buzzPage.open();
      await expect(buzzPage.mostRecentButton).toBeVisible();
      await expect(buzzPage.mostLikedButton).toBeVisible();
      await expect(buzzPage.mostCommentedButton).toBeVisible();
    });
  });

  test('Share Photos action opens Share Photos modal and closes cleanly @regression', async ({ buzzPage }) => {
    const data = Wave3DataBuilder.buzz();
    await test.step('Open Buzz and launch Share Photos modal', async () => {
      await buzzPage.open();
      await buzzPage.sharePhotosButton.click();
    });
    await test.step('Verify Share Photos dialog renders and closes cleanly', async () => {
      await expect(buzzPage.shareDialog).toBeVisible();
      await expect(buzzPage.shareDialog).toContainText(data.sharePhotosTitle);
      await buzzPage.closeDialogButton.click();
      await expect(buzzPage.shareDialog).toBeHidden();
    });
  });

  test('Share Video action is available in the Buzz composer toolbar @regression', async ({ buzzPage }) => {
    await test.step('Open Buzz Newsfeed and verify Share Video control', async () => {
      await buzzPage.open();
      await expect(buzzPage.shareVideoButton).toBeVisible();
    });
  });
});
