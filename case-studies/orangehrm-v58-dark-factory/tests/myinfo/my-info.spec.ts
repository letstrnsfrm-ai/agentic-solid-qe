import { test, expect } from '@fixtures/pages.fixture';
import { SearchBuilder } from '@data/search.builder';

test.describe('My Info', () => {
  test('personal details load for the admin persona @p0 @oracle:myinfo-personal-details', async ({ myInfoPage }) => {
    await test.step('open my info', async () => {
      await myInfoPage.goto();
    });
    await test.step('the persona name is shown (read live, never assumed)', async () => {
      expect((await myInfoPage.firstNameValue()).length).toBeGreaterThan(0);
      expect((await myInfoPage.lastNameValue()).length).toBeGreaterThan(0);
      const tabs = await myInfoPage.tabNames();
      expect(tabs).toContain('Personal Details');
    });
  });

  test('contact details section loads @smoke', async ({ myInfoPage }) => {
    let heading = '';
    await test.step('open contact details', async () => {
      await myInfoPage.goto();
      heading = await myInfoPage.openTab('Contact Details');
    });
    await test.step('the contact section is shown', async () => {
      expect(heading).toContain('Contact Details');
    });
  });

  test('emergency contacts section loads @smoke', async ({ myInfoPage }) => {
    let heading = '';
    await test.step('open emergency contacts', async () => {
      await myInfoPage.goto();
      heading = await myInfoPage.openTab('Emergency Contacts');
    });
    await test.step('the emergency contacts section is shown', async () => {
      expect(heading).toContain('Emergency Contacts');
    });
  });

  test('dependents section loads @smoke', async ({ myInfoPage }) => {
    let heading = '';
    await test.step('open dependents', async () => {
      await myInfoPage.goto();
      heading = await myInfoPage.openTab('Dependents');
    });
    await test.step('the dependents section is shown', async () => {
      expect(heading).toContain('Dependents');
    });
  });

  test('job section loads @smoke', async ({ myInfoPage }) => {
    let heading = '';
    await test.step('open the job section', async () => {
      await myInfoPage.goto();
      heading = await myInfoPage.openTab('Job');
    });
    await test.step('the job section is shown', async () => {
      expect(heading).toContain('Job');
    });
  });

  test('qualifications section loads @regression', async ({ myInfoPage }) => {
    let heading = '';
    await test.step('open qualifications', async () => {
      await myInfoPage.goto();
      heading = await myInfoPage.openTab('Qualifications');
    });
    await test.step('the qualifications section is shown', async () => {
      expect(heading).toContain('Qualifications');
    });
  });

  // @safety-exception: middle-name edit on the shared persona, original restored in finally
  test('middle name edit saves and is reverted @regression', async ({ myInfoPage }) => {
    let original = '';
    const temporary = SearchBuilder.noMatchTerm().slice(0, 20);
    try {
      await test.step('change the middle name and save', async () => {
        await myInfoPage.goto();
        original = await myInfoPage.middleNameValue();
        await myInfoPage.saveMiddleName(temporary);
      });
      await test.step('the change is stored', async () => {
        await myInfoPage.goto();
        expect(await myInfoPage.middleNameValue()).toBe(temporary);
      });
    } finally {
      await myInfoPage.goto().catch(() => undefined);
      await myInfoPage.saveMiddleName(original).catch(() => undefined);
    }
  });

  test('attachments section is visible on personal details @regression', async ({ myInfoPage }) => {
    await test.step('open my info', async () => {
      await myInfoPage.goto();
    });
    await test.step('attachments are offered', async () => {
      expect(await myInfoPage.attachmentsVisible()).toBe(true);
    });
  });
});
