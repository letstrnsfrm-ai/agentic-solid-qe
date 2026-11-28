import { test, expect } from '@fixtures/app.fixture';
import { DashboardPage } from '@pages/dashboard.page';
import { SideNav } from '@components/side-nav.component';
import { UserBuilder } from '@data/user.builder';

// Shared public demo + shared 1.5-CPU VM under parallel-agent load: page
// loads regularly exceed the config's 10 s action / 15 s navigation
// budgets. File-scoped budgets only — assertions are unchanged.
test.use({ actionTimeout: 30000, navigationTimeout: 60000 });

async function openAdmin(dashboardPage: DashboardPage, sideNav: SideNav): Promise<void> {
  await dashboardPage.open();
  await sideNav.goTo('Admin');
}

test.describe('Admin — System Users @smoke', () => {
  test.describe.configure({ timeout: 180000 });
  test('System Users list loads with a record count @p0', async ({ dashboardPage, sideNav, adminPage: admin }) => {
    await openAdmin(dashboardPage, sideNav);
    await test.step('System Users list is shown', async () => {
      await expect(admin.systemUsersHeading).toBeVisible();
      await expect(admin.systemUsers.recordCount).toContainText(/\(\d+\) Records Found/);
    });
    await test.step('At least one system user row is listed', async () => {
      await expect(admin.systemUsers.rows.first()).toBeVisible();
    });
  });

  test('search by username Admin returns the matching row @smoke', async ({ dashboardPage, sideNav, adminPage: admin }) => {
    await openAdmin(dashboardPage, sideNav);
    const adminUser = UserBuilder.adminUser();
    await test.step('Search for username Admin', async () => {
      await admin.systemUsers.searchByUsername(adminUser.username);
    });
    await test.step('Every returned row is the Admin user', async () => {
      const names = await admin.systemUsers.rowUsernames();
      expect(names.length).toBeGreaterThanOrEqual(1);
      for (const name of names) expect(name).toContain(adminUser.username);
    });
  });

  test('filter by User Role Admin returns only Admin-role users @smoke', async ({ dashboardPage, sideNav, adminPage: admin }) => {
    await openAdmin(dashboardPage, sideNav);
    await test.step('Filter by User Role Admin', async () => {
      await admin.systemUsers.filterByRole('Admin');
      await expect(admin.systemUsers.roleDropdown).toContainText('Admin');
    });
    await test.step('Every returned row has the Admin role', async () => {
      const roles = await admin.systemUsers.rowRoles();
      expect(roles.length).toBeGreaterThanOrEqual(1);
      for (const role of roles) expect(role).toBe('Admin');
    });
  });

  test('filter by Status Enabled returns only enabled users @smoke', async ({ dashboardPage, sideNav, adminPage: admin }) => {
    await openAdmin(dashboardPage, sideNav);
    await test.step('Filter by Status Enabled', async () => {
      await admin.systemUsers.filterByStatus('Enabled');
      await expect(admin.systemUsers.statusDropdown).toContainText('Enabled');
    });
    await test.step('Every returned row is Enabled', async () => {
      const statuses = await admin.systemUsers.rowStatuses();
      expect(statuses.length).toBeGreaterThanOrEqual(1);
      for (const status of statuses) expect(status).toBe('Enabled');
    });
  });

  test('Reset clears filters back to the full list @smoke', async ({ dashboardPage, sideNav, adminPage: admin }) => {
    await openAdmin(dashboardPage, sideNav);
    const adminUser = UserBuilder.adminUser();
    let filteredCount = 0;
    await test.step('Narrow the list to one user first', async () => {
      await admin.systemUsers.searchByUsername(adminUser.username);
      filteredCount = await admin.systemUsers.rowCount();
      expect(filteredCount).toBeGreaterThanOrEqual(1);
    });
    await test.step('Reset the filters', async () => {
      await admin.systemUsers.reset();
    });
    await test.step('Full list is restored', async () => {
      await expect(admin.systemUsers.recordCount).toContainText(/\(\d+\) Records Found/);
      const fullCount = await admin.systemUsers.rowCount();
      expect(fullCount).toBeGreaterThan(filteredCount);
      await expect(admin.systemUsers.usernameInput).toHaveValue('');
      await expect(admin.systemUsers.roleDropdown).toContainText('-- Select --');
    });
  });
});

test.describe('Admin — Add User @regression', () => {
  test.describe.configure({ timeout: 180000 });
  test('Add User form opens with all fields @regression', async ({ page, dashboardPage, sideNav, adminPage: admin }) => {
    await openAdmin(dashboardPage, sideNav);
    await test.step('Open the Add User form', async () => {
      await admin.systemUsers.openAddUser();
      await expect(admin.addUserHeading).toBeVisible();
      await expect(page).toHaveURL(/admin\/saveSystemUser/);
    });
    await test.step('All form fields are present', async () => {
      for (const label of ['User Role', 'Employee Name', 'Status', 'Username', 'Password', 'Confirm Password']) {
        await expect(admin.addUserFormLabels.filter({ hasText: label }).first()).toBeVisible();
      }
      await expect(admin.addUserSaveButton).toBeVisible();
      await expect(admin.addUserCancelButton).toBeVisible();
    });
  });

  test('Add User validation shows Required on empty submit @regression', async ({ dashboardPage, sideNav, adminPage: admin }) => {
    await openAdmin(dashboardPage, sideNav);
    await test.step('Open the Add User form and submit it empty', async () => {
      await admin.systemUsers.openAddUser();
      await expect(admin.addUserHeading).toBeVisible();
      await admin.submitAddUserEmpty();
    });
    await test.step('Required messages are shown for the empty fields', async () => {
      await expect(admin.validationMessages.filter({ hasText: 'Required' })).toHaveCount(5);
      await expect(admin.validationMessages.filter({ hasText: 'Passwords do not match' }).first()).toBeVisible();
    });
  });
});
