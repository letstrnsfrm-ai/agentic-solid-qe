#!/usr/bin/env node
/**
 * Zero-dependency deterministic drift & fault-injection reverse proxy for Vikunja.
 *
 * Modes (FAULT_MODE env var):
 *   clean       (default) - Transparent pass-through.
 *   drift                 - Safe semantic UI/locator drift: renames "Save" -> "Store Changes"
 *                           and "Back to project" -> "Return to Project" inside buttons/links.
 *                           All app functionality remains 100% intact.
 *   novel-drift           - Non-synonym UI rename: "Create a token" -> "Mint API Credential"
 *                           to exercise bounded 1-pass agent-seat fallback under the Assertion Guard.
 *   bug                   - Real functional regression: fails POST /api/v1/projects and
 *                           POST|PUT /api/v2/user/settings/general with HTTP 500.
 *   mixed                 - Simultaneous safe UI drift ("Save" -> "Store Changes") AND
 *                           real backend regression (DELETE /api/v1/projects/* returns HTTP 500).
 *
 * Control/health endpoint:
 *   GET /__drift-proxy/status -> { mode, upstream, port }
 */

import http from 'node:http';
import { URL } from 'node:url';

const UPSTREAM_URL = new URL(process.env.UPSTREAM_URL || 'http://127.0.0.1:3456');
const PROXY_PORT = Number(process.env.PROXY_PORT || 3457);
const VALID_MODES = new Set(['clean', 'drift', 'novel-drift', 'bug', 'mixed']);
const FAULT_MODE = (process.env.FAULT_MODE || 'clean').toLowerCase();

if (!VALID_MODES.has(FAULT_MODE)) {
  console.error(`[vikunja-drift-proxy] Invalid FAULT_MODE="${FAULT_MODE}". Expected: ${[...VALID_MODES].join(' | ')}`);
  process.exit(1);
}

function getLabelEntries(mode) {
  if (mode === 'novel-drift') {
    return [['Create a token', 'Mint API Credential']];
  }
  if (mode === 'mixed') {
    return [['Save', 'Store Changes']];
  }
  return [
    ['Save', 'Store Changes'],
    ['Back to project', 'Return to Project'],
  ];
}

function buildDriftScript(mode) {
  const entries = getLabelEntries(mode);
  return `
<script data-vikunja-drift="${mode}">
(function () {
  const LABEL_MAP = new Map(${JSON.stringify(entries)});

  function rewriteTextNodes(el) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const trimmed = (node.nodeValue || '').trim();
      if (LABEL_MAP.has(trimmed)) {
        node.nodeValue = node.nodeValue.replace(trimmed, LABEL_MAP.get(trimmed));
      }
    }
  }

  function applyDrift(root) {
    if (!root || !root.querySelectorAll) return;
    const nodes = root.querySelectorAll('button, a, [role="button"]');
    for (const el of nodes) {
      rewriteTextNodes(el);
      for (const attr of ['aria-label', 'title']) {
        const val = el.getAttribute && el.getAttribute(attr);
        if (val && LABEL_MAP.has(val.trim())) {
          el.setAttribute(attr, LABEL_MAP.get(val.trim()));
        }
      }
    }
  }

  function start() {
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
      navigator.serviceWorker.getRegistrations().then((regs) => {
        for (const r of regs) r.unregister().catch(() => {});
      }).catch(() => {});
    }
    const origCreateTextNode = document.createTextNode.bind(document);
    document.createTextNode = function (data) {
      const str = String(data == null ? '' : data);
      const trimmed = str.trim();
      if (LABEL_MAP.has(trimmed)) {
        return origCreateTextNode(str.replace(trimmed, LABEL_MAP.get(trimmed)));
      }
      return origCreateTextNode(data);
    };
    applyDrift(document.body);
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'characterData' && m.target.parentElement) {
          const btn = m.target.parentElement.closest('button, a, [role="button"]');
          if (btn) rewriteTextNodes(btn);
        }
        for (const node of m.addedNodes || []) {
          if (node.nodeType === Node.ELEMENT_NODE) applyDrift(node);
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
</script>
`;
}

function getInjectedBug(req) {
  const pathOnly = (req.url || '').split('?')[0];
  if (FAULT_MODE === 'bug') {
    if (req.method === 'POST' && /^\/api\/v1\/projects\/?$/.test(pathOnly)) {
      return { message: 'Simulated database write regression: failed to persist project' };
    }
    if (/^(?:POST|PUT|PATCH)$/.test(req.method) && /^\/api\/v[12]\/user\/settings\/general\/?$/.test(pathOnly)) {
      return { message: 'Simulated settings persistence regression: internal server error' };
    }
  }
  if (FAULT_MODE === 'mixed' && req.method === 'DELETE' && /^\/api\/v1\/projects\/\d+\/?$/.test(pathOnly)) {
    return { message: 'Simulated database delete regression: failed to delete project' };
  }
  return null;
}

