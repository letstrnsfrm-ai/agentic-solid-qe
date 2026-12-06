import { test, expect } from '@fixtures/app.fixture';
import type { Page } from '@playwright/test';
import type { SideNav } from '@components/side-nav.component';

/**
 * Load the app shell (Dashboard) first, then reach Time through the side
 * navigation — the nav does not exist until a page has loaded. The goto
 * uses 60s because the config's 15s navigation timeout is too tight for
 * the shared demo under load; the explicit wait then lets the shell mount
 * (~10s) before the nav is touched, and the heading wait lets the
 * Timesheets page mount after the click.
 */
async function openTimeModule(page: Page, sideNav: SideNav): Promise<void> {
  await page.goto('/web/index.php/dashboard/index', { timeout: 60000 });
  await page
    .locator('.oxd-sidepanel-body .oxd-main-menu-item')
    .first()
    .waitFor({ state: 'visible', timeout: 60000 });
  await sideNav.goTo('Time');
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
  test.describe.configure({ timeout: 120000, retries: 2 });

  test('Timesheets page loads with records @p0', async ({ page, sideNav, timePage }) => {
    await test.step('Open Time via the side navigation', async () => {
      await openTimeModule(page, sideNav);
      await expect(timePage.heading).toBeVisible();
    });
    await test.step('Timesheets show records', async () => {
      await expect(timePage.employeeNameInput).toBeVisible();
      await expect(timePage.filterViewButton).toBeVisible();
      await expect(timePage.recordCount).toBeVisible();
      // Shared demo: timesheet counts move, so assert by pattern.
      await expect(timePage.recordCount).toHaveText(/\(\d+\) Records? Found|No Records Found/);
      await expect(timePage.headerCell('Employee Name')).toBeVisible();
      await expect(timePage.headerCell('Timesheet Period')).toBeVisible();
      await expect(timePage.tableRows.first()).toBeVisible();
    });
  });

  test('View a timesheet opens its detail page @smoke', async ({ page, sideNav, timePage }) => {
    await test.step('Open Employee Timesheets', async () => {
      await openTimeModule(page, sideNav);
      await expect(timePage.heading).toBeVisible();
      await expect(timePage.tableRows.first()).toBeVisible();
    });
    await test.step('Open the first timesheet', async () => {
      await timePage.viewFirstTimesheet();
      await expect(page).toHaveURL(/time\/viewTimesheet\/employeeId\/\d+/);
    });
    await test.step('Timesheet detail loads', async () => {
      await expect(timePage.detailEditButton).toBeVisible();
      await expect(timePage.detailDateInput).toBeVisible();
      await expect(timePage.tableHeaders.filter({ hasText: 'Performed By' }).first()).toBeVisible();
      await expect(timePage.tableHeaders.filter({ hasText: 'Comment' }).first()).toBeVisible();
    });
  });

  test('Attendance Punch In/Out page loads @smoke', async ({ page, sideNav, timePage }) => {
    await test.step('Open Time via the side navigation', async () => {
      await openTimeModule(page, sideNav);
      await expect(timePage.heading).toBeVisible();
    });
    await test.step('Open Punch In/Out', async () => {
      await timePage.openPunchInOut();
      await expect(timePage.punchHeading).toBeVisible();
    });
    await test.step('Punch form shows the current punch action (nothing is punched)', async () => {
      await expect(timePage.punchDateLabel).toBeVisible();
      await expect(timePage.punchTimeLabel).toBeVisible();
      await expect(timePage.punchNoteLabel).toBeVisible();
      await expect(timePage.punchDateInput).toBeVisible();
      await expect(timePage.punchTimeInput).toBeVisible();
      // Button reads In when punched out and Out when punched in — the
      // shared demo's state moves, so accept either. The label carries
      // surrounding spaces (' In '), so the pattern allows them.
      await expect(timePage.punchButton).toHaveText(/^\s*(In|Out)\s*$/);
    });
  });

  test('My Timesheet page loads @p0', async ({ page, sideNav, timePage }) => {
    await test.step('Open Time via the side navigation', async () => {
      await openTimeModule(page, sideNav);
      await expect(timePage.heading).toBeVisible();
    });
    await test.step('Open My Timesheet', async () => {
      await timePage.openMyTimesheet();
      await expect(timePage.pageTitle).toContainText('Timesheets');
    });
    await test.step('My Timesheet controls are present', async () => {
      await expect(timePage.myTimesheetDateInput).toBeVisible();
      await expect(timePage.myTimesheetEditButton).toBeVisible();
      await expect(timePage.myTimesheetSubmitButton).toBeVisible();
    });
  });
});

