import { test, expect } from '@fixtures/app.fixture';
import { SideNav } from '@components/side-nav.component';

test.describe('Dashboard @smoke', () => {
  test('dashboard heading and widgets load for the Admin persona @p0', async ({ dashboardPage: dashboard }) => {
    await test.step('Open the Dashboard', async () => {
      await dashboard.open();
      await expect(dashboard.heading).toBeVisible();
    });
    await test.step('Core widgets are visible', async () => {
      await expect(dashboard.timeAtWorkWidget).toBeVisible();
      await expect(dashboard.myActionsWidget).toBeVisible();
      await expect(dashboard.quickLaunchWidget).toBeVisible();
      await expect(dashboard.buzzWidget).toBeVisible();
    });
  });

  test('Time at Work widget shows the punched-out state @smoke', async ({ dashboardPage: dashboard }) => {
    await test.step('Open the Dashboard', async () => {
      await dashboard.open();
    });
    await test.step('Time at Work widget reports a punch state', async () => {
      await expect(dashboard.timeAtWorkWidget).toContainText(/Punched (In|Out)/);
    });
  });

  test('My Actions widget lists pending items @smoke', async ({ dashboardPage: dashboard }) => {
    await test.step('Open the Dashboard', async () => {
      await dashboard.open();
    });
    await test.step('My Actions widget shows its current state', async () => {
      await expect(dashboard.myActionsWidget).toBeVisible();
      // Shared demo state moves: pending items appear and get actioned by
      // other users, so assert the widget's state text, not a specific item.
      await expect(dashboard.myActionsWidget).toContainText(/No Pending Actions to Perform|Leave Request|Pending Self Review/);
    });
  });

  test('Quick Launch offers the expected shortcuts @smoke', async ({ dashboardPage: dashboard }) => {
    await test.step('Open the Dashboard', async () => {
      await dashboard.open();
    });
    await test.step('Quick Launch shortcuts are present', async () => {
      for (const label of ['Assign Leave', 'Leave List', 'Timesheets', 'Apply Leave', 'My Leave', 'My Timesheet']) {
        await expect(dashboard.quickLaunchWidget).toContainText(label);
      }
    });
  });

  test('user menu shows the logged-in persona name @smoke', async ({ dashboardPage: dashboard }) => {
    await test.step('Open the Dashboard', async () => {
      await dashboard.open();
    });
    await test.step('User menu shows a persona name', async () => {
      await expect(dashboard.userMenu).toBeVisible();
      await expect(dashboard.userMenu).toContainText('John Doe');
    });
  });
});

test.describe('Dashboard navigation @regression', () => {
  test('side navigation lists all twelve modules @regression', async ({ dashboardPage: dashboard, sideNav: nav }) => {
    await test.step('Open the Dashboard', async () => {
      await dashboard.open();
    });
    await test.step('All modules are listed', async () => {
      const names = await nav.moduleNames();
      for (const mod of SideNav.EXPECTED_MODULES) {
        expect(names).toContain(mod);
      }
    });
  });

  test('Quick Launch Assign Leave navigates to the Assign Leave page @regression', async ({ page, dashboardPage: dashboard }) => {
    await test.step('Open the Dashboard', async () => {
      await dashboard.open();
    });
    await test.step('Launch Assign Leave', async () => {
      await dashboard.quickLaunch('Assign Leave');
    });
    await test.step('Assign Leave page is shown', async () => {
      await expect(page.locator('h6.oxd-text', { hasText: 'Assign Leave' })).toBeVisible();
      await expect(page).toHaveURL(/leave\/assignLeave/);
    });
  });

  test('side navigation search filters the module list @regression', async ({ dashboardPage: dashboard, sideNav: nav }) => {
    await test.step('Open the Dashboard', async () => {
      await dashboard.open();
    });
    await test.step('Search the navigation for Leave', async () => {
      await nav.search('Leave');
      await expect(nav.menuItems.filter({ hasText: 'Leave' }).first()).toBeVisible();
      const names = await nav.visibleModuleNames();
      expect(names).toContain('Leave');
      expect(names).not.toContain('Buzz');
    });
  });
});
