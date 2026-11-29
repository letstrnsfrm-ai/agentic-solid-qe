import { test, expect } from '@fixtures/app.fixture';
import { OrangehrmLoginInvalidDataBuilder } from '@data/orangehrm-login-invalid-data.builder';

test.describe("Invalid password shows Invalid credentials error banner [@p1 @regression] (Compiled from Session Tape: orangehrm-login-invalid)", () => {
  test("Invalid password shows Invalid credentials error banner @p1 @regression", async ({ orangehrmLoginInvalidPage }) => {
    const persona = OrangehrmLoginInvalidDataBuilder.invalid();
    void persona;
    await test.step("Authenticate as Admin user", async () => {
      await orangehrmLoginInvalidPage.open("/web/index.php/auth/login");
      await orangehrmLoginInvalidPage.loginSection.usernameTextbox.fill(String(OrangehrmLoginInvalidDataBuilder.invalid().username));
      await orangehrmLoginInvalidPage.loginSection.passwordTextbox.fill(String(OrangehrmLoginInvalidDataBuilder.invalid().password));
      await orangehrmLoginInvalidPage.loginSection.loginButton.click();
      await expect(orangehrmLoginInvalidPage.loginSection.root.page()).toHaveURL(new RegExp("/web/index\\.php/auth/login"));
      await expect(orangehrmLoginInvalidPage.loginSection.root).toContainText(String(OrangehrmLoginInvalidDataBuilder.invalid().expectedMessage));
    });
  });
});
