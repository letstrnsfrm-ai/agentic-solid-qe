import { test as base, expect } from '@playwright/test';
import { OdooRpcClient } from '@shared/api/odoo-rpc.client';
import { OdooAuthBuilder } from '@data/odoo-auth.builder';
import { OdooLoginPage } from '@pages/odoo-login.page';
import { ContactsPage } from '@pages/contacts.page';
import { CrmPipelinePage } from '@pages/crm-pipeline.page';
import { ProductsPage } from '@pages/products.page';
import { SalesOrdersPage } from '@pages/sales-orders.page';
import { InvoicesPage } from '@pages/invoices.page';
import {
  AccessibilityCollector,
  PerformanceCollector,
  SecurityHygieneCollector,
  LayoutCollector,
} from '@shared/nfr/index';

export interface OdooFixtures {
  odooLoginPage: OdooLoginPage;
  contactsPage: ContactsPage;
  crmPipelinePage: CrmPipelinePage;
  productsPage: ProductsPage;
  salesOrdersPage: SalesOrdersPage;
  invoicesPage: InvoicesPage;
  odooAdminApi: OdooRpcClient;
  odooSalesApi: OdooRpcClient;
  a11yCollector: AccessibilityCollector;
  perfCollector: PerformanceCollector;
  securityCollector: SecurityHygieneCollector;
  layoutCollector: LayoutCollector;
}

export const test = base.extend<OdooFixtures>({
  odooLoginPage: async ({ page }, use) => {
    await use(new OdooLoginPage(page));
  },
  contactsPage: async ({ page }, use) => {
    await use(new ContactsPage(page));
  },
  crmPipelinePage: async ({ page }, use) => {
    await use(new CrmPipelinePage(page));
  },
  productsPage: async ({ page }, use) => {
    await use(new ProductsPage(page));
  },
  salesOrdersPage: async ({ page }, use) => {
    await use(new SalesOrdersPage(page));
  },
  invoicesPage: async ({ page }, use) => {
    await use(new InvoicesPage(page));
  },
  odooAdminApi: async ({}, use) => {
    const client = new OdooRpcClient();
    const creds = OdooAuthBuilder.admin();
    await client.authenticate(creds.login, creds.password);
    await use(client);
  },
  odooSalesApi: async ({}, use) => {
    const client = new OdooRpcClient();
    const creds = OdooAuthBuilder.salesperson();
    await client.authenticate(creds.login, creds.password);
    await use(client);
  },
  a11yCollector: async ({}, use) => {
    await use(new AccessibilityCollector());
  },
  perfCollector: async ({}, use) => {
    await use(new PerformanceCollector());
  },
  securityCollector: async ({}, use) => {
    await use(new SecurityHygieneCollector());
  },
  layoutCollector: async ({}, use) => {
    await use(new LayoutCollector());
  },
});

export { expect };
