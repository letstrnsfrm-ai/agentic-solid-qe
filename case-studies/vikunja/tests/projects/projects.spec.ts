import { test, expect } from '@fixtures/app.fixture';
import { ProjectBuilder } from '@data/project.builder';
import { UserBuilder } from '@data/user.builder';
import { captureMutationReceipt } from '@shared/api/mutation-receipt.helper';

test.describe('Vikunja Projects CRUD & Lifecycle', () => {
  test('create new project via UI opens project view and persists in sidebar @p0 @smoke', async ({
    projectsPage,
    vikunjaApi,
    page,
  }) => {
    const project = ProjectBuilder.standard('Create');
    const user = UserBuilder.standardUser();
    let createdId: number | undefined;

    try {
      await test.step('Navigate to Projects and open New Project form', async () => {
        await projectsPage.openList();
        await projectsPage.list.openNewProject();
        await expect(page).toHaveURL(/\/projects\/new/);
      });

      await test.step('Submit new project and capture POST /api/v2/projects 201 receipt', async () => {
        const receipt = await captureMutationReceipt<{ id?: number; title?: string }>(
          page,
          { urlPattern: '/api/v2/projects', method: 'POST' },
          () => projectsPage.form.createProject(project.title)
        );
        expect(receipt.status).toBe(201);
        expect(receipt.body?.title).toBe(project.title);
        createdId = receipt.body?.id;
      });

      await test.step('Verify redirect to project view and sidebar listing', async () => {
        await expect(page).toHaveURL(/\/projects\/\d+/);
        await expect(projectsPage.list.sidebarProjectLink(project.title)).toBeVisible();
      });
    } finally {
      if (createdId) {
        await vikunjaApi.login(user.username, user.password);
        await vikunjaApi.deleteProject(createdId);
      }
    }
  });

  test('empty project title is rejected and stays on /projects/new @p1 @regression', async ({
    projectsPage,
    page,
  }) => {
    const empty = ProjectBuilder.emptyTitle();

    await test.step('Open New Project form and leave title blank', async () => {
      await projectsPage.openNew();
      await projectsPage.form.titleInput.fill(empty.title);
    });

    await test.step('Verify creation is disabled and route stays on /projects/new', async () => {
      await expect(page).toHaveURL(new RegExp(empty.route));
      await expect(projectsPage.form.createButton).toBeDisabled();
    });
  });

  test('cancel button on new project form returns without creating @p2 @regression', async ({
    projectsPage,
    page,
  }) => {
    await test.step('Open New Project form and cancel creation', async () => {
      await projectsPage.openList();
      await projectsPage.list.openNewProject();
      await expect(page).toHaveURL(/\/projects\/new/);
      await projectsPage.form.cancelButton.click();
    });

    await test.step('Verify navigation leaves /projects/new', async () => {
      await expect(page).not.toHaveURL(/\/projects\/new/);
    });
  });

  test('rename project via settings edit persists updated title across reload @p0 @regression', async ({
    projectsPage,
    vikunjaApi,
    page,
  }) => {
    const user = UserBuilder.standardUser();
    const project = ProjectBuilder.standard('Rename');
    await vikunjaApi.login(user.username, user.password);
    const seeded = await vikunjaApi.createProject(project.title);
    expect(seeded.status).toBe(201);
    const projectId = seeded.body.id;

    try {
      await test.step('Open project settings edit form and save renamed title', async () => {
        await projectsPage.openEdit(projectId);
        const receipt = await captureMutationReceipt<{ title?: string }>(
          page,
          { urlPattern: `/api/v2/projects/${projectId}`, method: 'PUT' },
          () => projectsPage.form.renameProject(project.updatedTitle)
        );
        expect(receipt.status).toBe(200);
        expect(receipt.body?.title).toBe(project.updatedTitle);
      });

      await test.step('Reload projects list and verify renamed project appears', async () => {
        await projectsPage.openList();
        await expect(projectsPage.list.projectLink(project.updatedTitle)).toBeVisible();
      });
    } finally {
      await vikunjaApi.deleteProject(projectId);
    }
  });

  test('delete project via settings removes project from list @p0 @regression', async ({
    projectsPage,
    vikunjaApi,
    page,
  }) => {
    const user = UserBuilder.standardUser();
    const project = ProjectBuilder.standard('Delete');
    await vikunjaApi.login(user.username, user.password);
    const seeded = await vikunjaApi.createProject(project.title);
    expect(seeded.status).toBe(201);
    const projectId = seeded.body.id;

    await test.step('Open project settings and confirm deletion', async () => {
      await projectsPage.openEdit(projectId);
      const receipt = await captureMutationReceipt(
        page,
        { urlPattern: `/api/v2/projects/${projectId}`, method: 'DELETE' },
        () => projectsPage.form.deleteProject()
      );
      expect(receipt.status).toBe(204);
    });

    await test.step('Verify deleted project no longer appears in /projects', async () => {
      await projectsPage.openList();
      await expect(projectsPage.list.projectLink(project.title)).toHaveCount(0);
    });
  });

  test('projects list displays seeded project and supports Show Archived toggle @p1 @regression', async ({
    projectsPage,
    vikunjaApi,
  }) => {
    const user = UserBuilder.standardUser();
    const project = ProjectBuilder.standard('List');
    await vikunjaApi.login(user.username, user.password);
    const seeded = await vikunjaApi.createProject(project.title);
    expect(seeded.status).toBe(201);

    try {
      await test.step('Verify seeded project is listed on /projects', async () => {
        await projectsPage.openList();
        await expect(projectsPage.list.projectLink(project.title)).toBeVisible();
      });

      await test.step('Enable Show Archived filter and verify active state', async () => {
        await projectsPage.list.toggleShowArchived();
        await expect(projectsPage.list.showArchivedCheckbox).toBeChecked();
      });
    } finally {
      await vikunjaApi.deleteProject(seeded.body.id);
    }
  });

  test('projects API contract verifies create, read, delete, and 404 on unknown ID @api-contract @p0', async ({
    vikunjaApi,
  }) => {
    const user = UserBuilder.standardUser();
    const project = ProjectBuilder.standard('Api');
    const routes = ProjectBuilder.routes();

    await test.step('Authenticate via VikunjaApiClient', async () => {
      const loginRes = await vikunjaApi.login(user.username, user.password);
      expect(loginRes.status).toBe(200);
      expect(loginRes.body.token).toBeTruthy();
    });

    let projectId = 0;
    await test.step('Create and read back project via REST API', async () => {
      const created = await vikunjaApi.createProject(project.title, project.description);
      expect(created.status).toBe(201);
      expect(created.body.title).toBe(project.title);
      projectId = created.body.id;

      const fetched = await vikunjaApi.getProject(projectId);
      expect(fetched.status).toBe(200);
      expect(fetched.body.id).toBe(projectId);
    });

    await test.step('Delete project and verify unknown project returns 404', async () => {
      const deleted = await vikunjaApi.deleteProject(projectId);
      expect(deleted.status).toBe(204);

      const missing = await vikunjaApi.getProject(routes.unknownId);
      expect(missing.status).toBe(404);
    });
  });

  test('colleague persona cannot access private project owned by standard user (RBAC 403/404) @p0 @regression', async ({
    vikunjaApi,
    request,
  }) => {
    const owner = UserBuilder.standardUser();
    const colleague = UserBuilder.adminUser();
    const project = ProjectBuilder.standard('PrivateRbac');

    await vikunjaApi.login(owner.username, owner.password);
    const created = await vikunjaApi.createProject(project.title);
    expect(created.status).toBe(201);

    try {
      await test.step('Verify colleague API client is denied access to owner private project', async () => {
        const colleagueApi = new (vikunjaApi.constructor as new (r: typeof request) => typeof vikunjaApi)(request);
        const loginRes = await colleagueApi.login(colleague.username, colleague.password);
        expect(loginRes.status).toBe(200);
        const forbiddenRes = await colleagueApi.getProject(created.body.id);
        expect([403, 404]).toContain(forbiddenRes.status);
      });
    } finally {
      await vikunjaApi.deleteProject(created.body.id);
    }
  });
});
