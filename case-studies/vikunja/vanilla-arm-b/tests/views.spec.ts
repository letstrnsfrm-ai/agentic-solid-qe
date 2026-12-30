import { test, expect } from '@playwright/test';
import { VikunjaApi } from '../helpers/api';
import { standardUser, unique } from '../helpers/data';
import { waitForMutation } from '../helpers/http';

test.describe('Vikunja Project Views (List, Kanban, Table, Gantt)', () => {
  test('switch across List, Gantt, Table, and Kanban tabs within a project @p0 @smoke', async ({ page, request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const projTitle = `Views ${unique('prj')}`;
    const taskTitle = `ViewItem ${unique('tsk')}`;
    await api.login(user.username, user.password);
    const seededProj = await api.createProject(projTitle);
    await api.createTask(seededProj.body.id, taskTitle);

    try {
      await page.goto(`/projects/${seededProj.body.id}`);
      await expect(page.locator('main').getByRole('link', { name: taskTitle }).first()).toBeVisible();

      await page.getByRole('link', { name: /^table$/i }).click();
      await expect(page.locator('table').first()).toContainText(taskTitle);

      await page.getByRole('link', { name: /^kanban$/i }).click();
      await expect(page.locator('main')).toContainText(taskTitle);

      await page.getByRole('link', { name: /^gantt$/i }).click();
      await expect(page).toHaveURL(new RegExp(`/projects/${seededProj.body.id}/\\d+`));
    } finally {
      await api.deleteProject(seededProj.body.id);
    }
  });

  test('Kanban view creates a new bucket and persists it @p0 @regression', async ({ page, request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const projTitle = `Kanban ${unique('prj')}`;
    const bucketTitle = `Review ${unique('bkt')}`;
    await api.login(user.username, user.password);
    const seededProj = await api.createProject(projTitle);

    try {
      await page.goto(`/projects/${seededProj.body.id}`);
      await page.getByRole('link', { name: /^kanban$/i }).click();
      const addBucketBtn = page.getByRole('button', { name: /create a bucket|add bucket/i }).first();
      await expect(addBucketBtn).toBeVisible();

      const receipt = await waitForMutation<{ title?: string }>(
        page,
        { urlPattern: '/buckets', method: 'POST' },
        async () => {
          await addBucketBtn.click();
          const input = page.getByRole('textbox').last();
          await input.fill(bucketTitle);
          await input.press('Enter');
        }
      );
      expect(receipt.status).toBe(201);
      expect(receipt.body?.title).toBe(bucketTitle);

      await page.reload();
      await expect(page.locator('main')).toContainText(bucketTitle);
    } finally {
      await api.deleteProject(seededProj.body.id);
    }
  });

  test('Table view renders seeded tasks in tabular structure @p1 @regression', async ({ page, request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const projTitle = `Table ${unique('prj')}`;
    const t1 = `RowA ${unique('tsk')}`;
    const t2 = `RowB ${unique('tsk')}`;
    await api.login(user.username, user.password);
    const seededProj = await api.createProject(projTitle);
    await api.createTask(seededProj.body.id, t1);
    await api.createTask(seededProj.body.id, t2);

    try {
      await page.goto(`/projects/${seededProj.body.id}`);
      await page.getByRole('link', { name: /^table$/i }).click();
      await expect(page.locator('table').first()).toContainText(t1);
      await expect(page.locator('table').first()).toContainText(t2);
    } finally {
      await api.deleteProject(seededProj.body.id);
    }
  });

  test('List view displays Sort and Filters controls @p1 @regression', async ({ page, request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const projTitle = `Controls ${unique('prj')}`;
    await api.login(user.username, user.password);
    const seededProj = await api.createProject(projTitle);

    try {
      await page.goto(`/projects/${seededProj.body.id}`);
      await expect(page.getByRole('button', { name: /^sort$/i })).toBeVisible();
      await expect(page.getByRole('button', { name: /^filters$/i })).toBeVisible();
    } finally {
      await api.deleteProject(seededProj.body.id);
    }
  });

  test('Gantt view loads without runtime errors on project with tasks @p2 @regression', async ({ page, request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const projTitle = `Gantt ${unique('prj')}`;
    const taskTitle = `Timeline ${unique('tsk')}`;
    const startIso = new Date().toISOString();
    const endIso = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
    await api.login(user.username, user.password);
    const seededProj = await api.createProject(projTitle);
    await api.createTask(seededProj.body.id, taskTitle, { start_date: startIso, end_date: endIso });

    try {
      await page.goto(`/projects/${seededProj.body.id}`);
      await page.getByRole('link', { name: /^gantt$/i }).click();
      await expect(page.locator('main')).toContainText(taskTitle);
    } finally {
      await api.deleteProject(seededProj.body.id);
    }
  });

  test('switching back from Kanban to List preserves project tasks @p1 @regression', async ({ page, request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const projTitle = `RoundTrip ${unique('prj')}`;
    const taskTitle = `Persist ${unique('tsk')}`;
    await api.login(user.username, user.password);
    const seededProj = await api.createProject(projTitle);
    await api.createTask(seededProj.body.id, taskTitle);

    try {
      await page.goto(`/projects/${seededProj.body.id}`);
      await page.getByRole('link', { name: /^kanban$/i }).click();
      await expect(page.locator('main')).toContainText(taskTitle);
      await page.getByRole('link', { name: /^list$/i }).click();
      await expect(page.locator('main').getByRole('link', { name: taskTitle }).first()).toBeVisible();
    } finally {
      await api.deleteProject(seededProj.body.id);
    }
  });
});
