import { test, expect } from '@fixtures/app.fixture';
import type { Page } from '@playwright/test';
import { TimePage } from '@pages/time.page';
import { SideNav } from '@components/side-nav.component';

/**
 * Load the app shell (Dashboard) first, then reach Time through the side
 * navigation — the nav does not exist until a page has loaded. The goto
 * uses 60s because the config's 15s navigation timeout is too tight for
 * the shared demo under load; the explicit wait then lets the shell mount
 * (~10s) before the nav is touched, and the heading wait lets the
 * Timesheets page mount after the click.
 */
async function openTimeModule(page: Page): Promise<void> {
  await page.goto('/web/index.php/dashboard/index', { timeout: 60000 });
  await page
    .locator('.oxd-sidepanel-body .oxd-main-menu-item')
    .first()
    .waitFor({ state: 'visible', timeout: 60000 });
  await new SideNav(page).goTo('Time');
  await page
    .locator('h6.oxd-text', { hasText: 'Time' })
    .first()
    .waitFor({ state: 'visible', timeout: 60000 });
}

test.describe('Timesheets @smoke', () => {
  // Probed 28 Nov 2026: the demo is slow under load (shell mounts ~10s
  // after goto; hint API can take 60s), so tests get 120s each, and
  // transient demo/proxy failures (ERR_TIMED_OUT, ERR_EMPTY_RESPONSE)
  // get 2 retries. Assertions are unchanged.
  test.setTimeout(120_000);
  test.describe.configure({ retries: 2 });

  test('Timesheets page loads with records @p0', async ({ page }) => {
    const time = new TimePage(page);
    await test.step('Open Time via the side navigation', async () => {
      await openTimeModule(page);
      await expect(time.heading).toBeVisible();
    });
    await test.step('Timesheets show records', async () => {
      await expect(time.employeeNameInput).toBeVisible();
      await expect(time.filterViewButton).toBeVisible();
      await expect(time.recordCount).toBeVisible();
      // Shared demo: timesheet counts move, so assert by pattern.
      await expect(time.recordCount).toHaveText(/\(\d+\) Records? Found|No Records Found/);
      await expect(time.headerCell('Employee Name')).toBeVisible();
      await expect(time.headerCell('Timesheet Period')).toBeVisible();
      await expect(time.tableRows.first()).toBeVisible();
    });
  });

  test('View a timesheet opens its detail page @smoke', async ({ page }) => {
    const time = new TimePage(page);
    await test.step('Open Employee Timesheets', async () => {
      await openTimeModule(page);
      await expect(time.heading).toBeVisible();
      await expect(time.tableRows.first()).toBeVisible();
    });
    await test.step('Open the first timesheet', async () => {
      await time.viewFirstTimesheet();
      await expect(page).toHaveURL(/time\/viewTimesheet\/employeeId\/\d+/);
    });
    await test.step('Timesheet detail loads', async () => {
      await expect(time.detailEditButton).toBeVisible();
      await expect(time.detailDateInput).toBeVisible();
      await expect(time.tableHeaders.filter({ hasText: 'Performed By' }).first()).toBeVisible();
      await expect(time.tableHeaders.filter({ hasText: 'Comment' }).first()).toBeVisible();
    });
  });

  test('Attendance Punch In/Out page loads @smoke', async ({ page }) => {
    const time = new TimePage(page);
    await test.step('Open Time via the side navigation', async () => {
      await openTimeModule(page);
      await expect(time.heading).toBeVisible();
    });
    await test.step('Open Punch In/Out', async () => {
      await time.openPunchInOut();
      await expect(time.punchHeading).toBeVisible();
    });
    await test.step('Punch form shows the current punch action (nothing is punched)', async () => {
      await expect(time.punchDateLabel).toBeVisible();
      await expect(time.punchTimeLabel).toBeVisible();
      await expect(time.punchNoteLabel).toBeVisible();
      await expect(time.punchDateInput).toBeVisible();
      await expect(time.punchTimeInput).toBeVisible();
      // Button reads In when punched out and Out when punched in — the
      // shared demo's state moves, so accept either. The label carries
      // surrounding spaces (' In '), so the pattern allows them.
      await expect(time.punchButton).toHaveText(/^\s*(In|Out)\s*$/);
    });
  });

  test('My Timesheet page loads @p0', async ({ page }) => {
    const time = new TimePage(page);
    await test.step('Open Time via the side navigation', async () => {
      await openTimeModule(page);
      await expect(time.heading).toBeVisible();
    });
    await test.step('Open My Timesheet', async () => {
      await time.openMyTimesheet();
      await expect(time.pageTitle).toContainText('Timesheets');
    });
    await test.step('My Timesheet controls are present', async () => {
      await expect(time.myTimesheetDateInput).toBeVisible();
      await expect(time.myTimesheetEditButton).toBeVisible();
      await expect(time.myTimesheetSubmitButton).toBeVisible();
    });
  });
});

