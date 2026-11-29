import { test, expect } from '@fixtures/app.fixture';
import { Wave2DataBuilder } from '@data/wave2.builder';

test.use({ storageState: '.auth/standard.json' });

test.describe('OrangeHRM Recruitment Module [@smoke @regression]', () => {
  test('Candidates view renders filter heading, Search, and Add controls @p0 @smoke', async ({ recruitmentPage }) => {
    const data = Wave2DataBuilder.recruitment();
    await test.step('Open Recruitment Candidates list', async () => {
      await recruitmentPage.openCandidates();
    });
    await test.step('Verify Recruitment topbar and Candidates controls', async () => {
      await expect(recruitmentPage.topbar.pageTitleHeading).toContainText(data.topbarTitle);
      await expect(recruitmentPage.filterHeading).toContainText(data.candidatesHeading);
      await expect(recruitmentPage.searchButton).toBeVisible();
      await expect(recruitmentPage.addButton).toBeVisible();
    });
  });

  test('Vacancies view renders Vacancies filter heading and Add control @smoke @regression', async ({
    recruitmentPage,
  }) => {
    const data = Wave2DataBuilder.recruitment();
    await test.step('Open Recruitment Vacancies list', async () => {
      await recruitmentPage.openVacancies();
    });
    await test.step('Verify Vacancies heading and table container', async () => {
      await expect(recruitmentPage.filterHeading).toContainText(data.vacanciesHeading);
      await expect(recruitmentPage.addButton).toBeVisible();
    });
  });

  test('Add Candidate form validates required fields on empty submission @regression', async ({ recruitmentPage }) => {
    const data = Wave2DataBuilder.recruitment();
    await test.step('Open Add Candidate form and submit empty', async () => {
      await recruitmentPage.openAddCandidate();
      await expect(recruitmentPage.mainTitle).toContainText(data.addCandidateHeading);
      await recruitmentPage.saveButton.click();
    });
    await test.step('Verify Required validation messages appear', async () => {
      await expect(recruitmentPage.fieldErrors.first()).toHaveText(data.requiredMessage);
    });
  });

  test('Add Vacancy form validates required fields on empty submission @regression', async ({ recruitmentPage }) => {
    const data = Wave2DataBuilder.recruitment();
    await test.step('Open Add Vacancy form and submit empty', async () => {
      await recruitmentPage.openAddVacancy();
      await expect(recruitmentPage.mainTitle).toContainText(data.addVacancyHeading);
      await recruitmentPage.saveButton.click();
    });
    await test.step('Verify Required validation messages appear', async () => {
      await expect(recruitmentPage.fieldErrors.first()).toHaveText(data.requiredMessage);
    });
  });

  test('Reset action clears Candidates keyword filter @regression', async ({ recruitmentPage }) => {
    const data = Wave2DataBuilder.recruitment();
    await test.step('Enter candidate keyword and reset filters', async () => {
      await recruitmentPage.openCandidates();
      await recruitmentPage.keywordsInput.fill(data.sampleKeyword);
      await recruitmentPage.resetButton.click();
    });
    await test.step('Verify keywords filter input is cleared', async () => {
      await expect(recruitmentPage.keywordsInput).toHaveValue('');
    });
  });

  test('Topbar tabs switch between Candidates and Vacancies views @regression', async ({ recruitmentPage }) => {
    const data = Wave2DataBuilder.recruitment();
    await test.step('Open Vacancies and switch back to Candidates via topbar', async () => {
      await recruitmentPage.openVacancies();
      await recruitmentPage.candidatesTab.click();
    });
    await test.step('Verify Candidates heading is displayed', async () => {
      await expect(recruitmentPage.filterHeading).toContainText(data.candidatesHeading);
    });
  });
});
