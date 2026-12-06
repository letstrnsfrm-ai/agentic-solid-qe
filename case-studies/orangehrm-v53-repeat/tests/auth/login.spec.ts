import { test, expect } from '@fixtures/app.fixture';
import { UserBuilder } from '@data/user.builder';

// Login specs run unauthenticated: override the storageState the chromium
// project normally loads from the setup project.
test.use({ storageState: { cookies: [], origins: [] } });

test.describe('Login @smoke', () => {
  test('valid admin login lands on the Dashboard @p0', async ({ page, loginPage, dashboardPage }) => {
    const admin = UserBuilder.adminUser();
    await test.step('Open the login page', async () => {
      await loginPage.open();
      await expect(loginPage.loginHeading).toContainText('Login');
    });
    await test.step('Log in as the Admin persona', async () => {
      await loginPage.login(admin.username, admin.password);
    });
    await test.step('Dashboard is shown', async () => {
      await expect(dashboardPage.heading).toBeVisible();
      await expect(page).toHaveURL(/dashboard\/index/);
    });
  });

  test('login page shows the OrangeHRM brand and a Login heading @smoke', async ({ loginPage, page }) => {
    await test.step('Open the login page', async () => {
      await loginPage.open();
    });
    await test.step('Brand and heading are visible', async () => {
      await expect(loginPage.loginHeading).toContainText('Login');
      await expect(page.locator('.orangehrm-login-branding')).toBeVisible();
      await expect(loginPage.usernameInput).toBeVisible();
      await expect(loginPage.passwordInput).toBeVisible();
      await expect(loginPage.submitButton).toBeVisible();
    });
  });

  test('forgot-password link leads to the reset page @smoke', async ({ loginPage, page }) => {
    await test.step('Open the login page', async () => {
      await loginPage.open();
    });
    await test.step('Follow the forgot-password link', async () => {
      await page.getByText('Forgot your password?').click();
      await expect(page.locator('h6.oxd-text', { hasText: 'Reset Password' })).toBeVisible();
      await expect(page).toHaveURL(/requestPasswordResetCode/);
    });
  });

  test('logout returns to the login page @smoke', async ({ page, loginPage, dashboardPage }) => {
    const admin = UserBuilder.adminUser();
    await test.step('Log in as the Admin persona', async () => {
      await loginPage.open();
      await loginPage.login(admin.username, admin.password);
      await expect(dashboardPage.heading).toBeVisible();
    });
    await test.step('Log out from the user menu', async () => {
      await dashboardPage.logout();
    });
    await test.step('Login page is shown again', async () => {
      await expect(loginPage.loginHeading).toContainText('Login');
      await expect(page).toHaveURL(/auth\/login/);
    });
  });
});

test.describe('Login validation @regression', () => {
  test('wrong password shows Invalid credentials @regression', async ({ loginPage, page }) => {
    const admin = UserBuilder.adminUser();
    await test.step('Attempt login with a wrong password', async () => {
      await loginPage.open();
      await loginPage.login(admin.username, 'wrong-password-123');
    });
    await test.step('Invalid credentials error is shown', async () => {
      await expect(loginPage.errorAlert).toContainText('Invalid credentials');
      await expect(page).toHaveURL(/auth\/login/);
    });
  });

  test('unknown username shows Invalid credentials @regression', async ({ loginPage }) => {
    await test.step('Attempt login with an unknown username', async () => {
      await loginPage.open();
      await loginPage.login('no-such-user-xyz', 'admin123');
    });
    await test.step('Invalid credentials error is shown', async () => {
      await expect(loginPage.errorAlert).toContainText('Invalid credentials');
    });
  });

  test('empty username shows a Required validation message @regression', async ({ loginPage, page }) => {
    await test.step('Submit with the username empty', async () => {
      await loginPage.open();
      await loginPage.passwordInput.fill('admin123');
      await loginPage.submitButton.click();
    });
    await test.step('Required message is shown', async () => {
      await expect(page.locator('.oxd-input-field-error-message', { hasText: 'Required' }).first()).toBeVisible();
    });
  });

  test('empty password shows a Required validation message @regression', async ({ loginPage, page }) => {
    await test.step('Submit with the password empty', async () => {
      await loginPage.open();
      await loginPage.usernameInput.fill(UserBuilder.adminUser().username);
      await loginPage.submitButton.click();
    });
    await test.step('Required message is shown', async () => {
      await expect(page.locator('.oxd-input-field-error-message', { hasText: 'Required' }).first()).toBeVisible();
    });
  });
});
