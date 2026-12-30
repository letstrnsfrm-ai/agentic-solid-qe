import { test, expect } from '@playwright/test';
import { newRegistrationUser, standardUser, unique } from '../helpers/data';
import { waitForMutation } from '../helpers/http';

test.describe('Vikunja Authentication & Session Lifecycle', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('valid standard login authenticates and opens overview @p0 @smoke', async ({ page }) => {
    const user = standardUser();

    await page.goto('/login');
    const receipt = await waitForMutation(page, { urlPattern: '/api/v2/login', method: 'POST' }, async () => {
      await page.getByRole('textbox', { name: /username or email/i }).fill(user.username);
      await page.getByRole('textbox', { name: /^password$/i }).fill(user.password);
      await page.getByRole('button', { name: /^login$/i }).click();
    });
    expect(receipt.status).toBe(200);
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page.getByRole('button', { name: user.username })).toBeVisible();
  });

  test('invalid password is rejected with error banner and stays on login @p0 @regression', async ({ page }) => {
    const user = standardUser();

    await page.goto('/login');
    const receipt = await waitForMutation(page, { urlPattern: '/api/v2/login', method: 'POST' }, async () => {
      await page.getByRole('textbox', { name: /username or email/i }).fill(user.username);
      await page.getByRole('textbox', { name: /^password$/i }).fill(`WrongPass!${unique()}`);
      await page.getByRole('button', { name: /^login$/i }).click();
    });
    expect(receipt.status).toBeGreaterThanOrEqual(400);
    await expect(page).toHaveURL(/\/login/);
    await expect(page.locator('main')).toContainText('Wrong username or password');
  });

  test('empty login submission stays on login route @p1 @regression', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('textbox', { name: /username or email/i }).fill('');
    await page.getByRole('textbox', { name: /^password$/i }).fill('');
    await page.getByRole('button', { name: /^login$/i }).click();

    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('button', { name: /^login$/i })).toBeVisible();
  });

  test('new user registration creates account and opens authenticated session @p1 @regression', async ({ page }) => {
    const candidate = newRegistrationUser();

    await page.goto('/register');
    const receipt = await waitForMutation(page, { urlPattern: '/api/v2/register', method: 'POST' }, async () => {
      await page.getByRole('textbox', { name: /^username$/i }).fill(candidate.username);
      await page.getByRole('textbox', { name: /email address/i }).fill(candidate.email);
      await page.getByRole('textbox', { name: /^password$/i }).fill(candidate.password);
      await page.getByRole('button', { name: /create account/i }).click();
    });
    expect(receipt.status).toBe(201);
    await expect(page).not.toHaveURL(/\/register|\/login/);
    await expect(page.getByRole('button', { name: candidate.username })).toBeVisible();

    await page.getByRole('button', { name: candidate.username }).click();
    await page.getByRole('button', { name: /logout/i }).click();
    await expect(page).toHaveURL(/\/login/);
  });

  test('unauthenticated access to protected projects route redirects to login @p0 @regression', async ({ page }) => {
    await page.goto('/projects');
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('button', { name: /^login$/i })).toBeVisible();
  });

  test('login page links cleanly to account registration and back @p2 @regression', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('link', { name: /create account/i }).click();
    await expect(page).toHaveURL(/\/register/);
    await expect(page.getByRole('button', { name: /create account/i })).toBeVisible();

    await page.getByRole('link', { name: /^login$/i }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('button', { name: /^login$/i })).toBeVisible();
  });
});
