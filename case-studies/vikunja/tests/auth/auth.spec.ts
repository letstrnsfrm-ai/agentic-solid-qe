import { test, expect } from '@fixtures/app.fixture';
import { UserBuilder } from '@data/user.builder';
import { ProjectBuilder } from '@data/project.builder';
import { captureMutationReceipt } from '@shared/api/mutation-receipt.helper';

test.describe('Vikunja Authentication & Session Lifecycle', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('valid standard login authenticates and opens overview @p0 @smoke', async ({ authPage, page }) => {
    const user = UserBuilder.standardUser();

    await test.step('Open login page and submit valid credentials', async () => {
      await authPage.openLogin();
      const receipt = await captureMutationReceipt(
        page,
        { urlPattern: '/api/v2/login', method: 'POST' },
        () => authPage.loginForm.submitCredentials(user)
      );
      expect(receipt.status).toBe(200);
    });

    await test.step('Verify authenticated home view renders user menu', async () => {
      await expect(page).not.toHaveURL(/\/login/);
      await expect(authPage.headerBar.userMenuButton(user.username)).toBeVisible();
    });
  });

  test('invalid password is rejected with error banner and stays on login @p0 @regression', async ({ authPage, page }) => {
    const invalidUser = UserBuilder.invalidPasswordUser();

    await test.step('Submit invalid password on login page', async () => {
      await authPage.openLogin();
      const receipt = await captureMutationReceipt(
        page,
        { urlPattern: '/api/v2/login', method: 'POST' },
        () => authPage.loginForm.submitCredentials(invalidUser)
      );
      expect(receipt.status).toBeGreaterThanOrEqual(400);
    });

    await test.step('Verify rejection keeps user on /login with error feedback', async () => {
      await expect(page).toHaveURL(/\/login/);
      await expect(authPage.loginForm.root).toContainText(invalidUser.expectedErrorBanner ?? '');
    });
  });

  test('empty login submission stays on login route @p1 @regression', async ({ authPage, page }) => {
    const empty = UserBuilder.emptyCredentials();

    await test.step('Submit blank credentials', async () => {
      await authPage.openLogin();
      await authPage.loginForm.submitCredentials(empty);
    });

    await test.step('Verify navigation does not leave login page', async () => {
      await expect(page).toHaveURL(/\/login/);
      await expect(authPage.loginForm.submitButton).toBeVisible();
    });
  });

  test('new user registration creates account and opens authenticated session @p1 @regression', async ({ authPage, page }) => {
    const candidate = UserBuilder.newRegistration();

    await test.step('Open registration page and create unique account', async () => {
      await authPage.openRegister();
      const receipt = await captureMutationReceipt(
        page,
        { urlPattern: '/api/v2/register', method: 'POST' },
        () => authPage.registerForm.register(candidate)
      );
      expect(receipt.status).toBe(201);
    });

    await test.step('Verify newly registered user is signed in and can log out cleanly', async () => {
      await expect(page).not.toHaveURL(/\/register|\/login/);
      await expect(authPage.headerBar.userMenuButton(candidate.username)).toBeVisible();
      await authPage.headerBar.logout(candidate.username);
      await expect(page).toHaveURL(/\/login/);
    });
  });

  test('unauthenticated access to protected projects route redirects to login @p0 @regression', async ({ authPage, page }) => {
    const routes = ProjectBuilder.routes();

    await test.step('Navigate directly to /projects while signed out', async () => {
      await authPage.openProtectedRoute(routes.list);
    });

    await test.step('Verify redirect to /login gate', async () => {
      await expect(page).toHaveURL(/\/login/);
      await expect(authPage.loginForm.submitButton).toBeVisible();
    });
  });

  test('login page links cleanly to account registration and back @p2 @regression', async ({ authPage, page }) => {
    await test.step('Navigate from /login to /register via Create account link', async () => {
      await authPage.openLogin();
      await authPage.loginForm.createAccountLink.click();
      await expect(page).toHaveURL(/\/register/);
      await expect(authPage.registerForm.submitButton).toBeVisible();
    });

    await test.step('Navigate back from /register to /login', async () => {
      await authPage.registerForm.loginLink.click();
      await expect(page).toHaveURL(/\/login/);
      await expect(authPage.loginForm.submitButton).toBeVisible();
    });
  });
});
