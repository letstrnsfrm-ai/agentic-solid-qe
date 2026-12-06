import { test, expect } from '@fixtures/app.fixture';
import type { AdminPage } from '@pages/admin.page';
import type { DashboardPage } from '@pages/dashboard.page';
import type { SideNav } from '@components/side-nav.component';
import { UserBuilder } from '@data/user.builder';

// Shared public demo + shared 1.5-CPU VM under parallel-agent load: page
// loads regularly exceed the config's 10 s action / 15 s navigation
// budgets. File-scoped budgets only — assertions are unchanged.
test.use({ actionTimeout: 30000, navigationTimeout: 60000 });

async function openAdmin(dashboardPage: DashboardPage, sideNav: SideNav, adminPage: AdminPage): Promise<void> {
  await dashboardPage.open();
  await sideNav.goTo('Admin');
  await expect(adminPage.systemUsersHeading).toBeVisible();
}

test.describe('Admin — System Users @smoke', () => {
  test.describe.configure({ timeout: 180000 });
  test('System Users list loads with a record count @p0', async ({ dashboardPage, sideNav, adminPage }) => {
    await test.step('Open the System Users list', async () => {
      await openAdmin(dashboardPage, sideNav, adminPage);
    });
    await test.step('System Users list is shown', async () => {
      await expect(adminPage.systemUsers.recordCount).toContainText(/\(\d+\) Records Found/);
    });
    await test.step('At least one system user row is listed', async () => {
      await expect(adminPage.systemUsers.rows.first()).toBeVisible();
    });
  });

  test('search by username Admin returns the matching row @smoke', async ({ dashboardPage, sideNav, adminPage }) => {
    const adminUser = UserBuilder.adminUser();
    await test.step('Open the System Users list', async () => {
      await openAdmin(dashboardPage, sideNav, adminPage);
    });
    await test.step('Search for username Admin', async () => {
      await adminPage.systemUsers.searchByUsername(adminUser.username);
    });
    await test.step('Every returned row is the Admin user', async () => {
      const names = await adminPage.systemUsers.rowUsernames();
      expect(names.length).toBeGreaterThanOrEqual(1);
      for (const name of names) expect(name).toContain(adminUser.username);
    });
  });

  test('filter by User Role Admin returns only Admin-role users @smoke', async ({ dashboardPage, sideNav, adminPage }) => {
    await test.step('Open the System Users list', async () => {
      await openAdmin(dashboardPage, sideNav, adminPage);
    });
    await test.step('Filter by User Role Admin', async () => {
      await adminPage.systemUsers.filterByRole('Admin');
      await expect(adminPage.systemUsers.roleDropdown).toContainText('Admin');
    });
    await test.step('Every returned row has the Admin role', async () => {
      const roles = await adminPage.systemUsers.rowRoles();
      expect(roles.length).toBeGreaterThanOrEqual(1);
      for (const role of roles) expect(role).toBe('Admin');
    });
  });

  test('filter by Status Enabled returns only enabled users @smoke', async ({ dashboardPage, sideNav, adminPage }) => {
    await test.step('Open the System Users list', async () => {
      await openAdmin(dashboardPage, sideNav, adminPage);
    });
    await test.step('Filter by Status Enabled', async () => {
      await adminPage.systemUsers.filterByStatus('Enabled');
      await expect(adminPage.systemUsers.statusDropdown).toContainText('Enabled');
    });
    await test.step('Every returned row is Enabled', async () => {
      const statuses = await adminPage.systemUsers.rowStatuses();
      expect(statuses.length).toBeGreaterThanOrEqual(1);
      for (const status of statuses) expect(status).toBe('Enabled');
    });
  });

  test('Reset clears filters back to the full list @smoke', async ({ dashboardPage, sideNav, adminPage }) => {
    const adminUser = UserBuilder.adminUser();
    let fullCount = 0;
    let filteredCount = 0;
    await test.step('Open the System Users list and note the full count', async () => {
      await openAdmin(dashboardPage, sideNav, adminPage);
      // The table loads asynchronously after the heading; wait for the
      // first row before counting, or the count reads 0 on a slow load.
      await expect(adminPage.systemUsers.rows.first()).toBeVisible();
      fullCount = await adminPage.systemUsers.rowCount();
      expect(fullCount).toBeGreaterThanOrEqual(1);
    });
    await test.step('Narrow the list to one user first', async () => {
      await adminPage.systemUsers.searchByUsername(adminUser.username);
      filteredCount = await adminPage.systemUsers.rowCount();
      expect(filteredCount).toBeGreaterThanOrEqual(1);
    });
    await test.step('Reset the filters', async () => {
      await adminPage.systemUsers.reset();
    });
    await test.step('Full list is restored', async () => {
      await expect(adminPage.systemUsers.recordCount).toContainText(/\(\d+\) Records Found/);
      const restoredCount = await adminPage.systemUsers.rowCount();
      expect(restoredCount).toBe(fullCount);
      expect(restoredCount).toBeGreaterThanOrEqual(filteredCount);
      await expect(adminPage.systemUsers.usernameInput).toHaveValue('');
      await expect(adminPage.systemUsers.roleDropdown).toContainText('-- Select --');
    });
  });
});

test.describe('Admin — Add User @regression', () => {
  test.describe.configure({ timeout: 180000 });
  test('Add User form opens with all fields @regression', async ({ page, dashboardPage, sideNav, adminPage }) => {
    await test.step('Open the Add User form', async () => {
      await openAdmin(dashboardPage, sideNav, adminPage);
      await adminPage.systemUsers.openAddUser();
      await expect(adminPage.addUserHeading).toBeVisible();
      await expect(page).toHaveURL(/admin\/saveSystemUser/);
    });
    await test.step('All form fields are present', async () => {
      for (const label of ['User Role', 'Employee Name', 'Status', 'Username', 'Password', 'Confirm Password']) {
        await expect(adminPage.addUserFormLabels.filter({ hasText: label }).first()).toBeVisible();
      }
      await expect(adminPage.addUserSaveButton).toBeVisible();
      await expect(adminPage.addUserCancelButton).toBeVisible();
    });
  });

  test('Add User validation shows Required on empty submit @regression', async ({ dashboardPage, sideNav, adminPage }) => {
    await test.step('Open the Add User form and submit it empty', async () => {
      await openAdmin(dashboardPage, sideNav, adminPage);
      await adminPage.systemUsers.openAddUser();
      await expect(adminPage.addUserHeading).toBeVisible();
      await adminPage.submitAddUserEmpty();
    });
    await test.step('Required messages are shown for the empty fields', async () => {
      // Resolved invariant (v1 open question, closed 5 Dec 2026): empty
      // submit shows exactly 5 "Required" plus 1 "Passwords do not match".
      // Confirm Password never shows "Required" — it shows the mismatch
      // message whenever the two password fields differ, including when
      // both are empty.
      await expect(adminPage.validationMessages.filter({ hasText: 'Required' })).toHaveCount(5);
      await expect(adminPage.validationMessages.filter({ hasText: 'Passwords do not match' }).first()).toBeVisible();
    });
  });
});
