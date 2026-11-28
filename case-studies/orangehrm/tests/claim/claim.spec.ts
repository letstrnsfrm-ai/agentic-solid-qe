import { test, expect } from '@fixtures/app.fixture';
import { DashboardPage } from '@pages/dashboard.page';
import { ClaimPage } from '@pages/claim.page';
import { SideNav } from '@components/side-nav.component';

// Page loads through the sandbox egress proxy take ~8-12s each, so tests
// exceed Playwright's 30s default test timeout under parallel load. 60s
// keeps the suite green without touching any assertion or the shared config.
test.setTimeout(60_000);

test.describe('Claim @smoke', () => {
  test('Employee Claims list loads with a record count @p0', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const claim = new ClaimPage(page);
    await test.step('Open Claim from the side navigation', async () => {
      await dashboard.open();
      await nav.goTo('Claim');
      await expect(claim.heading).toBeVisible();
    });
    await test.step('Employee Claims list and record count are shown', async () => {
      await expect(claim.filterTitle).toBeVisible();
      await expect(claim.recordCount).toContainText(/\(\d+\) Records? Found/);
      await expect(claim.dataRows.nth(1)).toBeVisible();
      await expect(claim.tableHeaders.filter({ hasText: 'Reference Id' }).first()).toBeVisible();
    });
  });

  test('search by reference id returns the matching claim @smoke', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const claim = new ClaimPage(page);
    let referenceId = '';
    await test.step('Read the first claim reference id from the list', async () => {
      await dashboard.open();
      await nav.goTo('Claim');
      referenceId = await claim.firstReferenceId();
      expect(referenceId.length).toBeGreaterThan(0);
    });
    await test.step('Search by that reference id', async () => {
      await claim.searchByReferenceId(referenceId);
    });
    await test.step('Only the matching claim is listed', async () => {
      await expect(claim.recordCount).toContainText('(1) Record Found');
      const listedId = await claim.firstReferenceId();
      expect(listedId).toBe(referenceId);
    });
  });

  test('Assign Claim form opens @smoke', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const claim = new ClaimPage(page);
    await test.step('Open the Assign Claim form', async () => {
      await dashboard.open();
      await nav.goTo('Claim');
      await claim.openAssignClaim();
    });
    await test.step('Assign Claim form fields and actions are shown', async () => {
      await expect(page).toHaveURL(/claim\/assignClaim/);
      await expect(claim.createClaimHeading).toBeVisible();
      for (const label of ['Employee Name', 'Event', 'Currency', 'Remarks']) {
        await expect(claim.formLabel(label)).toBeVisible();
      }
      await expect(claim.createButton).toBeVisible();
      await expect(claim.cancelButton).toBeVisible();
    });
  });

  test('Submit Claim form opens @regression', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const claim = new ClaimPage(page);
    await test.step('Open the Submit Claim form', async () => {
      await dashboard.open();
      await nav.goTo('Claim');
      await claim.openSubmitClaim();
    });
    await test.step('Submit Claim form fields and actions are shown', async () => {
      await expect(page).toHaveURL(/claim\/submitClaim/);
      await expect(claim.createClaimHeading).toBeVisible();
      for (const label of ['Event', 'Currency', 'Remarks']) {
        await expect(claim.formLabel(label)).toBeVisible();
      }
      await expect(claim.createButton).toBeVisible();
      await expect(claim.cancelButton).toBeVisible();
    });
  });
});
