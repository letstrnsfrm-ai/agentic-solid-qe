import { test, expect } from '@fixtures/app.fixture';
import { OrangeHrmDataBuilder } from '@data/orangehrm.builder';

test.describe('OrangeHRM Authentication & Validation [@smoke @regression]', () => {
  test('submitting empty login form shows Required errors on both fields @smoke @regression', async ({ loginPage }) => {
    const data = OrangeHrmDataBuilder.authValidation();
    await test.step('Open login page and submit empty credentials', async () => {
      await loginPage.open();
      await loginPage.submitEmpty();
    });
    await test.step('Verify Required validation messages appear for Username and Password', async () => {
      await expect(loginPage.fieldErrors).toHaveCount(2);
      await expect(loginPage.fieldErrors.first()).toHaveText(data.requiredMessage);
      await expect(loginPage.fieldErrors.last()).toHaveText(data.requiredMessage);
    });
  });

  test('password input masks entered characters with type=password @regression', async ({ loginPage }) => {
    await test.step('Open login page and inspect password input type attribute', async () => {
      await loginPage.open();
      await expect(loginPage.passwordInput).toHaveAttribute('type', 'password');
    });
  });

  test('Forgot your password navigates to Reset Password and Cancel returns to Login @regression', async ({
    loginPage,
    page,
  }) => {
    const data = OrangeHrmDataBuilder.authValidation();
    await test.step('Navigate from Login to Reset Password screen', async () => {
      await loginPage.open();
      await loginPage.openForgotPassword();
      await expect(page).toHaveURL(data.resetRouteRe);
      await expect(loginPage.heading).toContainText(data.resetPasswordHeading);
    });
    await test.step('Cancel password reset and return to Login screen', async () => {
      await loginPage.cancelButton.click();
      await expect(page).toHaveURL(data.loginRouteRe);
      await expect(loginPage.heading).toContainText(data.loginHeading);
    });
  });

  test('Reset Password with empty username shows Required validation @regression', async ({ loginPage }) => {
    const data = OrangeHrmDataBuilder.authValidation();
    await test.step('Open Reset Password and submit without username', async () => {
      await loginPage.open();
      await loginPage.openForgotPassword();
      await loginPage.resetPasswordButton.click();
    });
    await test.step('Verify Required validation error appears', async () => {
      await expect(loginPage.fieldErrors.first()).toHaveText(data.requiredMessage);
    });
  });

  test('unauthenticated request to Dashboard redirects to Login @p0 @smoke', async ({ page }) => {
    const data = OrangeHrmDataBuilder.authValidation();
    await test.step('Navigate to protected Dashboard route without session', async () => {
      await page.goto('/web/index.php/dashboard/index');
    });
    await test.step('Verify redirect to Login page', async () => {
      await expect(page).toHaveURL(data.loginRouteRe);
    });
  });
});
