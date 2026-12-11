import { Locator, Page } from '@playwright/test';

/**
 * Stateless Odoo 18 OWL Widget Helpers (`src/shared/ui/odoo-widgets.ts`).
 * Zero `expect()` calls — encapsulates Odoo OWL hydration, Many2One autocomplete,
 * One2Many inline lines, view switchers, and searchbox filtering.
 */
export async function waitOdooActionReady(page: Page): Promise<void> {
  await page.locator('.o_action_manager .o_view_controller').first().waitFor({ state: 'visible', timeout: 15_000 });
  await page.locator('.o_loading_indicator').waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => undefined);
}

export async function fillMany2One(page: Page, input: Locator, value: string): Promise<void> {
  await input.click();
  await input.fill(value);
  // Wait for Odoo OWL autocomplete dropdown menu and select matching item
  const menu = page.locator('ul.o-autocomplete--dropdown-menu, ul.ui-autocomplete').first();
  await menu.waitFor({ state: 'visible', timeout: 8_000 });
  const item = menu
    .locator('li.o-autocomplete--dropdown-item a, li.ui-menu-item a')
    .filter({ hasText: value })
    .first();
  await item.waitFor({ state: 'visible', timeout: 8_000 });
  await item.click();
}

export async function searchOdoo(page: Page, query: string): Promise<void> {
  const searchInput = page.getByRole('searchbox', { name: /Search/i }).first();
  await searchInput.waitFor({ state: 'visible', timeout: 10_000 });
  await searchInput.click();
  await searchInput.fill(query);
  await searchInput.press('Enter');
  await page.locator('.o_loading_indicator').waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => undefined);
}

export async function switchOdooView(page: Page, view: 'list' | 'kanban' | 'pivot' | 'graph' | 'calendar'): Promise<void> {
  const btn = page.locator(`button.o_switch_view.o_${view}`).first();
  await btn.waitFor({ state: 'visible', timeout: 10_000 });
  await btn.click();
  await waitOdooActionReady(page);
}

export async function openOdooActionMenu(page: Page, itemName: string | RegExp): Promise<void> {
  const gearBtn = page.locator('.o_cp_action_menus button.dropdown-toggle').first();
  await gearBtn.waitFor({ state: 'visible', timeout: 10_000 });
  await gearBtn.click();
  const menuItem = page.locator('.o-dropdown--menu .dropdown-item').filter({ hasText: itemName }).first();
  await menuItem.waitFor({ state: 'visible', timeout: 8_000 });
  await menuItem.click();
}

export async function saveOdooForm(page: Page): Promise<void> {
  await page.keyboard.press('Tab').catch(() => undefined);
  const saveBtn = page.locator('button.o_form_button_save').first();
  await saveBtn.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => undefined);
  if (await saveBtn.isVisible().catch(() => false)) {
    await saveBtn.click();
    await saveBtn.waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => undefined);
  }
}

export async function confirmOdooDialog(page: Page, buttonText: string | RegExp = /^(Ok|Delete|Confirm|Archive)$/i): Promise<void> {
  const modal = page.getByRole('dialog').last();
  await modal.waitFor({ state: 'visible', timeout: 10_000 });
  await modal.getByRole('button', { name: buttonText }).first().click();
  await modal.waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => undefined);
}

export async function addOne2ManyProductLine(
  page: Page,
  sectionSelector: string,
  productName: string,
  quantity?: number,
  unitPrice?: number
): Promise<void> {
  const container = page.locator(sectionSelector).first();
  await container.getByRole('button', { name: /Add a product|Add a line/i }).first().click();
  const activeRow = container.locator('tr.o_data_row.o_selected_row').last();
  await activeRow.waitFor({ state: 'visible', timeout: 8_000 });

  const productInput = activeRow.locator('td[name="product_template_id"] input, td[name="product_id"] input').first();
  await fillMany2One(page, productInput, productName);

  if (quantity !== undefined) {
    const qtyInput = activeRow.locator('td[name="product_uom_qty"] input, td[name="quantity"] input').first();
    await qtyInput.click();
    await qtyInput.fill(String(quantity));
    await qtyInput.press('Tab');
  }
  if (unitPrice !== undefined) {
    const priceInput = activeRow.locator('td[name="price_unit"] input').first();
    await priceInput.click();
    await priceInput.fill(String(unitPrice));
    await priceInput.press('Tab');
  }
}

export async function postChatterLogNote(page: Page, noteText: string): Promise<void> {
  const logBtn = page.getByRole('button', { name: /Log note/i }).first();
  await logBtn.waitFor({ state: 'visible', timeout: 10_000 });
  await logBtn.click();
  const composer = page.locator('.o-mail-Composer-input').first();
  await composer.waitFor({ state: 'visible', timeout: 8_000 });
  await composer.fill(noteText);
  await page.locator('.o-mail-Composer-send').first().click();
}
