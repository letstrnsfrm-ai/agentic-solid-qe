/**
 * Controlled Enterprise Drift & RBAC Fixture App (`scripts/e2e/fixtures/enterprise-drift-app.mjs`).
 * Zero-dependency local HTTP server for proving `cortex heal --apply`, API seeding + zero-leak
 * teardown, multi-persona RBAC (`admin` / `standard` / `anonymous`), and strict runtime fault
 * detection without volatile public-demo flakiness.
 */
import http from 'node:http';

const USERS = {
  'admin@acme.test': { password: 'AdminPass123!', role: 'admin' },
  'standard@acme.test': { password: 'UserPass123!', role: 'standard' },
};

function readJsonBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        resolve({});
      }
    });
  });
}

function parseCookies(req) {
  const header = String(req.headers.cookie || '');
  const out = {};
  for (const part of header.split(';')) {
    const [k, ...v] = part.split('=');
    if (k && k.trim()) out[k.trim()] = v.join('=').trim();
  }
  return out;
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function sendHtml(res, status, html, extraHeaders = {}) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': Buffer.byteLength(html),
    ...extraHeaders,
  });
  res.end(html);
}

export async function startEnterpriseDriftApp() {
  let driftMode = 'v1';
  let faultStatus = 200;
  let seq = 1;
  const records = new Map();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const cookies = parseCookies(req);
    const role = cookies.session_role || 'anonymous';

    // Control plane: toggle UI selector drift (v1 -> v2) or HTTP fault injection
    if (req.method === 'POST' && url.pathname === '/__control/drift') {
      const body = await readJsonBody(req);
      driftMode = body.mode === 'v2' ? 'v2' : 'v1';
      return sendJson(res, 200, { mode: driftMode });
    }
    if (req.method === 'POST' && url.pathname === '/__control/fault') {
      const body = await readJsonBody(req);
      faultStatus = Number(body.status) === 500 ? 500 : 200;
      return sendJson(res, 200, { status: faultStatus });
    }

    // Auth endpoint (multi-persona RBAC)
    if (req.method === 'POST' && url.pathname === '/api/login') {
      const body = await readJsonBody(req);
      const user = USERS[String(body.username || '')];
      if (!user || user.password !== body.password) {
        return sendJson(res, 401, { error: 'Invalid credentials' });
      }
      return sendJson(
        res,
        200,
        { ok: true, role: user.role },
        { 'set-cookie': `session_role=${user.role}; Path=/; HttpOnly; SameSite=Lax` }
      );
    }

    // Health endpoint (supports 500 fault injection for strict runtimeGuard / defect triage)
    if (req.method === 'GET' && url.pathname === '/api/health') {
      if (faultStatus === 500) {
        return sendJson(res, 500, { error: 'Internal Server Error: upstream ledger unavailable' });
      }
      return sendJson(res, 200, { status: 'ok', driftMode });
    }

    // REST API CRUD for StateSeeder + teardownAll()
    if (req.method === 'GET' && url.pathname === '/api/records') {
      return sendJson(res, 200, { items: [...records.values()] });
    }
    if (req.method === 'POST' && url.pathname === '/api/records') {
      const body = await readJsonBody(req);
      const id = `rec-${seq++}`;
      const record = { id, title: String(body.title || 'Untitled'), owner: String(body.owner || role) };
      records.set(id, record);
      return sendJson(res, 201, record);
    }
    if (req.method === 'DELETE' && url.pathname.startsWith('/api/records/')) {
      const id = decodeURIComponent(url.pathname.slice('/api/records/'.length));
      if (!records.has(id)) return sendJson(res, 404, { error: 'Not found' });
      records.delete(id);
      return sendJson(res, 200, { deleted: true, id });
    }

    // Multi-persona RBAC route
    if (req.method === 'GET' && url.pathname === '/admin') {
      if (role === 'anonymous') {
        res.writeHead(302, { location: '/login' });
        return res.end();
      }
      if (role !== 'admin') {
        return sendHtml(res, 403, '<!doctype html><html><body><h1>403 Forbidden</h1></body></html>');
      }
      return sendHtml(res, 200, '<!doctype html><html><body><h1>Admin Console</h1><p>Protected Controls</p></body></html>');
    }

    // Records UI page with toggleable v1 -> v2 selector drift
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/records')) {
      const submitTestId = driftMode === 'v2' ? 'publish-record-cta' : 'submit-record';
      const submitLabel = driftMode === 'v2' ? 'Publish Record' : 'Create Record';
      return sendHtml(
        res,
        200,
        `<!doctype html><html><body>
          <main id="records_workspace">
            <h1>Records</h1>
            <form id="record_form">
              <label for="record_title">Title</label>
              <input id="record_title" name="title" placeholder="Record title" />
              <button type="submit" data-testid="${submitTestId}">${submitLabel}</button>
            </form>
          </main>
        </body></html>`
      );
    }

    return sendJson(res, 404, { error: 'Route not found' });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    getRecordCount: () => records.size,
    async close() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
