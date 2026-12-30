import { test, expect } from '@playwright/test';
import { VikunjaApi } from '../helpers/api';
import { colleagueUser, standardUser, unique } from '../helpers/data';
import { waitForMutation } from '../helpers/http';

test.describe('Vikunja Labels Management', () => {
  test('create new label via UI persists on /labels @p0 @smoke', async ({ page, request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const title = `Label UiCreate ${unique('lbl')}`;
    let labelId: number | undefined;

    try {
      await page.goto('/labels');
      await expect(page.getByRole('heading', { name: /manage labels/i })).toBeVisible();
      const receipt = await waitForMutation<{ id?: number; title?: string }>(
        page,
        { urlPattern: '/api/v2/labels', method: 'POST' },
        async () => {
          await page.getByRole('link', { name: /new label/i }).click();
          await page.getByRole('textbox', { name: /^title$/i }).fill(title);
          await page.getByRole('button', { name: /^create$/i }).click();
        }
      );
      expect(receipt.status).toBe(201);
      expect(receipt.body?.title).toBe(title);
      labelId = receipt.body?.id;

      await page.goto('/labels');
      await expect(page.locator('main').getByText(title).first()).toBeVisible();
    } finally {
      if (labelId) {
        await api.login(user.username, user.password);
        await api.deleteLabel(labelId);
      }
    }
  });

  test('empty label title is rejected and keeps create modal open @p1 @regression', async ({ page }) => {
    await page.goto('/labels');
    await page.getByRole('link', { name: /new label/i }).click();
    await page.getByRole('textbox', { name: /^title$/i }).fill('');
    await expect(page.getByRole('button', { name: /^create$/i })).toBeDisabled();
  });

  test('seeded label renders in Manage Labels list @p1 @regression', async ({ page, request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const title = `Label Seeded ${unique('lbl')}`;
    await api.login(user.username, user.password);
    const created = await api.createLabel(title, '1973ff');
    expect(created.status).toBe(201);

    try {
      await page.goto('/labels');
      await expect(page.locator('main').getByText(title).first()).toBeVisible();
    } finally {
      await api.deleteLabel(created.body.id);
    }
  });

  test('labels API contract verifies create, list, and delete lifecycle @api-contract @p0', async ({ request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const title = `Label Api ${unique('lbl')}`;
    await api.login(user.username, user.password);

    const res = await api.createLabel(title, '1973ff');
    expect(res.status).toBe(201);
    expect(res.body.title).toBe(title);

    const list = await api.listLabels();
    expect(list.status).toBe(200);
    expect(list.body.items.some((i) => i.id === res.body.id)).toBe(true);

    const del = await api.deleteLabel(res.body.id);
    expect(del.status).toBe(204);
  });

  test('colleague persona cannot see private label owned by standard user @p1 @regression', async ({ request }) => {
    const owner = standardUser();
    const colleague = colleagueUser();
    const ownerApi = new VikunjaApi(request);
    const title = `Label Private ${unique('lbl')}`;
    await ownerApi.login(owner.username, owner.password);
    const created = await ownerApi.createLabel(title, '1973ff');
    expect(created.status).toBe(201);

    try {
      const colleagueApi = new VikunjaApi(request);
      await colleagueApi.login(colleague.username, colleague.password);
      const list = await colleagueApi.listLabels();
      expect(list.status).toBe(200);
      expect(list.body.items.some((i) => i.id === created.body.id)).toBe(false);
    } finally {
      await ownerApi.deleteLabel(created.body.id);
    }
  });
});
