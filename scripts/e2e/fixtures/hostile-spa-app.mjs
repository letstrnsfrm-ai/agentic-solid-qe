/**
 * Zero-dependency Hostile Enterprise SPA Fixture Server (`scripts/e2e/fixtures/hostile-spa-app.mjs`).
 * Simulates real-world OrangeHRM-style SPA friction for Tier 6 E2E proof:
 *   - Zero-ARIA custom portal dropdown (`.oxd-select-text` -> `.oxd-select-option`)
 *   - Pre-populated date input (`2026-01-01`) susceptible to concatenation without clear
 *   - Mutating/emptying REST employee dataset (`/api/v1/employees`) across runs
 */
import http from 'node:http';

export async function startHostileSpaApp() {
  let nextId = 100;
  let employees = [
    { id: 'emp-1', name: 'Alice Patel', jobTitle: 'QA Architect' },
    { id: 'emp-2', name: 'Ben Carter', jobTitle: 'Platform Engineer' },
  ];

  const html = () => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Hostile SPA Directory</title></head>
<body>
  <main>
    <h1>Employee Directory</h1>
    <label for="from-date">From Date</label>
    <input id="from-date" value="2026-01-01" />
    <div class="oxd-select-text" tabindex="0">-- Select --</div>
    <div id="portal-root"></div>
    <div class="oxd-table-body">
      ${employees.length === 0 ? '<div class="oxd-empty">No Records Found</div>' : employees.map((e) => `<div class="oxd-table-cell">${e.jobTitle}</div>`).join('')}
    </div>
  </main>
</body></html>`;

  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/api/v1/employees') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: employees }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/v1/employees') {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        const parsed = body ? JSON.parse(body) : {};
        const rec = { id: `emp-${++nextId}`, name: parsed.name || 'Seeded User', jobTitle: parsed.jobTitle || 'SDET' };
        employees.push(rec);
        res.writeHead(201, { 'content-type': 'application/json' });
        res.end(JSON.stringify(rec));
      });
      return;
    }
    if (req.method === 'DELETE' && url.pathname.startsWith('/api/v1/employees/')) {
      const id = decodeURIComponent(url.pathname.slice('/api/v1/employees/'.length));
      employees = employees.filter((e) => e.id !== id);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ deleted: id }));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(html());
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    rotateDataset(nextList) {
      employees = [...nextList];
    },
    emptyDataset() {
      employees = [];
    },
    getCount() {
      return employees.length;
    },
    async close() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
