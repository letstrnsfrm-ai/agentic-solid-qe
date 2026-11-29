import { test, expect } from '@fixtures/app.fixture';
import { Wave5DataBuilder } from '@data/wave5.builder';

test.use({ storageState: '.auth/standard.json' });

test.describe('OrangeHRM Admin Organization & Qualifications [@regression]', () => {
  test('Organization General Information view renders form heading @regression', async ({ adminOrgPage }) => {
    const data = Wave5DataBuilder.adminOrg();
    await test.step('Open Organization General Information', async () => {
      await adminOrgPage.openGeneralInfo();
    });
    await test.step('Verify General Information heading is visible', async () => {
      await expect(adminOrgPage.mainHeading).toContainText(data.generalInfoHeading);
    });
  });

  test('Organization Locations view renders filter heading and Search control @regression', async ({ adminOrgPage }) => {
    const data = Wave5DataBuilder.adminOrg();
    await test.step('Open Organization Locations', async () => {
      await adminOrgPage.openLocations();
    });
    await test.step('Verify Locations heading and Search action', async () => {
      await expect(adminOrgPage.mainHeading).toContainText(data.locationsHeading);
      await expect(adminOrgPage.searchButton).toBeVisible();
    });
  });

  test('Organization Structure view renders Organization Structure heading @regression', async ({ adminOrgPage }) => {
    const data = Wave5DataBuilder.adminOrg();
    await test.step('Open Organization Structure', async () => {
      await adminOrgPage.openStructure();
    });
    await test.step('Verify Organization Structure heading is visible', async () => {
      await expect(adminOrgPage.mainHeading).toContainText(data.structureHeading);
    });
  });

  test('Qualifications Skills view renders Skills heading and Add action @regression', async ({ adminOrgPage }) => {
    const data = Wave5DataBuilder.adminOrg();
    await test.step('Open Qualifications Skills list', async () => {
      await adminOrgPage.openSkills();
    });
    await test.step('Verify Skills heading and Add action', async () => {
      await expect(adminOrgPage.mainHeading).toContainText(data.skillsHeading);
      await expect(adminOrgPage.addButton).toBeVisible();
    });
  });

  test('Qualifications Education view renders Education heading and Add action @regression', async ({
    adminOrgPage,
  }) => {
    const data = Wave5DataBuilder.adminOrg();
    await test.step('Open Qualifications Education list', async () => {
      await adminOrgPage.openEducation();
    });
    await test.step('Verify Education heading and Add action', async () => {
      await expect(adminOrgPage.mainHeading).toContainText(data.educationHeading);
      await expect(adminOrgPage.addButton).toBeVisible();
    });
  });
});
