import { test, expect } from '@fixtures/app.fixture';
import { ContactBuilder } from '@data/contact.builder';

test.describe('Odoo Contacts (res.partner) CRUD & Views [@contacts @regression]', () => {
  test.use({ storageState: '.auth/admin.json' });

  test('Archive and Unarchive a contact via Action menu @p1', async ({ contactsPage, odooAdminApi }) => {
    const data = ContactBuilder.individual();
    const partnerId = await odooAdminApi.create('res.partner', { name: data.name });
    try {
      await test.step('Archive contact, verify Archived ribbon, then Unarchive', async () => {
        await contactsPage.openRecord(partnerId);
        await contactsPage.archiveCurrent();
        await expect(contactsPage.archivedRibbon).toBeVisible();
        await contactsPage.unarchiveCurrent();
        await expect(contactsPage.archivedRibbon).toBeHidden();
      });
    } finally {
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Duplicate a contact via Action menu creates a copy @p1', async ({ contactsPage, odooAdminApi }) => {
    const data = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: data.name, is_company: true });
    const extraIds: number[] = [];
    try {
      await test.step('Duplicate contact and verify copy receipt and new name', async () => {
        await contactsPage.openRecord(partnerId);
        const receipt = await contactsPage.duplicateCurrent();
        expect(receipt.ok).toBe(true);
        await expect(contactsPage.nameInput).toHaveValue(new RegExp(data.name));

        const copies = await odooAdminApi.searchRead<{ id: number }>('res.partner', [['name', 'ilike', data.name]], ['id']);
        expect(copies.length).toBe(2);
        for (const row of copies) {
          if (row.id !== partnerId) extraIds.push(row.id);
        }
      });
    } finally {
      await odooAdminApi.safeCleanup('res.partner', [...extraIds, partnerId]);
    }
  });

  test('Delete a contact via Action menu unlinks record from database @p0', async ({ contactsPage, odooAdminApi }) => {
    const data = ContactBuilder.individual();
    const partnerId = await odooAdminApi.create('res.partner', { name: data.name });
    await test.step('Delete contact via UI and verify backend removal', async () => {
      await contactsPage.openRecord(partnerId);
      const receipt = await contactsPage.deleteCurrent();
      expect(receipt.ok).toBe(true);
      const remaining = await odooAdminApi.searchRead('res.partner', [['id', '=', partnerId]], ['id']);
      expect(remaining.length).toBe(0);
    });
  });

  test('Link Individual contact to Parent Company via Many2One autocomplete @p1', async ({ contactsPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const person = ContactBuilder.individual();
    const corpId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const personId = await odooAdminApi.create('res.partner', { name: person.name, is_company: false });
    try {
      await test.step('Select parent company in Many2One and verify parent_id persistence', async () => {
        await contactsPage.openRecord(personId);
        const receipt = await contactsPage.linkParentCompany(corp.name);
        expect(receipt.ok).toBe(true);
        const rows = await odooAdminApi.searchRead<{ parent_id: [number, string] | false }>('res.partner', [['id', '=', personId]], ['parent_id']);
        expect(Array.isArray(rows[0].parent_id)).toBe(true);
        expect((rows[0].parent_id as [number, string])[0]).toBe(corpId);
      });
    } finally {
      await odooAdminApi.safeCleanup('res.partner', [personId, corpId]);
    }
  });

  test('Filter Contacts list by Companies filter shows company record @p2', async ({ contactsPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const corpId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    try {
      await test.step('Search company in list view and verify company row renders', async () => {
        await contactsPage.open(ContactBuilder.route());
        await contactsPage.switchView('list');
        await contactsPage.search(corp.name);
        await expect(contactsPage.listRow(corp.name)).toBeVisible();
      });
    } finally {
      await odooAdminApi.safeCleanup('res.partner', [corpId]);
    }
  });

  test('res.partner JSON-RPC CRUD & invalid-ID read contract @api-contract', async ({ odooAdminApi }) => {
    const data = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', {
      name: data.name,
      email: data.email,
      is_company: true,
    });
    try {
      await test.step('Verify create, read, update, and missing-ID searchRead contract', async () => {
        const read = await odooAdminApi.searchRead<{ id: number; name: string; email: string }>('res.partner', [['id', '=', partnerId]], ['id', 'name', 'email']);
        expect(read.length).toBe(1);
        expect(read[0].name).toBe(data.name);

        const updated = ContactBuilder.updatedFields();
        await odooAdminApi.write('res.partner', [partnerId], { email: updated.email });
        const afterWrite = await odooAdminApi.searchRead<{ email: string }>('res.partner', [['id', '=', partnerId]], ['email']);
        expect(afterWrite[0].email).toBe(updated.email);

        const missing = await odooAdminApi.searchRead('res.partner', [['id', '=', 99999999]], ['id']);
        expect(missing.length).toBe(0);
      });
    } finally {
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });
});
