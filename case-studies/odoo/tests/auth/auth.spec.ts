import { test, expect } from '@fixtures/app.fixture';
import { OdooAuthBuilder } from '@data/odoo-auth.builder';
import { OdooRpcClient } from '@shared/api/odoo-rpc.client';

test.describe('Odoo Authentication & Session Contracts [@p0 @smoke @auth]', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('Admin persona logs in via UI and lands on Odoo workspace @p0 @smoke', async ({ odooLoginPage, page }) => {
    const creds = OdooAuthBuilder.admin();
    await test.step('Open /web/login and authenticate as Admin', async () => {
      await odooLoginPage.open(OdooAuthBuilder.loginRoute());
      const receipt = await odooLoginPage.login(creds.login, creds.password);
      expect(receipt.status).toBeLessThan(400);
      await expect(page).toHaveURL(/\/odoo/);
      await expect(odooLoginPage.userMenuButton).toBeVisible();
    });
  });

  test('Salesperson persona logs in via UI and accesses workspace @p0 @smoke', async ({ odooLoginPage, page }) => {
    const creds = OdooAuthBuilder.salesperson();
    await test.step('Open /web/login and authenticate as Salesperson', async () => {
      await odooLoginPage.open(OdooAuthBuilder.loginRoute());
      const receipt = await odooLoginPage.login(creds.login, creds.password);
      expect(receipt.status).toBeLessThan(400);
      await expect(page).toHaveURL(/\/odoo/);
      await expect(odooLoginPage.userMenuButton).toBeVisible();
    });
  });

  test('Invalid password is rejected with Wrong login/password alert @p1', async ({ odooLoginPage, page }) => {
    const creds = OdooAuthBuilder.invalidPassword();
    await test.step('Submit invalid password and verify rejection banner', async () => {
      await odooLoginPage.open(OdooAuthBuilder.loginRoute());
      await odooLoginPage.login(creds.login, creds.password);
      await expect(page).toHaveURL(/\/web\/login/);
      await expect(odooLoginPage.alertBanner).toContainText(OdooAuthBuilder.expectedLoginError());
    });
  });

  test('Unknown user login is rejected without leaking session @p1', async ({ odooLoginPage, page }) => {
    const creds = OdooAuthBuilder.unknownUser();
    await test.step('Submit unknown email and verify rejection', async () => {
      await odooLoginPage.open(OdooAuthBuilder.loginRoute());
      await odooLoginPage.login(creds.login, creds.password);
      await expect(page).toHaveURL(/\/web\/login/);
      await expect(odooLoginPage.alertBanner).toContainText(OdooAuthBuilder.expectedLoginError());
    });
  });

  test('Blank login form triggers native HTML5 required validation @p1', async ({ odooLoginPage, page }) => {
    await test.step('Submit empty credentials and confirm form stays on /web/login', async () => {
      await odooLoginPage.open(OdooAuthBuilder.loginRoute());
      await odooLoginPage.submitBlank();
      expect(await odooLoginPage.isLoginInputValid()).toBe(false);
      await expect(page).toHaveURL(/\/web\/login/);
    });
  });

  test('Unauthenticated visit to /odoo/crm redirects to /web/login with redirect param @p0', async ({ page }) => {
    await test.step('Navigate unauthenticated to /odoo/crm and verify login redirect', async () => {
      await page.goto(OdooAuthBuilder.crmRoute(), { waitUntil: 'domcontentloaded' });
      await expect(page).toHaveURL(/\/web\/login\?redirect=/);
    });
  });

  test('Authenticated user can log out and session is invalidated @p0', async ({ odooLoginPage, page }) => {
    const creds = OdooAuthBuilder.salesperson();
    await test.step('Log in as Salesperson, log out via user menu, and verify redirect', async () => {
      await odooLoginPage.open(OdooAuthBuilder.loginRoute());
      await odooLoginPage.login(creds.login, creds.password);
      await expect(page).toHaveURL(/\/odoo/);
      await odooLoginPage.logout();
      await expect(page).toHaveURL(/\/web\/login/);
      await page.goto(OdooAuthBuilder.crmRoute(), { waitUntil: 'domcontentloaded' });
      await expect(page).toHaveURL(/\/web\/login/);
    });
  });

  test('JSON-RPC /web/session/get_session_info returns authenticated Admin identity @api-contract', async ({ odooAdminApi }) => {
    await test.step('Verify authenticated session info contract and unauthenticated rejection', async () => {
      const info = await odooAdminApi.getSessionInfo();
      expect(info.status).toBe(200);
      expect(info.protocolOk).toBe(true);
      expect(info.result?.username).toBe(OdooAuthBuilder.admin().login);

      const anonClient = new OdooRpcClient();
      const anonInfo = await anonClient.getSessionInfo('');
      expect(anonInfo.status).toBe(200);
      expect(anonInfo.protocolOk).toBe(false);
    });
  });
});
