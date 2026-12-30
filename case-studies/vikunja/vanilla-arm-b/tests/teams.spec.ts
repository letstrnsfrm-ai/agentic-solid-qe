import { test, expect } from '@playwright/test';
import { VikunjaApi } from '../helpers/api';
import { colleagueUser, standardUser, unique } from '../helpers/data';
import { waitForMutation } from '../helpers/http';

test.describe('Vikunja Teams Management', () => {
  test('create new team via UI persists on /teams @p0 @smoke', async ({ page, request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const name = `Team UiCreate ${unique('tm')}`;
    let teamId: number | undefined;

    try {
      await page.goto('/teams');
      await expect(page.getByRole('heading', { name: /^teams$/i })).toBeVisible();
      const receipt = await waitForMutation<{ id?: number; name?: string }>(
        page,
        { urlPattern: '/api/v2/teams', method: 'POST' },
        async () => {
          await page.locator('main').getByRole('link', { name: /create a team/i }).first().click();
          await page.getByRole('textbox', { name: /team name/i }).fill(name);
          await page.getByRole('button', { name: /^create$/i }).click();
        }
      );
      expect(receipt.status).toBe(201);
      expect(receipt.body?.name).toBe(name);
      teamId = receipt.body?.id;

      await page.goto('/teams');
      await expect(page.locator('main').getByRole('link', { name, exact: true }).first()).toBeVisible();
    } finally {
      if (teamId) {
        await api.login(user.username, user.password);
        await api.deleteTeam(teamId);
      }
    }
  });

  test('empty team name is rejected and disables creation @p1 @regression', async ({ page }) => {
    await page.goto('/teams');
    await page.locator('main').getByRole('link', { name: /create a team/i }).first().click();
    await page.getByRole('textbox', { name: /team name/i }).fill('');
    await expect(page.getByRole('button', { name: /^create$/i })).toBeDisabled();
  });

  test('seeded team renders on /teams and opens team detail @p1 @regression', async ({ page, request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const name = `Team Seeded ${unique('tm')}`;
    await api.login(user.username, user.password);
    const created = await api.createTeam(name, 'Seeded team');
    expect(created.status).toBe(201);

    try {
      await page.goto('/teams');
      const link = page.locator('main').getByRole('link', { name, exact: true }).first();
      await expect(link).toBeVisible();
      await link.click();
      await expect(page).toHaveURL(new RegExp(`/teams/${created.body.id}/edit`));
      await expect(page.getByRole('textbox', { name: /team name/i })).toHaveValue(name);
    } finally {
      await api.deleteTeam(created.body.id);
    }
  });

  test('add colleague member to team and verify member appears @p1 @regression', async ({ page, request }) => {
    const owner = standardUser();
    const colleague = colleagueUser();
    const api = new VikunjaApi(request);
    const name = `Team Members ${unique('tm')}`;
    await api.login(owner.username, owner.password);
    const created = await api.createTeam(name, 'Members team');
    expect(created.status).toBe(201);

    try {
      await page.goto(`/teams/${created.body.id}/edit`);
      const receipt = await waitForMutation<{ username?: string }>(
        page,
        { urlPattern: `/api/v2/teams/${created.body.id}/members`, method: 'POST' },
        async () => {
          const search = page.locator('main').getByRole('combobox', { name: /type to search a user/i });
          await search.click();
          await search.pressSequentially(colleague.username, { delay: 20 });
          await page.getByRole('option', { name: new RegExp(colleague.username, 'i') }).first().click();
          await page.locator('main').getByRole('button', { name: /add to team/i }).click();
        }
      );
      expect(receipt.status).toBe(201);
      expect(receipt.body?.username).toBe(colleague.username);
      await expect(
        page.locator('main').getByRole('table').getByRole('cell', { name: new RegExp(colleague.username, 'i') }).first()
      ).toBeVisible();
    } finally {
      await api.deleteTeam(created.body.id);
    }
  });

  test('delete team via detail settings removes it from /teams @p1 @regression', async ({ page, request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const name = `Team Delete ${unique('tm')}`;
    await api.login(user.username, user.password);
    const created = await api.createTeam(name, 'Delete team');
    expect(created.status).toBe(201);
    let deleted = false;

    try {
      await page.goto(`/teams/${created.body.id}/edit`);
      const receipt = await waitForMutation(
        page,
        { urlPattern: `/api/v2/teams/${created.body.id}`, method: 'DELETE' },
        async () => {
          await page.locator('main').getByRole('button', { name: /delete the team/i }).click();
          await page.getByRole('button', { name: /do it/i }).click();
        }
      );
      expect(receipt.status).toBe(204);
      deleted = true;

      await expect(page).toHaveURL(/\/teams$/);
      await expect(page.locator('main').getByRole('link', { name, exact: true }).first()).toBeHidden();
    } finally {
      if (!deleted) {
        await api.deleteTeam(created.body.id);
      }
    }
  });

  test('teams API contract verifies create, list, and delete lifecycle @api-contract @p0', async ({ request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const name = `Team Api ${unique('tm')}`;
    await api.login(user.username, user.password);

    let createdId = 0;
    try {
      const res = await api.createTeam(name, 'API contract team');
      expect(res.status).toBe(201);
      expect(res.body.name).toBe(name);
      createdId = res.body.id;

      const list = await api.listTeams();
      expect(list.status).toBe(200);
      expect(list.body.items.some((i) => i.id === createdId)).toBe(true);

      const del = await api.deleteTeam(createdId);
      expect(del.status).toBe(204);
      createdId = 0;
    } finally {
      if (createdId) {
        await api.deleteTeam(createdId);
      }
    }
  });
});
