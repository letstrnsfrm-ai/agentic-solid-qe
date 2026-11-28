import { test, expect } from '@fixtures/app.fixture';
import { DashboardPage } from '@pages/dashboard.page';
import { RecruitmentPage } from '@pages/recruitment.page';
import { SideNav } from '@components/side-nav.component';
import { CandidateBuilder } from '@data/candidate.builder';

// Page loads through the sandbox egress proxy take ~8-12s each, so the
// multi-navigation tests here exceed Playwright's 30s default test
// timeout under parallel load. 60s keeps the suite green without touching
// any assertion or the shared config.
test.setTimeout(60_000);

test.describe('Recruitment @smoke', () => {
  test('candidates list loads with a record count @p0', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const recruitment = new RecruitmentPage(page);
    await test.step('Open Recruitment from the side navigation', async () => {
      await dashboard.open();
      await nav.goTo('Recruitment');
      await expect(recruitment.heading).toBeVisible();
    });
    await test.step('Candidate list and record count are shown', async () => {
      await expect(recruitment.recordCount).toContainText(/\(\d+\) Records? Found/);
      await expect(recruitment.dataRows.nth(1)).toBeVisible();
    });
  });

  test('search by candidate name narrows the list to that candidate @smoke', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const recruitment = new RecruitmentPage(page);
    let candidateName = '';
    await test.step('Read the first candidate name from the list', async () => {
      await dashboard.open();
      await nav.goTo('Recruitment');
      candidateName = await recruitment.firstCandidateName();
      expect(candidateName.length).toBeGreaterThan(0);
    });
    await test.step('Search by that candidate name', async () => {
      await recruitment.searchByCandidateName(candidateName);
    });
    await test.step('Only the matching candidate is listed', async () => {
      await expect(recruitment.recordCount).toContainText('(1) Record Found');
      const [firstName, lastName] = candidateName.split(/\s+/);
      await expect(recruitment.dataRows.nth(1)).toContainText(firstName);
      await expect(recruitment.dataRows.nth(1)).toContainText(lastName);
    });
  });

  test.skip('filter by Vacancy narrows the list @regression', async () => {
    // NOT AUTOMATED (28 Nov 2026): the Vacancy dropdown on the shared demo
    // offers only "No Records Found", so no vacancy can be selected to
    // filter by — even though the vacancies API lists 2 published vacancies
    // (QA Engineer, Software Developer) at audit time. The UI filter and
    // the API disagree; re-enable once the dropdown offers a vacancy.
  });

  test('filter by Status narrows the list @regression', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const recruitment = new RecruitmentPage(page);
    let beforeCount = 0;
    await test.step('Open Recruitment from the side navigation', async () => {
      await dashboard.open();
      await nav.goTo('Recruitment');
      await expect(recruitment.heading).toBeVisible();
      beforeCount = await recruitment.recordCountValue();
      expect(beforeCount).toBeGreaterThan(0);
    });
    await test.step('Filter by the Shortlisted status', async () => {
      await recruitment.filterByStatus('Shortlisted');
    });
    await test.step('The list narrows to Shortlisted candidates only', async () => {
      await expect(recruitment.recordCount).toContainText(/\(\d+\) Records? Found/);
      const afterCount = await recruitment.recordCountValue();
      expect(afterCount).toBeLessThan(beforeCount);
      expect(await recruitment.firstRowStatus()).toBe('Shortlisted');
    });
  });

  test('filter by Hiring Manager narrows the list @regression', async ({ page }) => {
    // Data-dependent: the shared demo's hiring managers come and go (zero
    // at build time on 28 Nov 2026, one — "A8DCo 010Z" — at audit time).
    // The test reads the live options and skips cleanly when none exist.
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const recruitment = new RecruitmentPage(page);
    let beforeCount = 0;
    let manager = '';
    await test.step('Open Recruitment from the side navigation', async () => {
      await dashboard.open();
      await nav.goTo('Recruitment');
      await expect(recruitment.heading).toBeVisible();
      beforeCount = await recruitment.recordCountValue();
      expect(beforeCount).toBeGreaterThan(0);
    });
    await test.step('Read the available hiring managers', async () => {
      const options = (await recruitment.dropdownOptions('Hiring Manager')).filter(
        (option) => option !== '-- Select --' && option !== 'No Records Found',
      );
      test.skip(options.length === 0, 'No hiring managers on the shared demo right now');
      manager = options[0];
      // Close the dropdown with an outside click: Escape leaves the select
      // in a state where the next click does not reopen it (probed live).
      await page.locator('h6.oxd-text', { hasText: 'Recruitment' }).click({ position: { x: 5, y: 5 } });
    });
    await test.step('Filter by the hiring manager', async () => {
      await recruitment.filterByHiringManager(manager);
    });
    await test.step('The list narrows to that manager only', async () => {
      await expect(recruitment.recordCount).toContainText(/\(\d+\) Records? Found/);
      const afterCount = await recruitment.recordCountValue();
      expect(afterCount).toBeLessThan(beforeCount);
      const [first, last] = manager.split(/\s+/);
      const rowManager = await recruitment.firstRowHiringManager();
      expect(rowManager).toContain(first);
      expect(rowManager).toContain(last);
    });
  });

  test('Add Candidate form opens @smoke', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const recruitment = new RecruitmentPage(page);
    await test.step('Open the Add Candidate form', async () => {
      await dashboard.open();
      await nav.goTo('Recruitment');
      await recruitment.clickAdd();
    });
    await test.step('Form fields and actions are shown', async () => {
      await expect(page).toHaveURL(/recruitment\/addCandidate/);
      await expect(recruitment.addCandidateHeading).toBeVisible();
      for (const label of ['Full Name', 'Vacancy', 'Email', 'Contact Number', 'Keywords']) {
        await expect(recruitment.formLabel(label)).toBeVisible();
      }
      await expect(recruitment.saveButton).toBeVisible();
      await expect(recruitment.cancelButton).toBeVisible();
    });
  });

  test('Add Candidate validation requires first name, last name and email @regression', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const recruitment = new RecruitmentPage(page);
    await test.step('Open the Add Candidate form', async () => {
      await dashboard.open();
      await nav.goTo('Recruitment');
      await recruitment.clickAdd();
      await expect(recruitment.addCandidateHeading).toBeVisible();
    });
    await test.step('Submit the empty form', async () => {
      await recruitment.clickSave();
    });
    await test.step('Required errors are shown and the form stays open', async () => {
      await expect(recruitment.validationMessages).toHaveCount(3);
      await expect(recruitment.validationMessages.first()).toContainText('Required');
      await expect(page).toHaveURL(/recruitment\/addCandidate/);
    });
  });

  test('create candidate with unique data appears in the candidate list @p0', async ({ page }) => {
    const candidate = CandidateBuilder.newCandidate();
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const recruitment = new RecruitmentPage(page);
    await test.step('Open the Add Candidate form', async () => {
      await dashboard.open();
      await nav.goTo('Recruitment');
      await recruitment.clickAdd();
      await expect(recruitment.addCandidateHeading).toBeVisible();
    });
    await test.step('Provide unique candidate details for the new candidate', async () => {
      await recruitment.fillCandidate(candidate);
    });
    await test.step('Save the candidate', async () => {
      await recruitment.clickSave();
      await expect(page).toHaveURL(/recruitment\/addCandidate\/\d+/);
      await expect(recruitment.candidateProfileHeading).toBeVisible();
    });
    await test.step('The new candidate appears in the list', async () => {
      await recruitment.open();
      await recruitment.searchByCandidateName(`${candidate.firstName} ${candidate.lastName}`);
      await expect(recruitment.recordCount).toContainText('(1) Record Found');
      await expect(recruitment.dataRows.nth(1)).toContainText(candidate.firstName);
      await expect(recruitment.dataRows.nth(1)).toContainText(candidate.lastName);
    });
  });

  test('Vacancies page loads @regression', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const recruitment = new RecruitmentPage(page);
    await test.step('Open the Vacancies page', async () => {
      await dashboard.open();
      await nav.goTo('Recruitment');
      await recruitment.openVacancies();
    });
    await test.step('Vacancies filter and table are shown', async () => {
      await expect(page).toHaveURL(/recruitment\/viewJobVacancy/);
      await expect(recruitment.vacanciesFilterTitle).toBeVisible();
      for (const header of ['Vacancy', 'Job Title', 'Hiring Manager', 'Status']) {
        await expect(recruitment.tableHeaders.filter({ hasText: header }).first()).toBeVisible();
      }
      // Zero vacancies on the demo right now: the table shows either the
      // record count or the "No Records Found" empty state.
      await expect(recruitment.recordCount.or(recruitment.noRecordsFound)).toBeVisible();
    });
  });

  test('candidate row View opens the candidate details @regression', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const recruitment = new RecruitmentPage(page);
    await test.step('Open Recruitment from the side navigation', async () => {
      await dashboard.open();
      await nav.goTo('Recruitment');
      await expect(recruitment.heading).toBeVisible();
    });
    await test.step('Open the first candidate from the list', async () => {
      await recruitment.viewFirstCandidate();
    });
    await test.step('Candidate details are shown', async () => {
      await expect(page).toHaveURL(/recruitment\/addCandidate\/\d+/);
      await expect(recruitment.applicationStageHeading).toBeVisible();
      await expect(recruitment.candidateProfileHeading).toBeVisible();
    });
  });
});
