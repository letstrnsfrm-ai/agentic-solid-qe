import { test, expect } from '@playwright/test';
import { VikunjaApi } from '../helpers/api';
import { standardUser, unique } from '../helpers/data';
import { waitForMutation } from '../helpers/http';

test.describe('Vikunja Tasks & Subtasks Lifecycle', () => {
  test('quick-add task from Overview creates task and renders it @p0 @smoke', async ({ page, request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const title = `Task Overview ${unique('tsk')}`;
    let createdTaskId: number | undefined;

    try {
      await page.goto('/');
      const receipt = await waitForMutation<{ id?: number }>(
        page,
        { urlPattern: '/tasks', method: 'POST' },
        async () => {
          await page.getByRole('textbox', { name: /add a task/i }).fill(title);
          await page.getByRole('button', { name: /^add$/i }).click();
        }
      );
      expect(receipt.status).toBe(201);
      expect(receipt.ok).toBe(true);
      createdTaskId = receipt.body?.id;

      await expect(page.locator('main').getByRole('link', { name: title }).first()).toBeVisible();
    } finally {
      if (createdTaskId) {
        await api.login(user.username, user.password);
        await api.deleteTask(createdTaskId);
      }
    }
  });

  test('add task inside a project list persists across reload @p0 @smoke', async ({ page, request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const projTitle = `TaskProj ${unique('prj')}`;
    const taskTitle = `Task InProj ${unique('tsk')}`;
    await api.login(user.username, user.password);
    const seededProj = await api.createProject(projTitle);
    expect(seededProj.status).toBe(201);

    try {
      await page.goto(`/projects/${seededProj.body.id}`);
      const receipt = await waitForMutation<{ id?: number }>(
        page,
        { urlPattern: `/api/v2/projects/${seededProj.body.id}/tasks`, method: 'POST' },
        async () => {
          await page.getByRole('textbox', { name: /add a task/i }).fill(taskTitle);
          await page.getByRole('button', { name: /^add$/i }).click();
        }
      );
      expect(receipt.status).toBe(201);
      expect(receipt.ok).toBe(true);

      await page.reload();
      await expect(page.locator('main').getByRole('link', { name: taskTitle }).first()).toBeVisible();
    } finally {
      try {
        await api.deleteProject(seededProj.body.id);
      } catch {
        /* ignore teardown error after primary timeout */
      }
    }
  });

  test('empty task title does not create a task in project @p1 @regression', async ({ page, request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const projTitle = `EmptyTask ${unique('prj')}`;
    await api.login(user.username, user.password);
    const seededProj = await api.createProject(projTitle);
    expect(seededProj.status).toBe(201);

    try {
      await page.goto(`/projects/${seededProj.body.id}`);
      const input = page.getByRole('textbox', { name: /add a task/i });
      await input.fill('');
      await expect(input).toHaveValue('');
      await expect(page.getByRole('button', { name: /^add$/i })).toBeDisabled();
    } finally {
      try {
        await api.deleteProject(seededProj.body.id);
      } catch {
        /* ignore teardown error after primary timeout */
      }
    }
  });

  test('open task detail page displays task title and Back to project navigation @p0 @regression', async ({
    page,
    request,
  }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const projTitle = `DetailProj ${unique('prj')}`;
    const taskTitle = `Detail ${unique('tsk')}`;
    const description = 'Automated task detail description';
    await api.login(user.username, user.password);
    const seededProj = await api.createProject(projTitle);
    const seededTask = await api.createTask(seededProj.body.id, taskTitle, { description });
    expect(seededTask.status).toBe(201);

    try {
      await page.goto(`/tasks/${seededTask.body.id}`);
      await expect(page.locator('main')).toContainText(taskTitle);
      await expect(page.locator('main')).toContainText(description);
      await page.getByRole('button', { name: /back to project/i }).click();
      await expect(page).toHaveURL(new RegExp(`/projects/${seededProj.body.id}`));
    } finally {
      try {
        await api.deleteProject(seededProj.body.id);
      } catch {
        /* ignore teardown error after primary timeout */
      }
    }
  });

  test('mark task done from project list updates completion status @p0 @regression', async ({ page, request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const projTitle = `DoneProj ${unique('prj')}`;
    const taskTitle = `Complete ${unique('tsk')}`;
    await api.login(user.username, user.password);
    const seededProj = await api.createProject(projTitle);
    const seededTask = await api.createTask(seededProj.body.id, taskTitle);
    expect(seededTask.status).toBe(201);

    try {
      await page.goto(`/tasks/${seededTask.body.id}`);
      const receipt = await waitForMutation<{ done?: boolean }>(
        page,
        { urlPattern: `/api/v2/tasks/${seededTask.body.id}`, method: 'PATCH' },
        async () => {
          await page.getByRole('button', { name: /mark done|done|undone/i }).first().click();
        }
      );
      expect(receipt.status).toBe(200);
      expect(receipt.body?.done).toBe(true);

      await page.reload();
      await expect(page.locator('main')).toContainText(/done/i);
    } finally {
      try {
        await api.deleteProject(seededProj.body.id);
      } catch {
        /* ignore teardown error after primary timeout */
      }
    }
  });

  test('delete task from task detail removes task from project @p1 @regression', async ({ page, request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const projTitle = `DelTaskProj ${unique('prj')}`;
    const taskTitle = `ToDelete ${unique('tsk')}`;
    await api.login(user.username, user.password);
    const seededProj = await api.createProject(projTitle);
    const seededTask = await api.createTask(seededProj.body.id, taskTitle);
    expect(seededTask.status).toBe(201);

    try {
      await page.goto(`/tasks/${seededTask.body.id}`);
      const receipt = await waitForMutation(
        page,
        { urlPattern: `/api/v2/tasks/${seededTask.body.id}`, method: 'DELETE' },
        async () => {
          await page.getByRole('button', { name: /^delete$/i }).first().click();
        }
      );
      expect(receipt.status).toBe(204);

      await page.goto(`/projects/${seededProj.body.id}`);
      await expect(page.locator('main').getByRole('link', { name: taskTitle })).toHaveCount(0);
    } finally {
      try {
        await api.deleteProject(seededProj.body.id);
      } catch {
        /* ignore teardown error after primary timeout */
      }
    }
  });

  test('upcoming tasks route displays due task @p1 @regression', async ({ page, request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const projTitle = `UpcomingProj ${unique('prj')}`;
    const taskTitle = `DueTomorrow ${unique('tsk')}`;
    const tomorrowIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    await api.login(user.username, user.password);
    const seededProj = await api.createProject(projTitle);
    const seededTask = await api.createTask(seededProj.body.id, taskTitle, { due_date: tomorrowIso });
    expect(seededTask.status).toBe(201);

    try {
      await page.goto('/tasks/by/upcoming');
      await expect(page.locator('main')).toContainText(taskTitle);
    } finally {
      try {
        await api.deleteProject(seededProj.body.id);
      } catch {
        /* ignore teardown error after primary timeout */
      }
    }
  });

  test('tasks API contract creates and deletes tasks cleanly @api-contract @p0', async ({ request }) => {
    const user = standardUser();
    const api = new VikunjaApi(request);
    const projTitle = `TaskApi ${unique('prj')}`;
    const taskTitle = `ApiItem ${unique('tsk')}`;
    await api.login(user.username, user.password);
    const seededProj = await api.createProject(projTitle);
    expect(seededProj.status).toBe(201);

    try {
      const created = await api.createTask(seededProj.body.id, taskTitle, { priority: 3 });
      expect(created.status).toBe(201);
      expect(created.body.title).toBe(taskTitle);
      expect(created.body.priority).toBe(3);

      const deleted = await api.deleteTask(created.body.id);
      expect(deleted.status).toBe(204);
    } finally {
      try {
        await api.deleteProject(seededProj.body.id);
      } catch {
        /* ignore teardown error after primary timeout */
      }
    }
  });

  test('quick search trigger opens search modal from header bar @p2 @regression', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /open the search\/quick action bar/i }).click();
    await expect(
      page.getByRole('textbox', { name: /search|jump|quick/i }).or(page.getByRole('dialog').getByRole('textbox')).first()
    ).toBeVisible();
  });
});
