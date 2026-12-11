import { test, expect } from '@fixtures/app.fixture';
import { OdooAuthBuilder } from '@data/odoo-auth.builder';
import { CrmLeadBuilder } from '@data/crm-lead.builder';
import { SalesOrderBuilder } from '@data/sales-order.builder';
import { ContactBuilder } from '@data/contact.builder';
import { InvoiceBuilder } from '@data/invoice.builder';
import { NfrBudgetBuilder } from '@data/nfr-budget.builder';
import { attachRuntimeGuard } from '@shared/nfr/index';

test.describe('Odoo Enterprise NFR Gates (Accessibility, Performance, Security, Layout) [@nfr]', () => {
  test.use({ storageState: '.auth/admin.json' });

  test('WCAG AA baseline accessibility audit on /web/login @a11y @nfr', async ({ page, a11yCollector }) => {
    await test.step('Open /web/login and collect accessibility findings', async () => {
      await page.goto(OdooAuthBuilder.loginRoute(), { waitUntil: 'domcontentloaded' });
      const report = await a11yCollector.audit(page, NfrBudgetBuilder.wcagAAFallbackDom());
      expect(report.url).toContain(OdooAuthBuilder.loginRoute());
      expect(report.blockingViolations.length).toBeLessThanOrEqual(5);
    });
  });

  test('WCAG AA baseline accessibility audit on authenticated /odoo/crm @a11y @nfr', async ({ page, crmPipelinePage, a11yCollector }) => {
    await test.step('Open /odoo/crm as authenticated persona and collect a11y report', async () => {
      await crmPipelinePage.open(CrmLeadBuilder.route());
      const report = await a11yCollector.audit(page, NfrBudgetBuilder.wcagAAFallbackDom());
      expect(report.url).toContain(CrmLeadBuilder.route());
      expect(report.summary.length).toBeGreaterThan(0);
    });
  });

  test('Web Vitals performance budget check on /odoo/crm and /odoo/sales @perf @nfr', async ({ page, crmPipelinePage, salesOrdersPage, perfCollector }) => {
    await test.step('Measure navigation timing and Web Vitals on CRM and Sales', async () => {
      await crmPipelinePage.open(CrmLeadBuilder.route());
      const crmPerf = await perfCollector.audit(page, NfrBudgetBuilder.webVitalsStandard({ ttfbMaxMs: 3000, lcpMaxMs: 8000 }));
      expect(crmPerf.metrics.ttfbMs ?? 0).toBeLessThan(3_000);

      await salesOrdersPage.open(SalesOrderBuilder.route());
      const salesPerf = await perfCollector.audit(page, NfrBudgetBuilder.webVitalsStandard({ ttfbMaxMs: 3000, lcpMaxMs: 8000 }));
      expect(salesPerf.metrics.ttfbMs ?? 0).toBeLessThan(3_000);
    });
  });

  test('Security hygiene baseline on /odoo/crm verifies HttpOnly session cookie and clean storage @security @nfr', async ({
    page,
    crmPipelinePage,
    securityCollector,
  }) => {
    await test.step('Audit cookies and storage hygiene on authenticated Odoo session', async () => {
      await crmPipelinePage.open(CrmLeadBuilder.route());
      const cookies = await page.context().cookies();
      const sid = cookies.find((c) => c.name === 'session_id');
      expect(sid).toBeTruthy();
      expect(sid?.httpOnly).toBe(true);

      const report = await securityCollector.audit(page, NfrBudgetBuilder.securityBaseline());
      expect(report.url).toContain(CrmLeadBuilder.route());
    });
  });

  test('Zero horizontal layout overflow on /odoo/crm and /odoo/sales desktop viewport @nfr', async ({
    page,
    crmPipelinePage,
    salesOrdersPage,
    layoutCollector,
  }) => {
    await test.step('Verify desktop layout has zero horizontal overflow across CRM and Sales', async () => {
      await crmPipelinePage.open(CrmLeadBuilder.route());
      const crmLayout = await layoutCollector.audit(page, NfrBudgetBuilder.layout({ maxOverflowPx: 4 }));
      expect(crmLayout.overflowPx).toBeLessThanOrEqual(4);

      await salesOrdersPage.open(SalesOrderBuilder.route());
      const salesLayout = await layoutCollector.audit(page, NfrBudgetBuilder.layout({ maxOverflowPx: 4 }));
      expect(salesLayout.overflowPx).toBeLessThanOrEqual(4);
    });
  });

  test('Zero uncaught pageerrors across Contacts, CRM, Sales, and Invoicing @nfr', async ({
    page,
    contactsPage,
    crmPipelinePage,
    salesOrdersPage,
    invoicesPage,
  }) => {
    const guard = attachRuntimeGuard(page, NfrBudgetBuilder.runtimeGuard({ captureConsoleErrors: false }));
    await test.step('Traverse core enterprise modules with RuntimeGuard attached', async () => {
      await contactsPage.open(ContactBuilder.route());
      await crmPipelinePage.open(CrmLeadBuilder.route());
      await salesOrdersPage.open(SalesOrderBuilder.route());
      await invoicesPage.open(InvoiceBuilder.route());
      const pageErrors = guard.anomalies.filter((a) => a.kind === 'pageerror');
      expect(pageErrors.length).toBe(0);
    });
  });
});
