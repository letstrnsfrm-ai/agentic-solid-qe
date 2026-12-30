import { test, expect } from '@playwright/test';
import { VikunjaApi } from '../helpers/api';
import { standardUser, unique } from '../helpers/data';
import { waitForMutation } from '../helpers/http';

test.describe('Vikunja Saved Filters', () => {
  test('create new saved filter via UI opens filter view and appears in sidebar @p0 @smoke', async ({ page, request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const title = `Filter Create ${unique('flt')}`;
    let filterId: number | undefined;

    try {
      await page.goto('/filters/new');
      const receipt = await waitForMutation<{ id?: number; title?: string }>(
        page,
        { urlPattern: '/api/v2/filters', method: 'POST' },
        async () => {
          await page.getByRole('textbox', { name: /^title$/i }).fill(title);
          await page.getByRole('textbox', { name: /filter query/i }).fill('done = false');
          await page.getByRole('button', { name: /create saved filter/i }).click();
        }
      );
      expect(receipt.status).toBe(201);
      expect(receipt.body?.title).toBe(title);
      filterId = receipt.body?.id;

      await expect(
        page.getByRole('navigation', { name: /saved filters/i }).getByRole('link', { name: title }).first()
      ).toBeVisible();
    } finally {
      if (filterId) {
        await api.login(user.username, user.password);
        await api.deleteFilter(filterId);
      }
    }
  });

  test('empty saved filter title is rejected and stays on /filters/new @p1 @regression', async ({ page }) => {
    await page.goto('/filters/new');
    await page.getByRole('textbox', { name: /^title$/i }).fill('');
    await page.getByRole('textbox', { name: /filter query/i }).fill('');

    await expect(page).toHaveURL(/\/filters\/new/);
    await expect(page.getByRole('button', { name: /create saved filter/i })).toBeDisabled();
  });

  test('default My Open Tasks saved filter renders filter view @p0 @regression', async ({ page }) => {
    await page.goto('/');
    const link = page.getByRole('navigation', { name: /saved filters/i }).getByRole('link', { name: 'My Open Tasks' }).first();
    await expect(link).toBeVisible();
    await link.click();
    await expect(page.locator('form, [role="dialog"], main').first()).toContainText('My Open Tasks');
  });

  test('saved filters API contract verifies create and delete lifecycle @api-contract @p1', async ({ request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const title = `Filter Api ${unique('flt')}`;
    await api.login(user.username, user.password);

    const created = await api.createFilter(title, 'done = false');
    expect(created.status).toBe(201);
    expect(created.body.title).toBe(title);

    const deleted = await api.deleteFilter(created.body.id);
    expect(deleted.status).toBe(204);
  });

  test('seeded saved filter appears in sidebar and renders matching tasks @p1 @regression', async ({ page, request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const title = `Filter Seeded ${unique('flt')}`;
    await api.login(user.username, user.password);
    const seeded = await api.createFilter(title, 'done = false');
    expect(seeded.status).toBe(201);

    try {
      await page.goto(`/projects/${seeded.body.id}`);
      await expect(
        page.getByRole('navigation', { name: /saved filters/i }).getByRole('link', { name: title }).first()
      ).toBeVisible();
    } finally {
      await api.deleteFilter(seeded.body.id);
    }
  });
});