test.describe('Time project info and reports @regression', () => {
  test.describe.configure({ timeout: 120000, retries: 2 });

  test('Project Info Customers page loads with records @smoke', async ({ page, sideNav, timePage }) => {
    await test.step('Open Time via the side navigation', async () => {
      await openTimeModule(page, sideNav);
      await expect(timePage.heading).toBeVisible();
    });
    await test.step('Open Customers', async () => {
      await timePage.openCustomers();
      await expect(timePage.addButton).toBeVisible();
    });
    await test.step('Customers list loads', async () => {
      await expect(timePage.recordCount).toBeVisible();
      await expect(timePage.recordCount).toHaveText(/\(\d+\) Records? Found|No Records Found/);
      await expect(timePage.headerCell('Name')).toBeVisible();
      await expect(timePage.headerCell('Description')).toBeVisible();
      await expect(timePage.tableRows.first()).toBeVisible();
    });
  });

  test('Project Info Projects page loads with records @smoke', async ({ page, sideNav, timePage }) => {
    await test.step('Open Time via the side navigation', async () => {
      await openTimeModule(page, sideNav);
      await expect(timePage.heading).toBeVisible();
    });
    await test.step('Open Projects', async () => {
      await timePage.openProjects();
      await expect(timePage.customerNameInput).toBeVisible();
      await expect(timePage.projectInput).toBeVisible();
      await expect(timePage.projectAdminInput).toBeVisible();
      await expect(timePage.searchButton).toBeVisible();
    });
    await test.step('Projects list loads', async () => {
      await expect(timePage.recordCount).toBeVisible();
      await expect(timePage.recordCount).toHaveText(/\(\d+\) Records? Found|No Records Found/);
      await expect(timePage.headerCell('Customer Name')).toBeVisible();
      await expect(timePage.headerCell('Project Admins')).toBeVisible();
      await expect(timePage.tableRows.first()).toBeVisible();
    });
  });

  test('Reports page loads with its criteria form @regression', async ({ page, sideNav, timePage }) => {
    await test.step('Open Time via the side navigation', async () => {
      await openTimeModule(page, sideNav);
      await expect(timePage.heading).toBeVisible();
    });
    await test.step('Open Employee Reports', async () => {
      await timePage.openEmployeeReports();
      await expect(timePage.pageTitle).toContainText('Reports');
    });
    await test.step('Report criteria form is present', async () => {
      await expect(timePage.reportEmployeeInput).toBeVisible();
      await expect(timePage.reportProjectInput).toBeVisible();
      await expect(timePage.reportViewButton).toBeVisible();
    });
  });

  test('Timesheets can be searched by employee name @regression', async ({ page, sideNav, timePage }) => {
    let employeeName = '';
    let picked = '';
    await test.step('Open Employee Timesheets', async () => {
      await openTimeModule(page, sideNav);
      await expect(timePage.heading).toBeVisible();
      await expect(timePage.tableRows.first()).toBeVisible();
    });
    await test.step('Read the first timesheet owner', async () => {
      // The demo renames employees without warning, so the search uses
      // the name actually listed on the page, not a hardcoded one.
      employeeName = await timePage.firstRowEmployeeName();
      expect(employeeName.length).toBeGreaterThan(0);
    });
    await test.step('Search by that employee', async () => {
      // pickEmployee returns the name exactly as the app renders it
      // (double-spaced when there is no middle name).
      picked = await timePage.searchTimesheetsByEmployee(employeeName);
    });
    await test.step('That employee’s timesheet opens', async () => {
      // The filter View opens the employee's current-week timesheet
      // detail (probed 28 Nov 2026); the detail title shows first and
      // last name only, so match on the first name token.
      await expect(page).toHaveURL(/time\/viewTimesheet\/employeeId\/\d+/);
      await expect(timePage.detailHeading).toContainText(picked.split(/\s+/)[0]);
      await expect(timePage.detailEditButton).toBeVisible();
    });
  });
});
