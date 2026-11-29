import { test, expect } from '@fixtures/app.fixture';
import { OrangehrmLoginP0DataBuilder } from '@data/orangehrm-login-p0-data.builder';

test.describe("Admin user logs in and reaches Dashboard [@p0 @smoke] (Compiled from Session Tape: orangehrm-login-p0)", () => {
  test("Admin user logs in and reaches Dashboard @p0 @smoke", async ({ orangehrmLoginP0Page }) => {
    const persona = OrangehrmLoginP0DataBuilder.standard();
    void persona;
    await test.step("Authenticate as Admin user", async () => {
      await orangehrmLoginP0Page.open("/web/index.php/auth/login");
      await orangehrmLoginP0Page.loginSection.usernameTextbox.fill(String(OrangehrmLoginP0DataBuilder.standard().username));
      await orangehrmLoginP0Page.loginSection.passwordTextbox.fill(String(OrangehrmLoginP0DataBuilder.standard().password));
      await orangehrmLoginP0Page.loginSection.loginButton.click();
      await expect(orangehrmLoginP0Page.loginSection.root.page()).toHaveURL(new RegExp("/web/index\\.php/dashboard/index"));
      await expect(orangehrmLoginP0Page.loginSection.root).toContainText(String(OrangehrmLoginP0DataBuilder.standard().expectedMessage));
    });
  });
});
