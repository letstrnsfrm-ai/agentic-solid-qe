import { test, expect } from '@fixtures/app.fixture';
import { TeamBuilder } from '@data/team.builder';
import { UserBuilder } from '@data/user.builder';
import { captureMutationReceipt } from '@shared/api/mutation-receipt.helper';

test.describe('Vikunja Teams Management', () => {
  test('create new team via UI persists on /teams @p0 @smoke', async ({
    teamsPage,
    teamsApi,
    page,
  }) => {
    const user = UserBuilder.standardUser();
    const team = TeamBuilder.standard('UiCreate');
    let teamId: number | undefined;

    try {
      await test.step('Open /teams and create a new team', async () => {
        await teamsPage.open();
        await expect(teamsPage.panel.heading).toBeVisible();
        const receipt = await captureMutationReceipt<{ id?: number; name?: string }>(
          page,
          { urlPattern: '/api/v2/teams', method: 'POST' },
          () => teamsPage.panel.createTeam(team.name)
        );
        expect(receipt.status).toBe(201);
        expect(receipt.body?.name).toBe(team.name);
        teamId = receipt.body?.id;
      });

      await test.step('Verify created team persists on /teams list', async () => {
        await teamsPage.open();
        await expect(teamsPage.panel.teamLink(team.name)).toBeVisible();
      });
    } finally {
      if (teamId) {
        await teamsApi.login(user.username, user.password);
        await teamsApi.deleteTeam(teamId);
      }
    }
  });

  test('empty team name is rejected and disables creation @p1 @regression', async ({
    teamsPage,
  }) => {
    const empty = TeamBuilder.emptyName();

    await test.step('Open team creation form and leave team name empty', async () => {
      await teamsPage.open();
      await teamsPage.panel.createTeamLink.click();
      await teamsPage.panel.teamNameInput.fill(empty.name);
    });

    await test.step('Verify team creation submission is disabled for empty name', async () => {
      await expect(teamsPage.panel.createButton).toBeDisabled();
    });
  });

  test('seeded team renders on /teams and opens team detail @p1 @regression', async ({
    teamsPage,
    teamsApi,
    page,
  }) => {
    const user = UserBuilder.standardUser();
    const team = TeamBuilder.standard('Seeded');
    await teamsApi.login(user.username, user.password);
    const created = await teamsApi.createTeam(team.name, team.description);
    expect(created.status).toBe(201);

    try {
      await test.step('Navigate to /teams and verify seeded team is listed', async () => {
        await teamsPage.open();
        await expect(teamsPage.panel.teamLink(team.name)).toBeVisible();
      });

      await test.step('Open seeded team detail and verify team name is populated', async () => {
        await teamsPage.panel.openTeam(team.name);
        await expect(page).toHaveURL(new RegExp(`/teams/${created.body.id}/edit`));
        await expect(teamsPage.panel.teamNameInput).toHaveValue(team.name);
      });
    } finally {
      await teamsApi.deleteTeam(created.body.id);
    }
  });

  test('add colleague member to team and verify member appears @p1 @regression', async ({
    teamsPage,
    teamsApi,
    page,
  }) => {
    const owner = UserBuilder.standardUser();
    const colleague = UserBuilder.adminUser();
    const team = TeamBuilder.standard('Members');
    await teamsApi.login(owner.username, owner.password);
    const created = await teamsApi.createTeam(team.name, team.description);
    expect(created.status).toBe(201);

    try {
      await test.step('Open team detail and add colleague via member autocomplete', async () => {
        await teamsPage.openDetail(created.body.id);
        const receipt = await captureMutationReceipt<{ username?: string }>(
          page,
          { urlPattern: `/api/v2/teams/${created.body.id}/members`, method: 'POST' },
          () => teamsPage.panel.addMember(colleague.username)
        );
        expect(receipt.status).toBe(201);
        expect(receipt.body?.username).toBe(colleague.username);
      });

      await test.step('Verify added colleague appears in Team Members table', async () => {
        await expect(teamsPage.panel.memberCell(colleague.username)).toBeVisible();
      });
    } finally {
      await teamsApi.deleteTeam(created.body.id);
    }
  });

  test('delete team via detail settings removes it from /teams @p1 @regression', async ({
    teamsPage,
    teamsApi,
    page,
  }) => {
    const user = UserBuilder.standardUser();
    const team = TeamBuilder.standard('Delete');
    await teamsApi.login(user.username, user.password);
    const created = await teamsApi.createTeam(team.name, team.description);
    expect(created.status).toBe(201);
    let deleted = false;

    try {
      await test.step('Open team detail and delete team via confirmation dialog', async () => {
        await teamsPage.openDetail(created.body.id);
        const receipt = await captureMutationReceipt(
          page,
          { urlPattern: `/api/v2/teams/${created.body.id}`, method: 'DELETE' },
          () => teamsPage.panel.deleteCurrentTeam()
        );
        expect(receipt.status).toBe(204);
        deleted = true;
      });

      await test.step('Verify redirect to /teams and deleted team no longer appears', async () => {
        await expect(page).toHaveURL(/\/teams$/);
        await expect(teamsPage.panel.teamLink(team.name)).toBeHidden();
      });
    } finally {
      if (!deleted) {
        await teamsApi.deleteTeam(created.body.id);
      }
    }
  });

  test('teams API contract verifies create, list, and delete lifecycle @api-contract @p0', async ({
    teamsApi,
  }) => {
    const user = UserBuilder.standardUser();
    const team = TeamBuilder.standard('Api');
    await teamsApi.login(user.username, user.password);

    let createdId = 0;
    try {
      await test.step('Create team via POST /api/v2/teams and verify 201 response', async () => {
        const res = await teamsApi.createTeam(team.name, team.description);
        expect(res.status).toBe(201);
        expect(res.body.name).toBe(team.name);
        createdId = res.body.id;
      });

      await test.step('Verify team appears in GET /api/v2/teams and deletes cleanly', async () => {
        const list = await teamsApi.listTeams();
        expect(list.status).toBe(200);
        expect(list.body.items.some((i) => i.id === createdId)).toBe(true);

        const del = await teamsApi.deleteTeam(createdId);
        expect(del.status).toBe(204);
        createdId = 0;
      });
    } finally {
      if (createdId) {
        await teamsApi.deleteTeam(createdId);
      }
    }
  });
});
