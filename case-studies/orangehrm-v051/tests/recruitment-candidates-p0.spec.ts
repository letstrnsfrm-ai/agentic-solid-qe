import { restoreCheckpoint } from '@shared/ui/explore-handshake';
import { test, expect } from '@fixtures/app.fixture';
import { RecruitmentCandidatesP0DataBuilder } from '@data/recruitment-candidates-p0-data.builder';

test.describe("Admin opens Recruitment Candidates and navigates to Vacancies [@p0 @smoke] (Compiled from Session Tape: recruitment-candidates-p0)", () => {
  test("Admin opens Recruitment Candidates and navigates to Vacancies @p0 @smoke", async ({ recruitmentCandidatesP0Page, context, page }) => {
    const persona = RecruitmentCandidatesP0DataBuilder.standard();
    void persona;
    test.info().annotations.push({ type: 'resumesFrom', description: "admin-dashboard (checkpoint-state)" });
    await test.step("Restore Point-A checkpoint state (admin-dashboard)", async () => {
      const checkpointVars = await restoreCheckpoint(context, page, ".exploratory/checkpoints/admin-dashboard.json");
      void checkpointVars;
    });

    await test.step("Verify Candidates list and open Vacancies", async () => {
      await recruitmentCandidatesP0Page.open("/web/index.php/recruitment/viewRecruitmentModule");
      await expect(recruitmentCandidatesP0Page.viewCandidatesSection.candidatesHeading).toBeVisible();
      await recruitmentCandidatesP0Page.viewCandidatesSection.vacanciesLink.click();
      await expect(recruitmentCandidatesP0Page.viewCandidatesSection.root.page()).toHaveURL(new RegExp("/web/index\\.php/recruitment/viewJobVacancy"));
      await expect(recruitmentCandidatesP0Page.viewCandidatesSection.root).toContainText(String(RecruitmentCandidatesP0DataBuilder.standard().expectedMessage));
    });
  });
});
