import { test, expect } from '@fixtures/app.fixture';
import { Wave3DataBuilder } from '@data/wave3.builder';

test.use({ storageState: '.auth/standard.json' });

test.describe('OrangeHRM Directory Module [@smoke @regression]', () => {
  test('Directory displays filter heading and populated employee cards @p0 @smoke', async ({ directoryPage }) => {
    const data = Wave3DataBuilder.directory();
    await test.step('Open Employee Directory', async () => {
      await directoryPage.open();
    });
    await test.step('Verify Directory topbar, filter heading, and employee cards', async () => {
      await expect(directoryPage.topbar.pageTitleHeading).toContainText(data.topbarTitle);
      await expect(directoryPage.filterHeading).toContainText(data.filterHeading);
      await expect(directoryPage.directoryCards.first()).toBeVisible();
    });
  });

  test('Selecting a Directory employee card opens the profile detail panel @regression', async ({ directoryPage }) => {
    await test.step('Open Directory and select the first employee card', async () => {
      await directoryPage.open();
      await directoryPage.directoryCards.first().click();
    });
    await test.step('Verify corporate directory detail panel is visible', async () => {
      await expect(directoryPage.detailCard).toBeVisible();
    });
  });

  // See defects/DEFECT-20261129-directory-reset-fails-to-clear-employee-name-aut.md
  test.skip('Reset action clears Employee Name hint filter in Directory @regression', async ({ directoryPage }) => {
    const data = Wave3DataBuilder.directory();
    await test.step('Enter hint query and reset Directory filters', async () => {
      await directoryPage.open();
      await directoryPage.employeeHintInput.fill(data.sampleHintQuery);
      await directoryPage.resetButton.click();
    });
    await test.step('Verify Employee Name hint input is cleared', async () => {
      await expect(directoryPage.employeeHintInput).toHaveValue('');
    });
  });

  test('Directory Search action retains employee card grid @regression', async ({ directoryPage }) => {
    await test.step('Open Directory and execute Search', async () => {
      await directoryPage.open();
      await directoryPage.searchButton.click();
    });
    await test.step('Verify Directory cards remain visible after Search', async () => {
      await expect(directoryPage.directoryCards.first()).toBeVisible();
    });
  });
});
