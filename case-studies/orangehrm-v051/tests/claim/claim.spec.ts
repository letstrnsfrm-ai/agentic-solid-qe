import { test, expect } from '@fixtures/app.fixture';
import { Wave3DataBuilder } from '@data/wave3.builder';

test.use({ storageState: '.auth/standard.json' });

test.describe('OrangeHRM Claim Module [@smoke @regression]', () => {
  test('Employee Claims view renders filter heading and Search control @p0 @smoke', async ({ claimPage }) => {
    const data = Wave3DataBuilder.claim();
    await test.step('Open Employee Claims view', async () => {
      await claimPage.openEmployeeClaims();
    });
    await test.step('Verify Claim topbar, Employee Claims heading, and Search', async () => {
      await expect(claimPage.topbar.pageTitleHeading).toContainText(data.topbarTitle);
      await expect(claimPage.mainHeading).toContainText(data.employeeClaimsHeading);
      await expect(claimPage.searchButton).toBeVisible();
    });
  });

  test('Submit Claim form validates required Event and Currency on empty submit @regression', async ({ claimPage }) => {
    const data = Wave3DataBuilder.claim();
    await test.step('Open Submit Claim form and submit empty', async () => {
      await claimPage.openSubmitClaim();
      await expect(claimPage.mainHeading).toContainText(data.submitClaimHeading);
      await claimPage.createButton.click();
    });
    await test.step('Verify Required validation messages appear', async () => {
      await expect(claimPage.fieldErrors.first()).toHaveText(data.requiredMessage);
    });
  });

  test('My Claims view renders My Claims filter heading and Reset control @regression', async ({ claimPage }) => {
    const data = Wave3DataBuilder.claim();
    await test.step('Open My Claims view', async () => {
      await claimPage.openMyClaims();
    });
    await test.step('Verify My Claims heading and Reset action', async () => {
      await expect(claimPage.mainHeading).toContainText(data.myClaimsHeading);
      await expect(claimPage.resetButton).toBeVisible();
    });
  });

  test('Assign Claim form validates required fields on empty submission @regression', async ({ claimPage }) => {
    const data = Wave3DataBuilder.claim();
    await test.step('Open Assign Claim form and submit empty', async () => {
      await claimPage.openAssignClaim();
      await expect(claimPage.mainHeading).toContainText(data.assignClaimHeading);
      await claimPage.createButton.click();
    });
    await test.step('Verify Required validation messages appear', async () => {
      await expect(claimPage.fieldErrors.first()).toHaveText(data.requiredMessage);
    });
  });

  test('Claim Configuration Events view renders Events filter heading @regression', async ({ claimPage }) => {
    const data = Wave3DataBuilder.claim();
    await test.step('Open Claim Configuration Events view', async () => {
      await claimPage.openEvents();
    });
    await test.step('Verify Events heading and Search action', async () => {
      await expect(claimPage.mainHeading).toContainText(data.eventsHeading);
      await expect(claimPage.searchButton).toBeVisible();
    });
  });
});
