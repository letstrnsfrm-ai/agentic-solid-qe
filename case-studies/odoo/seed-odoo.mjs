#!/usr/bin/env node
/**
 * Idempotent Odoo 18 QA bootstrap seeder:
 * - Creates the `salesperson@odoo.local` persona (Sales: Own Documents Only, no Settings/Accounting admin)
 * - Seeds baseline catalog products for Quote-to-Cash flows
 */
const BASE_URL = process.env.BASE_URL || 'http://localhost:8069';
const DB = process.env.ODOO_DB || 'odoo_qe';
const ADMIN_LOGIN = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin';
const SALES_LOGIN = process.env.STANDARD_USERNAME || 'salesperson@odoo.local';
const SALES_PASSWORD = process.env.STANDARD_PASSWORD || 'OdooSales!2026';

async function authenticate(login, password) {
  const res = await fetch(`${BASE_URL}/web/session/authenticate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', params: { db: DB, login, password } }),
  });
  const rawCookie = res.headers.get('set-cookie') || '';
  const cookie = rawCookie.split(';')[0];
  const json = await res.json();
  if (json.error || !json.result?.uid) {
    throw new Error(`Auth failed for ${login}: ${JSON.stringify(json.error || json)}`);
  }
  return { uid: json.result.uid, cookie };
}

async function rpc(cookie, model, method, args = [], kwargs = {}) {
  const res = await fetch(`${BASE_URL}/web/dataset/call_kw/${model}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ jsonrpc: '2.0', method: 'call', params: { model, method, args, kwargs } }),
  });
  const json = await res.json();
  if (json.error) {
    throw new Error(`RPC ${model}.${method} failed: ${json.error.data?.message || JSON.stringify(json.error)}`);
  }
  return json.result;
}

async function xmlIdToResId(cookie, moduleName, xmlId) {
  const rows = await rpc(
    cookie,
    'ir.model.data',
    'search_read',
    [[['module', '=', moduleName], ['name', '=', xmlId]]],
    { fields: ['res_id'], limit: 1 }
  );
  return rows[0]?.res_id || null;
}

async function main() {
  const { cookie } = await authenticate(ADMIN_LOGIN, ADMIN_PASSWORD);

  // 1. Provision Salesperson persona (Own Documents Only)
  const existingUsers = await rpc(cookie, 'res.users', 'search_read', [[['login', '=', SALES_LOGIN]]], {
    fields: ['id', 'login', 'name'],
  });
  const groupInternal = await xmlIdToResId(cookie, 'base', 'group_user');
  const groupSalesOwn = await xmlIdToResId(cookie, 'sales_team', 'group_sale_salesman');
  const groupSalesAll = await xmlIdToResId(cookie, 'sales_team', 'group_sale_salesman_all_leads');
  const groupSalesMgr = await xmlIdToResId(cookie, 'sales_team', 'group_sale_manager');
  const groupSystem = await xmlIdToResId(cookie, 'base', 'group_system');
  const groupAccountMgr = await xmlIdToResId(cookie, 'account', 'group_account_manager');
  const groupAccountInv = await xmlIdToResId(cookie, 'account', 'group_account_invoice');

  const removeIds = [groupSalesAll, groupSalesMgr, groupSystem, groupAccountMgr, groupAccountInv].filter(Boolean);
  const addIds = [groupInternal, groupSalesOwn].filter(Boolean);

  let salesUserId;
  if (existingUsers.length > 0) {
    salesUserId = existingUsers[0].id;
    await rpc(cookie, 'res.users', 'write', [
      [salesUserId],
      {
        password: SALES_PASSWORD,
        groups_id: [...addIds.map((id) => [4, id]), ...removeIds.map((id) => [3, id])],
      },
    ]);
    console.log(`Updated salesperson user id=${salesUserId} (${SALES_LOGIN})`);
  } else {
    salesUserId = await rpc(cookie, 'res.users', 'create', [
      {
        name: 'QA Salesperson',
        login: SALES_LOGIN,
        email: SALES_LOGIN,
        password: SALES_PASSWORD,
        groups_id: [[6, 0, addIds]],
      },
    ]);
    console.log(`Created salesperson user id=${salesUserId} (${SALES_LOGIN})`);
  }

  // Verify salesperson login works
  const salesAuth = await authenticate(SALES_LOGIN, SALES_PASSWORD);
  console.log(`Verified salesperson JSON-RPC login: uid=${salesAuth.uid}`);

  // 2. Seed baseline catalog products
  const products = [
    { name: 'Enterprise SaaS License', default_code: 'QE-SAAS-001', list_price: 1200, type: 'service' },
    { name: 'Implementation Services', default_code: 'QE-IMPL-001', list_price: 250, type: 'service' },
    { name: 'Annual Support Plan', default_code: 'QE-SUPP-001', list_price: 500, type: 'service' },
  ];

  for (const prod of products) {
    const found = await rpc(cookie, 'product.template', 'search_read', [[['default_code', '=', prod.default_code]]], {
      fields: ['id', 'name'],
    });
    if (found.length === 0) {
      const id = await rpc(cookie, 'product.template', 'create', [prod]);
      console.log(`Created product id=${id}: ${prod.name}`);
    } else {
      console.log(`Product already exists id=${found[0].id}: ${prod.name}`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
