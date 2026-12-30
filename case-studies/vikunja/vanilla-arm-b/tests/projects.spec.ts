import { test, expect } from '@playwright/test';
import { VikunjaApi } from '../helpers/api';
import { colleagueUser, standardUser, unique } from '../helpers/data';
import { waitForMutation } from '../helpers/http';

test.describe('Vikunja Projects CRUD & Lifecycle', () => {
  test('create new project via UI opens project view and persists in sidebar @p0 @smoke', async ({ page, request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const title = `Project Create ${unique('prj')}`;
    let createdId: number | undefined;

    try {
      await page.goto('/projects');
      await page.getByRole('link', { name: /new project/i }).click();
      await expect(page).toHaveURL(/\/projects\/new/);

      const receipt = await waitForMutation<{ id?: number; title?: string }>(
        page,
        { urlPattern: '/api/v2/projects', method: 'POST' },
        async () => {
          await page.getByRole('textbox', { name: /^title$/i }).fill(title);
          await page.getByRole('button', { name: /^create$/i }).click();
        }
      );
      expect(receipt.status).toBe(201);
      expect(receipt.body?.title).toBe(title);
      createdId = receipt.body?.id;

      await expect(page).toHaveURL(/\/projects\/\d+/);
      await expect(
        page.getByRole('navigation', { name: /projects/i }).getByRole('link', { name: title }).first()
      ).toBeVisible();
    } finally {
      if (createdId) {
        await api.login(user.username, user.password);
        await api.deleteProject(createdId);
      }
    }
  });

  test('empty project title is rejected and stays on /projects/new @p1 @regression', async ({ page }) => {
    await page.goto('/projects/new');
    await page.getByRole('textbox', { name: /^title$/i }).fill('');
    await expect(page).toHaveURL(/\/projects\/new/);
    await expect(page.getByRole('button', { name: /^create$/i })).toBeDisabled();
  });

  test('cancel button on new project form returns without creating @p2 @regression', async ({ page }) => {
    await page.goto('/projects');
    await page.getByRole('link', { name: /new project/i }).click();
    await expect(page).toHaveURL(/\/projects\/new/);
    await page.getByRole('button', { name: /^cancel$/i }).click();
    await expect(page).not.toHaveURL(/\/projects\/new/);
  });

  test('rename project via settings edit persists updated title across reload @p0 @regression', async ({
    page,
    request,
  }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const title = `Project Rename ${unique('prj')}`;
    const updatedTitle = `${title} Updated`;
    await api.login(user.username, user.password);
    const seeded = await api.createProject(title);
    expect(seeded.status).toBe(201);
    const projectId = seeded.body.id;

    try {
      await page.goto(`/projects/${projectId}/settings/edit`);
      const receipt = await waitForMutation<{ title?: string }>(
        page,
        { urlPattern: `/api/v2/projects/${projectId}`, method: 'PUT' },
        async () => {
          await page.getByRole('textbox', { name: /^title$/i }).fill(updatedTitle);
          await page.getByRole('button', { name: /^save$/i }).click();
        }
      );
      expect(receipt.status).toBe(200);
      expect(receipt.body?.title).toBe(updatedTitle);

      await page.goto('/projects');
      await expect(page.locator('main').getByRole('link', { name: updatedTitle }).first()).toBeVisible();
    } finally {
      await api.deleteProject(projectId);
    }
  });

  test('delete project via settings removes project from list @p0 @regression', async ({ page, request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const title = `Project Delete ${unique('prj')}`;
    await api.login(user.username, user.password);
    const seeded = await api.createProject(title);
    expect(seeded.status).toBe(201);
    const projectId = seeded.body.id;

    await page.goto(`/projects/${projectId}/settings/edit`);
    const receipt = await waitForMutation(
      page,
      { urlPattern: `/api/v2/projects/${projectId}`, method: 'DELETE' },
      async () => {
        await page.getByRole('button', { name: /^delete$/i }).click();
        await page.getByRole('button', { name: /do it|delete|confirm/i }).last().click();
      }
    );
    expect(receipt.status).toBe(204);

    await page.goto('/projects');
    await expect(page.locator('main').getByRole('link', { name: title })).toHaveCount(0);
  });

  test('projects list displays seeded project and supports Show Archived toggle @p1 @regression', async ({
    page,
    request,
  }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const title = `Project List ${unique('prj')}`;
    await api.login(user.username, user.password);
    const seeded = await api.createProject(title);
    expect(seeded.status).toBe(201);

    try {
      await page.goto('/projects');
      await expect(page.locator('main').getByRole('link', { name: title }).first()).toBeVisible();
      await page.getByText(/show archived/i).click();
      await expect(page.getByRole('checkbox', { name: /show archived/i })).toBeChecked();
    } finally {
      await api.deleteProject(seeded.body.id);
    }
  });

  test('projects API contract verifies create, read, delete, and 404 on unknown ID @api-contract @p0', async ({
    request,
  }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const title = `Project Api ${unique('prj')}`;

    const loginRes = await api.login(user.username, user.password);
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.token).toBeTruthy();

    const created = await api.createProject(title, 'Contract test project');
    expect(created.status).toBe(201);
    expect(created.body.title).toBe(title);

    const fetched = await api.getProject(created.body.id);
    expect(fetched.status).toBe(200);
    expect(fetched.body.id).toBe(created.body.id);

    const deleted = await api.deleteProject(created.body.id);
    expect(deleted.status).toBe(204);

    const missing = await api.getProject(999999999);
    expect(missing.status).toBe(404);
  });

  test('colleague persona cannot access private project owned by standard user (RBAC 403/404) @p0 @regression', async ({
    request,
  }) => {
    const owner = standardUser();
    const colleague = colleagueUser();
    const ownerApi = new VikunjaApi(request);
    const title = `Project PrivateRbac ${unique('prj')}`;

    await ownerApi.login(owner.username, owner.password);
    const created = await ownerApi.createProject(title);
    expect(created.status).toBe(201);

    try {
      const colleagueApi = new VikunjaApi(request);
      const loginRes = await colleagueApi.login(colleague.username, colleague.password);
      expect(loginRes.status).toBe(200);
      const forbiddenRes = await colleagueApi.getProject(created.body.id);
      expect([403, 404]).toContain(forbiddenRes.status);
    } finally {
      await ownerApi.deleteProject(created.body.id);
    }
  });
});
