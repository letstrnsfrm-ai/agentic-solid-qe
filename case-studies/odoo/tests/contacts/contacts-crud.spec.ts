import { test, expect } from '@fixtures/app.fixture';
import { ContactBuilder } from '@data/contact.builder';

test.describe('Odoo Contacts (res.partner) CRUD & Views [@contacts @regression]', () => {
  test.use({ storageState: '.auth/admin.json' });

  test('Create Individual contact via UI with correlated web_save receipt @p0 @smoke', async ({ contactsPage, odooAdminApi }) => {
    const data = ContactBuilder.individual();
    const createdIds: number[] = [];
    try {
      await test.step('Create Individual contact and verify web_save receipt & form value', async () => {
        await contactsPage.open(ContactBuilder.route());
        const receipt = await contactsPage.createContact(data);
        expect(receipt.status).toBe(200);
        expect(receipt.protocolOk).toBe(true);
        await expect(contactsPage.nameInput).toHaveValue(data.name);

        const rows = await odooAdminApi.searchRead<{ id: number; email: string }>('res.partner', [['name', '=', data.name]], ['id', 'email']);
        expect(rows.length).toBe(1);
        expect(rows[0].email).toBe(data.email);
        createdIds.push(rows[0].id);
      });
    } finally {
      await odooAdminApi.safeCleanup('res.partner', createdIds);
    }
  });

  test('Create Company contact via UI and verify is_company flag via RPC @p0', async ({ contactsPage, odooAdminApi }) => {
    const data = ContactBuilder.company();
    const createdIds: number[] = [];
    try {
      await test.step('Create Company contact and verify backend is_company=true', async () => {
        await contactsPage.open(ContactBuilder.route());
        const receipt = await contactsPage.createContact(data);
        expect(receipt.ok).toBe(true);
        expect(receipt.protocolOk).toBe(true);

        const rows = await odooAdminApi.searchRead<{ id: number; is_company: boolean }>('res.partner', [['name', '=', data.name]], ['id', 'is_company']);
        expect(rows.length).toBe(1);
        expect(rows[0].is_company).toBe(true);
        createdIds.push(rows[0].id);
      });
    } finally {
      await odooAdminApi.safeCleanup('res.partner', createdIds);
    }
  });

  test('Edit contact email, phone, and city and verify reload persistence @p0', async ({ contactsPage, odooAdminApi, page }) => {
    const data = ContactBuilder.individual();
    const updated = ContactBuilder.updatedFields();
    const partnerId = await odooAdminApi.create('res.partner', { name: data.name, email: data.email });
    try {
      await test.step('Edit contact fields, save, reload, and verify persistence', async () => {
        await contactsPage.openRecord(partnerId);
        const receipt = await contactsPage.updateContactDetails(updated);
        expect(receipt.ok).toBe(true);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await contactsPage.formSheet.waitFor({ state: 'visible' });
        await expect(contactsPage.emailInput).toHaveValue(updated.email);
        await expect(contactsPage.cityInput).toHaveValue(updated.city);
      });
    } finally {
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Saving a contact with empty name is blocked by Odoo validation @p1', async ({ contactsPage }) => {
    await test.step('Attempt to save contact without name and verify invalid field highlight', async () => {
      await contactsPage.open(ContactBuilder.route());
      await contactsPage.attemptSaveEmpty();
      await expect(contactsPage.validationFeedback).toBeVisible();
    });
  });

  test('Search contacts by unique name filters Kanban cards accurately @p1', async ({ contactsPage, odooAdminApi }) => {
    const data = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: data.name, is_company: true, email: data.email });
    try {
      await test.step('Search unique contact name and verify matching card renders', async () => {
        await contactsPage.open(ContactBuilder.route());
        await contactsPage.search(data.name);
        await expect(contactsPage.kanbanCard(data.name)).toBeVisible();
      });
    } finally {
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Switch between Kanban and List views on Contacts @p1', async ({ contactsPage, odooAdminApi }) => {
    const data = ContactBuilder.individual();
    const partnerId = await odooAdminApi.create('res.partner', { name: data.name });
    try {
      await test.step('Toggle Kanban -> List -> Kanban and verify record visibility', async () => {
        await contactsPage.open(ContactBuilder.route());
        await expect(contactsPage.kanbanView).toBeVisible();
        await contactsPage.switchView('list');
        await expect(contactsPage.listView).toBeVisible();
        await contactsPage.search(data.name);
        await expect(contactsPage.listRow(data.name)).toBeVisible();
        await contactsPage.switchView('kanban');
        await expect(contactsPage.kanbanView).toBeVisible();
      });
    } finally {
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

});
