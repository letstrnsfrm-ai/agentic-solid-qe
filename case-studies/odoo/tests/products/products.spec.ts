import { test, expect } from '@fixtures/app.fixture';
import { ProductBuilder } from '@data/product.builder';

test.describe('Odoo Product Catalog (product.template) CRUD & Views [@products @regression]', () => {
  test.use({ storageState: '.auth/admin.json' });

  test('Create Service product via UI with correlated web_save receipt @p0 @smoke', async ({ productsPage, odooAdminApi }) => {
    const prod = ProductBuilder.service();
    const createdIds: number[] = [];
    try {
      await test.step('Create Service product and verify DB parity', async () => {
        await productsPage.open(ProductBuilder.route());
        const receipt = await productsPage.createProduct(prod);
        expect(receipt.ok).toBe(true);
        expect(receipt.protocolOk).toBe(true);
        await expect(productsPage.nameInput).toHaveValue(prod.name);

        const rows = await odooAdminApi.searchRead<{ id: number; list_price: number; type: string }>(
          'product.template',
          [['name', '=', prod.name]],
          ['id', 'list_price', 'type']
        );
        expect(rows.length).toBe(1);
        expect(rows[0].list_price).toBe(prod.listPrice);
        expect(rows[0].type).toBe(ProductBuilder.types().service);
        createdIds.push(rows[0].id);
      });
    } finally {
      await odooAdminApi.safeCleanup('product.template', createdIds);
    }
  });

  test('Create Consumable product via UI and verify type=consu @p0', async ({ productsPage, odooAdminApi }) => {
    const prod = ProductBuilder.consumable();
    const createdIds: number[] = [];
    try {
      await test.step('Create Consumable product and assert backend type', async () => {
        await productsPage.open(ProductBuilder.route());
        const receipt = await productsPage.createProduct(prod);
        expect(receipt.ok).toBe(true);
        const rows = await odooAdminApi.searchRead<{ id: number; type: string }>(
          'product.template',
          [['name', '=', prod.name]],
          ['id', 'type']
        );
        expect(rows.length).toBe(1);
        expect(rows[0].type).toBe(ProductBuilder.types().consumable);
        createdIds.push(rows[0].id);
      });
    } finally {
      await odooAdminApi.safeCleanup('product.template', createdIds);
    }
  });

  test('Edit product sales price and verify reload persistence @p0', async ({ productsPage, odooAdminApi, page }) => {
    const prod = ProductBuilder.service();
    const prodId = await odooAdminApi.create('product.template', {
      name: prod.name,
      list_price: prod.listPrice,
      type: ProductBuilder.types().service,
    });
    try {
      await test.step('Update list_price to 1495, reload, and verify persistence', async () => {
        await productsPage.openRecord(prodId);
        const receipt = await productsPage.updatePrice(1495);
        expect(receipt.ok).toBe(true);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await productsPage.formSheet.waitFor({ state: 'visible' });
        await expect(productsPage.listPriceInput).toHaveValue(/1,?495/);
      });
    } finally {
      await odooAdminApi.safeCleanup('product.template', [prodId]);
    }
  });

  test('Empty product name is rejected on save @p1', async ({ productsPage }) => {
    await test.step('Attempt to save product with blank name and verify alert/invalid highlight', async () => {
      await productsPage.open(ProductBuilder.route());
      await productsPage.attemptSaveEmpty();
      await expect(productsPage.validationFeedback).toBeVisible();
    });
  });

  test('Search products by unique name isolates matching Kanban card @p1', async ({ productsPage, odooAdminApi }) => {
    const prod = ProductBuilder.service();
    const prodId = await odooAdminApi.create('product.template', {
      name: prod.name,
      default_code: prod.defaultCode,
      list_price: prod.listPrice,
      type: ProductBuilder.types().service,
    });
    try {
      await test.step('Search unique product name and verify card visibility', async () => {
        await productsPage.open(ProductBuilder.route());
        await productsPage.search(prod.name);
        await expect(productsPage.kanbanCard(prod.name)).toBeVisible();
      });
    } finally {
      await odooAdminApi.safeCleanup('product.template', [prodId]);
    }
  });

  test('Switch Products between Kanban and List views @p1', async ({ productsPage, odooAdminApi }) => {
    const prod = ProductBuilder.service();
    const prodId = await odooAdminApi.create('product.template', { name: prod.name, list_price: 500, type: ProductBuilder.types().service });
    try {
      await test.step('Toggle Kanban -> List -> Kanban and verify row', async () => {
        await productsPage.open(ProductBuilder.route());
        await expect(productsPage.kanbanView).toBeVisible();
        await productsPage.switchView('list');
        await expect(productsPage.listView).toBeVisible();
        await productsPage.search(prod.name);
        await expect(productsPage.listRow(prod.name)).toBeVisible();
        await productsPage.switchView('kanban');
        await expect(productsPage.kanbanView).toBeVisible();
      });
    } finally {
      await odooAdminApi.safeCleanup('product.template', [prodId]);
    }
  });

  test('Duplicate a product via Action menu creates a persisted copy @p1', async ({ productsPage, odooAdminApi }) => {
    const prod = ProductBuilder.service();
    const prodId = await odooAdminApi.create('product.template', { name: prod.name, list_price: prod.listPrice, type: ProductBuilder.types().service });
    const extraIds: number[] = [];
    try {
      await test.step('Duplicate product and confirm 2 matching records exist', async () => {
        await productsPage.openRecord(prodId);
        const receipt = await productsPage.duplicateCurrent();
        expect(receipt.ok).toBe(true);
        const copies = await odooAdminApi.searchRead<{ id: number }>('product.template', [['name', 'ilike', prod.name]], ['id']);
        expect(copies.length).toBe(2);
        for (const r of copies) {
          if (r.id !== prodId) extraIds.push(r.id);
        }
      });
    } finally {
      await odooAdminApi.safeCleanup('product.template', [...extraIds, prodId]);
    }
  });

  test('Archive a product via Action menu shows Archived ribbon @p1', async ({ productsPage, odooAdminApi }) => {
    const prod = ProductBuilder.service();
    const prodId = await odooAdminApi.create('product.template', { name: prod.name, list_price: prod.listPrice, type: ProductBuilder.types().service });
    try {
      await test.step('Archive product and verify active=false + Archived ribbon', async () => {
        await productsPage.openRecord(prodId);
        await productsPage.archiveCurrent();
        await expect(productsPage.archivedRibbon).toBeVisible();
        const rows = await odooAdminApi.searchRead<{ active: boolean }>('product.template', [['id', '=', prodId], ['active', '=', false]], ['active']);
        expect(rows.length).toBe(1);
      });
    } finally {
      await odooAdminApi.safeCleanup('product.template', [prodId]);
    }
  });

  test('Delete a product via Action menu removes record from DB @p0', async ({ productsPage, odooAdminApi }) => {
    const prod = ProductBuilder.service();
    const prodId = await odooAdminApi.create('product.template', { name: prod.name, list_price: prod.listPrice, type: ProductBuilder.types().service });
    await test.step('Delete product via Action menu and verify unlink', async () => {
      await productsPage.openRecord(prodId);
      const receipt = await productsPage.deleteCurrent();
      expect(receipt.ok).toBe(true);
      const rows = await odooAdminApi.searchRead('product.template', [['id', '=', prodId]], ['id']);
      expect(rows.length).toBe(0);
    });
  });

  test('product.template JSON-RPC CRUD & missing-name error contract @api-contract', async ({ odooAdminApi }) => {
    const prod = ProductBuilder.consumable();
    const prodId = await odooAdminApi.create('product.template', {
      name: prod.name,
      default_code: prod.defaultCode,
      list_price: prod.listPrice,
      type: ProductBuilder.types().consumable,
    });
    try {
      await test.step('Verify CRUD parity and JSON-RPC error when creating product without name', async () => {
        await odooAdminApi.write('product.template', [prodId], { list_price: 777 });
        const rows = await odooAdminApi.searchRead<{ list_price: number }>('product.template', [['id', '=', prodId]], ['list_price']);
        expect(rows[0].list_price).toBe(777);

        const badRes = await odooAdminApi.safeCallKw('product.template', 'create', [{ list_price: 10 }]);
        expect(badRes.status).toBe(200);
        expect(badRes.protocolOk).toBe(false);
        expect(badRes.rpcError).toBeTruthy();
      });
    } finally {
      await odooAdminApi.safeCleanup('product.template', [prodId]);
    }
  });
});
