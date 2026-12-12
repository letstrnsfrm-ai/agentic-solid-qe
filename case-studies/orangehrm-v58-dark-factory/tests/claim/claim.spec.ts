import { test, expect } from '@fixtures/pages.fixture';

test.describe('Claim', () => {
  test('claim landing lists records @p0 @oracle:claim-landing-records', async ({ claimPage }) => {
    await test.step('open the claim landing', async () => {
      await claimPage.gotoLanding();
    });
    await test.step('claims are listed and claim sections are offered', async () => {
      expect(await claimPage.table.recordTotal()).toBeGreaterThan(0);
      const tabs = await claimPage.topMenuTabs();
      expect(tabs).toEqual(expect.arrayContaining(['My Claims', 'Employee Claims', 'Assign Claim']));
    });
  });

  test('search by reference id returns the matching claim @smoke', async ({ claimPage }) => {
    let referenceId = '';
    await test.step('search for the first listed claim by reference', async () => {
      await claimPage.gotoLanding();
      referenceId = await claimPage.firstReferenceId();
      test.skip(!referenceId, '@guard-reason: no claim reference to sample on the live demo');
      await claimPage.searchByReferenceId(referenceId);
    });
    await test.step('the matching claim is listed', async () => {
      const rows = await claimPage.table.rowTexts();
      expect(rows.some((r) => r.includes(referenceId))).toBe(true);
    });
  });

  test('assign claim form opens from the claim menu @smoke', async ({ claimPage }) => {
    let labels: string[] = [];
    await test.step('open assign claim', async () => {
      await claimPage.gotoLanding();
      labels = await claimPage.openAssignClaim();
    });
    await test.step('assignment fields are offered', async () => {
      expect(labels).toEqual(expect.arrayContaining(['Employee Name', 'Event', 'Currency']));
    });
  });

  test('submit claim form opens from the claim menu @regression', async ({ claimPage }) => {
    let labels: string[] = [];
    await test.step('open submit claim', async () => {
      await claimPage.gotoLanding();
      labels = await claimPage.openSubmitClaim();
    });
    await test.step('submission fields are offered', async () => {
      expect(labels).toEqual(expect.arrayContaining(['Event', 'Currency']));
    });
  });
});