test.describe('Time project info and reports @regression', () => {
  test.setTimeout(120_000);
  test.describe.configure({ retries: 2 });

  test('Project Info Customers page loads with records @smoke', async ({ page }) => {
    const time = new TimePage(page);
    await test.step('Open Time via the side navigation', async () => {
      await openTimeModule(page);
      await expect(time.heading).toBeVisible();
    });
    await test.step('Open Customers', async () => {
      await time.openCustomers();
      await expect(time.addButton).toBeVisible();
    });
    await test.step('Customers list loads', async () => {
      await expect(time.recordCount).toBeVisible();
      await expect(time.recordCount).toHaveText(/\(\d+\) Records? Found|No Records Found/);
      await expect(time.headerCell('Name')).toBeVisible();
      await expect(time.headerCell('Description')).toBeVisible();
      await expect(time.tableRows.first()).toBeVisible();
    });
  });

  test('Project Info Projects page loads with records @smoke', async ({ page }) => {
    const time = new TimePage(page);
    await test.step('Open Time via the side navigation', async () => {
      await openTimeModule(page);
      await expect(time.heading).toBeVisible();
    });
    await test.step('Open Projects', async () => {
      await time.openProjects();
      await expect(time.customerNameInput).toBeVisible();
      await expect(time.projectInput).toBeVisible();
      await expect(time.projectAdminInput).toBeVisible();
      await expect(time.searchButton).toBeVisible();
    });
    await test.step('Projects list loads', async () => {
      await expect(time.recordCount).toBeVisible();
      await expect(time.recordCount).toHaveText(/\(\d+\) Records? Found|No Records Found/);
      await expect(time.headerCell('Customer Name')).toBeVisible();
      await expect(time.headerCell('Project Admins')).toBeVisible();
      await expect(time.tableRows.first()).toBeVisible();
    });
  });

  test('Reports page loads with its criteria form @regression', async ({ page }) => {
    const time = new TimePage(page);
    await test.step('Open Time via the side navigation', async () => {
      await openTimeModule(page);
      await expect(time.heading).toBeVisible();
    });
    await test.step('Open Employee Reports', async () => {
      await time.openEmployeeReports();
      await expect(time.pageTitle).toContainText('Reports');
    });
    await test.step('Report criteria form is present', async () => {
      await expect(time.reportEmployeeInput).toBeVisible();
      await expect(time.reportProjectInput).toBeVisible();
      await expect(time.reportViewButton).toBeVisible();
    });
  });

  test('Timesheets can be searched by employee name @regression', async ({ page }) => {
    const time = new TimePage(page);
    let employeeName = '';
    let picked = '';
    await test.step('Open Employee Timesheets', async () => {
      await openTimeModule(page);
      await expect(time.heading).toBeVisible();
      await expect(time.tableRows.first()).toBeVisible();
    });
    await test.step('Read the first timesheet owner', async () => {
      // The demo renames employees without warning, so the search uses
      // the name actually listed on the page, not a hardcoded one.
      employeeName = await time.firstRowEmployeeName();
      expect(employeeName.length).toBeGreaterThan(0);
    });
    await test.step('Search by that employee', async () => {
      // pickEmployee returns the name exactly as the app renders it
      // (double-spaced when there is no middle name).
      picked = await time.searchTimesheetsByEmployee(employeeName);
    });
    await test.step('That employee’s timesheet opens', async () => {
      // The filter View opens the employee's current-week timesheet
      // detail (probed 28 Nov 2026); the detail title shows first and
      // last name only, so match on the first name token.
      await expect(page).toHaveURL(/time\/viewTimesheet\/employeeId\/\d+/);
      await expect(time.detailHeading).toContainText(picked.split(/\s+/)[0]);
      await expect(time.detailEditButton).toBeVisible();
    });
  });
});
