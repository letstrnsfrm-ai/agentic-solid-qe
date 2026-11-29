import { test, expect } from '@fixtures/app.fixture';
import { OrangeHrmDataBuilder } from '@data/orangehrm.builder';

test.use({ storageState: '.auth/standard.json' });

test.describe('OrangeHRM Dashboard & Navigation [@smoke @regression]', () => {
  test('sidebar renders all 12 top-level modules for Admin @p0 @smoke', async ({ dashboardPage }) => {
    const data = OrangeHrmDataBuilder.dashboardExpectations();
    await test.step('Open Dashboard as authenticated Admin', async () => {
      await dashboardPage.open();
    });
    await test.step('Verify Dashboard heading and 12 sidebar navigation links', async () => {
      await expect(dashboardPage.topbar.pageTitleHeading).toContainText(data.heading);
      await expect(dashboardPage.sidebar.menuLinks).toHaveCount(data.expectedModuleCount);
    });
  });

  test('sidebar search filters navigation menu to matching module @smoke @regression', async ({ dashboardPage }) => {
    const data = OrangeHrmDataBuilder.dashboardExpectations();
    await test.step('Open Dashboard and filter sidebar by PIM', async () => {
      await dashboardPage.open();
      await dashboardPage.sidebar.filterMenu(data.sidebarSearchQuery);
    });
    await test.step('Verify only PIM navigation link remains visible', async () => {
      await expect(dashboardPage.sidebar.menuLinks).toHaveCount(1);
      await expect(dashboardPage.sidebar.moduleLink(data.sidebarSearchQuery)).toBeVisible();
    });
  });

  test('Dashboard displays Quick Launch actions and widget cards @regression', async ({ dashboardPage }) => {
    const data = OrangeHrmDataBuilder.dashboardExpectations();
    await test.step('Open Dashboard and inspect widget cards', async () => {
      await dashboardPage.open();
      await expect(dashboardPage.widgetCards.first()).toBeVisible();
    });
    await test.step('Verify key Quick Launch action buttons are visible', async () => {
      for (const action of data.quickLaunchActions) {
        await expect(dashboardPage.quickLaunchButton(action)).toBeVisible();
      }
    });
  });

  test('Topbar user menu opens About dialog and closes cleanly @regression', async ({ dashboardPage }) => {
    const data = OrangeHrmDataBuilder.dashboardExpectations();
    await test.step('Open About dialog from Topbar user menu', async () => {
      await dashboardPage.open();
      await dashboardPage.topbar.openAboutModal();
    });
    await test.step('Verify About modal content and dismiss dialog', async () => {
      await expect(dashboardPage.topbar.aboutDialog).toBeVisible();
      await expect(dashboardPage.topbar.aboutDialog).toContainText(data.aboutModalTitle);
      await dashboardPage.topbar.aboutCloseButton.click();
      await expect(dashboardPage.topbar.aboutDialog).toBeHidden();
    });
  });
});