const wantsDriftHtml = FAULT_MODE === 'drift' || FAULT_MODE === 'novel-drift' || FAULT_MODE === 'mixed';
const wantsHtmlRewrite = FAULT_MODE !== 'clean';
const DRIFT_SCRIPT = wantsDriftHtml ? buildDriftScript(FAULT_MODE) : '';

const server = http.createServer((clientReq, clientRes) => {
  const pathOnly = (clientReq.url || '').split('?')[0];
  if (clientReq.method === 'GET' && pathOnly === '/__drift-proxy/status') {
    const body = JSON.stringify({ mode: FAULT_MODE, upstream: UPSTREAM_URL.origin, port: PROXY_PORT });
    clientRes.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) });
    clientRes.end(body);
    return;
  }

  if (wantsHtmlRewrite && clientReq.method === 'GET' && /^\/sw\.js$/i.test(pathOnly)) {
    const noopSw = 'self.addEventListener("install",()=>self.skipWaiting());self.addEventListener("activate",(e)=>e.waitUntil(self.registration.unregister()));';
    clientRes.writeHead(200, {
      'content-type': 'application/javascript',
      'cache-control': 'no-store',
      'content-length': Buffer.byteLength(noopSw),
    });
    clientRes.end(noopSw);
    return;
  }

  const bugPayload = getInjectedBug(clientReq);
  if (bugPayload) {
    const payload = JSON.stringify(bugPayload);
    clientRes.writeHead(500, {
      'content-type': 'application/json',
      'content-length': Buffer.byteLength(payload),
    });
    clientRes.end(payload);
    return;
  }

  const forwardHeaders = { ...clientReq.headers, host: UPSTREAM_URL.host };
  if (wantsHtmlRewrite) {
    delete forwardHeaders['accept-encoding'];
    delete forwardHeaders['if-none-match'];
    delete forwardHeaders['if-modified-since'];
  }

  const proxyReq = http.request(
    {
      hostname: UPSTREAM_URL.hostname,
      port: UPSTREAM_URL.port || 80,
      path: clientReq.url,
      method: clientReq.method,
      headers: forwardHeaders,
    },
    (upstreamRes) => {
      const contentType = String(upstreamRes.headers['content-type'] || '');
      const isHtml = contentType.includes('text/html');

      if (wantsHtmlRewrite && isHtml) {
        const chunks = [];
        upstreamRes.on('data', (chunk) => chunks.push(chunk));
        upstreamRes.on('end', () => {
          let body = Buffer.concat(chunks).toString('utf8');
          // Keep API requests routed through this proxy instead of bypassing directly to upstream publicurl
          body = body.replace(
            /window\.API_URL\s*=\s*['"][^'"]+['"]/,
            `window.API_URL = 'http://127.0.0.1:${PROXY_PORT}'`
          );
          const injected = DRIFT_SCRIPT
            ? (body.includes('</body>') ? body.replace('</body>', `${DRIFT_SCRIPT}</body>`) : body + DRIFT_SCRIPT)
            : body;
          const outBuf = Buffer.from(injected, 'utf8');
          const headers = { ...upstreamRes.headers };
          delete headers['content-encoding'];
          delete headers['transfer-encoding'];
          delete headers['etag'];
          headers['cache-control'] = 'no-store';
          headers['content-length'] = String(outBuf.length);
          clientRes.writeHead(upstreamRes.statusCode || 200, headers);
          clientRes.end(outBuf);
        });
        return;
      }

      clientRes.writeHead(upstreamRes.statusCode || 200, upstreamRes.headers);
      upstreamRes.pipe(clientRes);
    }
  );

  proxyReq.on('error', (err) => {
    if (!clientRes.headersSent) {
      clientRes.writeHead(502, { 'content-type': 'application/json' });
    }
    clientRes.end(JSON.stringify({ error: 'Upstream unavailable', message: err.message }));
  });

  clientReq.pipe(proxyReq);
});

server.listen(PROXY_PORT, '127.0.0.1', () => {
  console.log(
    `[vikunja-drift-proxy] Listening on http://127.0.0.1:${PROXY_PORT} -> ${UPSTREAM_URL.origin} (FAULT_MODE=${FAULT_MODE})`
  );
});
