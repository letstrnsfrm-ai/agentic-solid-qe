import { test, expect } from '@fixtures/app.fixture';
import { LoginPage } from '@pages/login.page';
import { DashboardPage } from '@pages/dashboard.page';
import { UserBuilder } from '@data/user.builder';

// Login specs run unauthenticated: override the storageState the chromium
// project normally loads from the setup project.
test.use({ storageState: { cookies: [], origins: [] } });

test.describe('Login @smoke', () => {
  test('valid admin login lands on the Dashboard @p0', async ({ page }) => {
    const admin = UserBuilder.adminUser();
    const login = new LoginPage(page);
    await test.step('Open the login page', async () => {
      await login.open();
      await expect(login.loginHeading).toContainText('Login');
    });
    await test.step('Log in as the Admin persona', async () => {
      await login.login(admin.username, admin.password);
    });
    await test.step('Dashboard is shown', async () => {
      await expect(page.locator('h6.oxd-text', { hasText: 'Dashboard' })).toBeVisible();
      await expect(page).toHaveURL(/dashboard\/index/);
    });
  });

  test('login page shows the OrangeHRM brand and a Login heading @smoke', async ({ page }) => {
    const login = new LoginPage(page);
    await test.step('Open the login page', async () => {
      await login.open();
    });
    await test.step('Brand and heading are visible', async () => {
      await expect(login.loginHeading).toContainText('Login');
      await expect(page.locator('.orangehrm-login-branding')).toBeVisible();
      await expect(login.usernameInput).toBeVisible();
      await expect(login.passwordInput).toBeVisible();
      await expect(login.submitButton).toBeVisible();
    });
  });

  test('forgot-password link leads to the reset page @smoke', async ({ page }) => {
    const login = new LoginPage(page);
    await test.step('Open the login page', async () => {
      await login.open();
    });
    await test.step('Follow the forgot-password link', async () => {
      await page.getByText('Forgot your password?').click();
      await expect(page.locator('h6.oxd-text', { hasText: 'Reset Password' })).toBeVisible();
      await expect(page).toHaveURL(/requestPasswordResetCode/);
    });
  });

  test('logout returns to the login page @smoke', async ({ page }) => {
    const admin = UserBuilder.adminUser();
    const login = new LoginPage(page);
    const dashboard = new DashboardPage(page);
    await test.step('Log in as the Admin persona', async () => {
      await login.open();
      await login.login(admin.username, admin.password);
      await expect(dashboard.heading).toBeVisible();
    });
    await test.step('Log out from the user menu', async () => {
      await dashboard.logout();
    });
    await test.step('Login page is shown again', async () => {
      await expect(login.loginHeading).toContainText('Login');
      await expect(page).toHaveURL(/auth\/login/);
    });
  });
});

test.describe('Login validation @regression', () => {
  test('wrong password shows Invalid credentials @regression', async ({ page }) => {
    const admin = UserBuilder.adminUser();
    const login = new LoginPage(page);
    await test.step('Attempt login with a wrong password', async () => {
      await login.open();
      await login.login(admin.username, 'wrong-password-123');
    });
    await test.step('Invalid credentials error is shown', async () => {
      await expect(login.errorAlert).toContainText('Invalid credentials');
      await expect(page).toHaveURL(/auth\/login/);
    });
  });

  test('unknown username shows Invalid credentials @regression', async ({ page }) => {
    const login = new LoginPage(page);
    await test.step('Attempt login with an unknown username', async () => {
      await login.open();
      await login.login('no-such-user-xyz', 'admin123');
    });
    await test.step('Invalid credentials error is shown', async () => {
      await expect(login.errorAlert).toContainText('Invalid credentials');
    });
  });

  test('empty username shows a Required validation message @regression', async ({ page }) => {
    const login = new LoginPage(page);
    await test.step('Submit with the username empty', async () => {
      await login.open();
      await login.passwordInput.fill('admin123');
      await login.submitButton.click();
    });
    await test.step('Required message is shown', async () => {
      await expect(page.locator('.oxd-input-field-error-message', { hasText: 'Required' }).first()).toBeVisible();
    });
  });

  test('empty password shows a Required validation message @regression', async ({ page }) => {
    const login = new LoginPage(page);
    await test.step('Submit with the password empty', async () => {
      await login.open();
      await login.usernameInput.fill(UserBuilder.adminUser().username);
      await login.submitButton.click();
    });
    await test.step('Required message is shown', async () => {
      await expect(page.locator('.oxd-input-field-error-message', { hasText: 'Required' }).first()).toBeVisible();
    });
  });
});
