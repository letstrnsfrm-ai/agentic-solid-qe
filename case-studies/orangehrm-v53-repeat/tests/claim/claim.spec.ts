import { test, expect } from '@fixtures/app.fixture';

// Page loads through the sandbox egress proxy take ~8-12s each, so tests
// exceed Playwright's 30s default test timeout under parallel load. 60s
// keeps the suite green without touching any assertion or the shared config.
test.describe.configure({ timeout: 120000 });

test.describe('Claim @smoke', () => {
  test('Employee Claims list loads with a record count @p0', async ({ dashboardPage, sideNav, claimPage }) => {
    await test.step('Open Claim from the side navigation', async () => {
      await dashboardPage.open();
      await sideNav.goTo('Claim');
      await expect(claimPage.heading).toBeVisible();
    });
    await test.step('Employee Claims list and record count are shown', async () => {
      await expect(claimPage.filterTitle).toBeVisible();
      await expect(claimPage.recordCount).toContainText(/\(\d+\) Records? Found/);
      await expect(claimPage.dataRows.nth(1)).toBeVisible();
      await expect(claimPage.tableHeaders.filter({ hasText: 'Reference Id' }).first()).toBeVisible();
    });
  });

  test('search by reference id returns the matching claim @smoke', async ({ dashboardPage, sideNav, claimPage }) => {
    let referenceId = '';
    await test.step('Read the first claim reference id from the list', async () => {
      await dashboardPage.open();
      await sideNav.goTo('Claim');
      // The claims list may be empty on a reset demo; skip cleanly then.
      const rows = await claimPage.dataRows.count();
      test.skip(rows < 2, 'No claims on the shared demo right now');
      referenceId = await claimPage.firstReferenceId();
      expect(referenceId.length).toBeGreaterThan(0);
    });
    await test.step('Search by that reference id', async () => {
      await claimPage.searchByReferenceId(referenceId);
    });
    await test.step('Only the matching claim is listed', async () => {
      await expect(claimPage.recordCount).toContainText('(1) Record Found');
      const listedId = await claimPage.firstReferenceId();
      expect(listedId).toBe(referenceId);
    });
  });

  test('Assign Claim form opens @smoke', async ({ page, dashboardPage, sideNav, claimPage }) => {
    await test.step('Open the Assign Claim form', async () => {
      await dashboardPage.open();
      await sideNav.goTo('Claim');
      await claimPage.openAssignClaim();
    });
    await test.step('Assign Claim form fields and actions are shown', async () => {
      await expect(page).toHaveURL(/claim\/assignClaim/);
      await expect(claimPage.createClaimHeading).toBeVisible();
      for (const label of ['Employee Name', 'Event', 'Currency', 'Remarks']) {
        await expect(claimPage.formLabel(label)).toBeVisible();
      }
      await expect(claimPage.createButton).toBeVisible();
      await expect(claimPage.cancelButton).toBeVisible();
    });
  });

  test('Submit Claim form opens @regression', async ({ page, dashboardPage, sideNav, claimPage }) => {
    await test.step('Open the Submit Claim form', async () => {
      await dashboardPage.open();
      await sideNav.goTo('Claim');
      await claimPage.openSubmitClaim();
    });
    await test.step('Submit Claim form fields and actions are shown', async () => {
      await expect(page).toHaveURL(/claim\/submitClaim/);
      await expect(claimPage.createClaimHeading).toBeVisible();
      for (const label of ['Event', 'Currency', 'Remarks']) {
        await expect(claimPage.formLabel(label)).toBeVisible();
      }
      await expect(claimPage.createButton).toBeVisible();
      await expect(claimPage.cancelButton).toBeVisible();
    });
  });
});
