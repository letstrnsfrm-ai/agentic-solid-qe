import { test, expect } from '@fixtures/pages.fixture';
import { UserBuilder } from '@data/user.builder';
import { SearchBuilder } from '@data/search.builder';

test.use({ storageState: { cookies: [], origins: [] } });

test.describe('Login', () => {
  test('valid demo admin login lands on the Dashboard @p0 @oracle:auth-login-success', async ({
    loginPage,
    dashboardPage,
  }) => {
    const user = UserBuilder.adminUser();
    await test.step('sign in with the demo admin credentials', async () => {
      await loginPage.goto();
      await loginPage.login(user.username, user.password);
    });
    await test.step('the Dashboard is shown', async () => {
      await dashboardPage.waitLoaded();
      await expect(dashboardPage.heading).toBeVisible();
    });
  });

  test('login screen shows the OrangeHRM brand and heading @smoke', async ({ loginPage }) => {
    await test.step('open the login screen', async () => {
      await loginPage.goto();
    });
    await test.step('brand and heading are present', async () => {
      await expect(loginPage.heading).toBeVisible();
      expect(await loginPage.brandText()).toContain('OrangeHRM');
    });
  });

  test('forgot password leads to the reset screen @smoke', async ({ loginPage }) => {
    await test.step('follow the forgot-password route', async () => {
      await loginPage.goto();
      await loginPage.openForgotPassword();
    });
    await test.step('the reset screen is shown', async () => {
      expect(await loginPage.resetPasswordHeading()).toMatch(/Reset Password/i);
    });
  });

  test('logout returns to the login screen @smoke', async ({ loginPage, dashboardPage, sideNav }) => {
    const user = UserBuilder.adminUser();
    await test.step('sign in, then sign out', async () => {
      await loginPage.goto();
      await loginPage.login(user.username, user.password);
      await dashboardPage.waitLoaded();
      await sideNav.logout();
    });
    await test.step('the login screen is shown again', async () => {
      await expect(loginPage.heading).toBeVisible();
      expect(loginPage.currentPath()).toContain('/auth/login');
    });
  });

  test('wrong password is rejected with Invalid credentials @smoke @oracle:auth-invalid-login-rejected', async ({
    loginPage,
  }) => {
    const user = UserBuilder.adminUser();
    await test.step('sign in with a wrong password', async () => {
      await loginPage.goto();
      await loginPage.attemptLogin(user.username, SearchBuilder.wrongPassword());
    });
    await test.step('the rejection is explained', async () => {
      expect(await loginPage.errorText()).toContain('Invalid credentials');
    });
  });

  test('unknown username is rejected with Invalid credentials @regression', async ({ loginPage }) => {
    await test.step('sign in as an unknown user', async () => {
      await loginPage.goto();
      await loginPage.attemptLogin(SearchBuilder.unknownUsername(), SearchBuilder.wrongPassword());
    });
    await test.step('the rejection is explained', async () => {
      expect(await loginPage.errorText()).toContain('Invalid credentials');
    });
  });

  test('empty username shows a Required message @regression', async ({ loginPage }) => {
    const user = UserBuilder.adminUser();
    await test.step('submit with only a password', async () => {
      await loginPage.goto();
      await loginPage.attemptLogin('', user.password);
    });
    await test.step('the missing username is flagged', async () => {
      expect(await loginPage.validationMessages()).toContain('Required');
    });
  });

  test('empty password shows a Required message @regression', async ({ loginPage }) => {
    const user = UserBuilder.adminUser();
    await test.step('submit with only a username', async () => {
      await loginPage.goto();
      await loginPage.attemptLogin(user.username, '');
    });
    await test.step('the missing password is flagged', async () => {
      expect(await loginPage.validationMessages()).toContain('Required');
    });
  });
});
