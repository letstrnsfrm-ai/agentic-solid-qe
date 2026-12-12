import { test, expect } from '@fixtures/pages.fixture';
import { CandidateBuilder } from '@data/candidate.builder';

test.describe('Recruitment', () => {
  test('candidates list loads with a record count @p0 @oracle:recruitment-candidate-list', async ({
    recruitmentPage,
  }) => {
    await test.step('open the candidates list', async () => {
      await recruitmentPage.gotoCandidates();
    });
    await test.step('candidates are listed with a count', async () => {
      expect(await recruitmentPage.table.recordTotal()).toBeGreaterThan(0);
      expect((await recruitmentPage.table.rowTexts()).length).toBeGreaterThan(0);
    });
  });

  test('search by candidate name narrows to that candidate @smoke', async ({ recruitmentPage, stateSeeder }) => {
    let firstName = '';
    await test.step('search for a live candidate by name', async () => {
      const candidates = await stateSeeder.listCandidates();
      const sample = candidates.find((c) => /^[A-Za-z]{2,}$/.test(c.firstName));
      test.skip(!sample, '@guard-reason: no named candidate sample from the live API');
      firstName = sample?.firstName ?? '';
      await recruitmentPage.gotoCandidates();
      await recruitmentPage.searchByCandidateName(`${sample?.firstName} ${sample?.lastName}`);
    });
    await test.step('the matching candidate is listed', async () => {
      const rows = await recruitmentPage.table.rowTexts();
      expect(rows.some((r) => r.includes(firstName))).toBe(true);
    });
  });

  test('filter by vacancy narrows to that vacancy @regression @oracle:recruitment-vacancy-filter', async ({
    recruitmentPage,
    stateSeeder,
  }) => {
    let vacancy = '';
    await test.step('filter by a vacancy that has live candidates', async () => {
      const candidates = await stateSeeder.listCandidates();
      const sample = candidates.find((c) => c.vacancy?.name);
      test.skip(!sample?.vacancy?.name, '@guard-reason: no candidate with a vacancy in the live API sample');
      vacancy = sample?.vacancy?.name ?? '';
      await recruitmentPage.gotoCandidates();
      const picked = await recruitmentPage.filterByVacancy(vacancy);
      test.skip(!picked, '@guard-reason: sampled vacancy not offered in the live filter');
    });
    await test.step('listed candidates belong to that vacancy', async () => {
      expect(await recruitmentPage.table.recordTotal()).toBeGreaterThan(0);
      const rows = await recruitmentPage.table.rowTexts();
      for (const row of rows) expect(row).toContain(vacancy);
    });
  });

  test('filter by status narrows to that status @regression', async ({ recruitmentPage }) => {
    let picked: string | null = null;
    await test.step('filter by a live candidate status', async () => {
      await recruitmentPage.gotoCandidates();
      picked = await recruitmentPage.filterByStatus();
    });
    await test.step('listed candidates carry that status or none match', async () => {
      test.skip(!picked, '@guard-reason: no status options on the live demo');
      const rows = await recruitmentPage.table.rowTexts();
      for (const row of rows) expect(row).toContain(picked as string);
    });
  });

  test('filter by hiring manager narrows the list @regression', async ({ recruitmentPage }) => {
    let picked: string | null = null;
    await test.step('filter by a live hiring manager', async () => {
      await recruitmentPage.gotoCandidates();
      picked = await recruitmentPage.filterByHiringManager();
    });
    await test.step('the filtered list settles with a count', async () => {
      test.skip(!picked, '@guard-reason: no hiring-manager options on the live demo');
      expect(await recruitmentPage.table.countText()).toMatch(/Records Found/);
    });
  });

  test('add candidate form opens @smoke', async ({ recruitmentPage }) => {
    await test.step('start adding a candidate', async () => {
      await recruitmentPage.gotoCandidates();
      await recruitmentPage.openAddCandidate();
    });
    await test.step('candidate fields are offered', async () => {
      const labels = await recruitmentPage.addCandidateFieldLabels();
      expect(labels).toEqual(expect.arrayContaining(['Full Name', 'Vacancy', 'Email']));
    });
  });

  test('add candidate validation requires name and email @regression', async ({ recruitmentPage }) => {
    let messages: string[] = [];
    await test.step('submit the empty candidate form', async () => {
      await recruitmentPage.gotoCandidates();
      await recruitmentPage.openAddCandidate();
      messages = await recruitmentPage.attemptEmptyAddCandidate();
    });
    await test.step('the three required fields are flagged', async () => {
      expect(messages.filter((m) => m === 'Required')).toHaveLength(3);
    });
  });

  // @safety-exception: creates a unique candidate on the shared demo, deleted in finally
  test('create candidate appears in the candidate list @p0', async ({ recruitmentPage }) => {
    const data = CandidateBuilder.uniqueCandidate();
    try {
      await test.step('create a unique candidate', async () => {
        await recruitmentPage.gotoCandidates();
        await recruitmentPage.openAddCandidate();
        await recruitmentPage.createCandidate(data);
      });
      await test.step('the new candidate is findable in the list', async () => {
        await recruitmentPage.gotoCandidates();
        await recruitmentPage.searchByCandidateName(data.fullName);
        const rows = await recruitmentPage.table.rowTexts();
        expect(rows.some((r) => r.includes(data.firstName))).toBe(true);
      });
    } finally {
      await recruitmentPage.gotoCandidates().catch(() => undefined);
      await recruitmentPage.searchByCandidateName(data.fullName).catch(() => undefined);
      await recruitmentPage.table.deleteRowContaining(data.firstName).catch(() => undefined);
    }
  });

  test('vacancies list loads with a record count @regression', async ({ recruitmentPage }) => {
    await test.step('open the vacancies list', async () => {
      await recruitmentPage.gotoVacancies();
    });
    await test.step('vacancies or the empty state are shown', async () => {
      expect(await recruitmentPage.table.countText()).toMatch(/Records Found/);
    });
  });

  test('candidate record opens from the list @regression', async ({ recruitmentPage }) => {
    let opened = false;
    await test.step('open the first listed candidate', async () => {
      await recruitmentPage.gotoCandidates();
      opened = await recruitmentPage.viewFirstCandidate();
    });
    await test.step('the candidate record is shown', async () => {
      test.skip(!opened, '@guard-reason: no candidates listed on the live demo');
      expect((await recruitmentPage.candidateNameValue()).length).toBeGreaterThan(0);
    });
  });
});
