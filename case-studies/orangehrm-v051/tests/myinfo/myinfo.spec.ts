import { test, expect } from '@fixtures/app.fixture';
import { Wave2DataBuilder } from '@data/wave2.builder';

test.use({ storageState: '.auth/standard.json' });

test.describe('OrangeHRM My Info Profile Tabs [@smoke @regression]', () => {
  test('Personal Details loads with populated First Name and Last Name @p0 @smoke', async ({ myInfoPage }) => {
    const data = Wave2DataBuilder.myInfo();
    await test.step('Open My Info Personal Details view', async () => {
      await myInfoPage.openPersonalDetails();
    });
    await test.step('Verify Personal Details heading and populated name fields', async () => {
      await expect(myInfoPage.sectionHeading).toContainText(data.personalDetailsHeading);
      await expect(myInfoPage.firstNameInput).not.toHaveValue('');
      await expect(myInfoPage.lastNameInput).not.toHaveValue('');
    });
  });

  test('Contact Details tab displays Contact Details section @regression', async ({ myInfoPage }) => {
    const data = Wave2DataBuilder.myInfo();
    await test.step('Navigate from Personal Details to Contact Details tab', async () => {
      await myInfoPage.openPersonalDetails();
      await myInfoPage.openTab(data.contactDetailsTab);
    });
    await test.step('Verify Contact Details heading is visible', async () => {
      await expect(myInfoPage.sectionHeading).toContainText(data.contactDetailsHeading);
    });
  });

  test('Emergency Contacts tab displays Assigned Emergency Contacts section @regression', async ({ myInfoPage }) => {
    const data = Wave2DataBuilder.myInfo();
    await test.step('Navigate to Emergency Contacts tab', async () => {
      await myInfoPage.openPersonalDetails();
      await myInfoPage.openTab(data.emergencyContactsTab);
    });
    await test.step('Verify Assigned Emergency Contacts heading is visible', async () => {
      await expect(myInfoPage.sectionHeading).toContainText(data.emergencyHeading);
    });
  });

  test('Dependents tab displays Assigned Dependents section @regression', async ({ myInfoPage }) => {
    const data = Wave2DataBuilder.myInfo();
    await test.step('Navigate to Dependents tab', async () => {
      await myInfoPage.openPersonalDetails();
      await myInfoPage.openTab(data.dependentsTab);
    });
    await test.step('Verify Assigned Dependents heading is visible', async () => {
      await expect(myInfoPage.sectionHeading).toContainText(data.dependentsHeading);
    });
  });

  test('Job tab displays Job Details section @regression', async ({ myInfoPage }) => {
    const data = Wave2DataBuilder.myInfo();
    await test.step('Navigate to Job tab', async () => {
      await myInfoPage.openPersonalDetails();
      await myInfoPage.openTab(data.jobTab);
    });
    await test.step('Verify Job Details heading is visible', async () => {
      await expect(myInfoPage.sectionHeading).toContainText(data.jobHeading);
    });
  });

  test('Qualifications tab displays Qualifications section @regression', async ({ myInfoPage }) => {
    const data = Wave2DataBuilder.myInfo();
    await test.step('Navigate to Qualifications tab', async () => {
      await myInfoPage.openPersonalDetails();
      await myInfoPage.openTab(data.qualificationsTab);
    });
    await test.step('Verify Qualifications heading is visible', async () => {
      await expect(myInfoPage.sectionHeading).toContainText(data.qualificationsHeading);
    });
  });
});
