#!/usr/bin/env node
/**
 * Zero-dependency fault-injection reverse proxy for the Mealie A/B benchmark.
 *
 * Modes (FAULT_MODE env var):
 *   clean (default) - Transparent pass-through.
 *   drift           - Safe UI/locator drift: walks all descendant text nodes inside
 *                     buttons/links/role="button" (including Vuetify <span class="v-btn__content">)
 *                     to rename "Create" -> "Add Dish" and "Save" -> "Store Changes",
 *                     plus appends "-v2" to data-testid. All app functionality remains 100% intact.
 *   bug             - Real functional regression: fails POST /api/recipes with HTTP 500.
 *   mixed           - Simultaneous safe UI drift ("Save" -> "Store Changes" on edit/save buttons)
 *                     AND real backend regression (DELETE /api/recipes/* returns HTTP 500).
 */

import http from 'node:http';
import { URL } from 'node:url';

const UPSTREAM_URL = new URL(process.env.UPSTREAM_URL || 'http://127.0.0.1:9925');
const PROXY_PORT = Number(process.env.PROXY_PORT || 9926);
const FAULT_MODE = (process.env.FAULT_MODE || 'clean').toLowerCase();

if (!['clean', 'drift', 'bug', 'mixed'].includes(FAULT_MODE)) {
  console.error(`[fault-proxy] Invalid FAULT_MODE="${FAULT_MODE}". Expected: clean | drift | bug | mixed`);
  process.exit(1);
}

function buildDriftScript(mode) {
  const entries =
    mode === 'mixed'
      ? [
          ['Save', 'Store Changes'],
          ['Save Changes', 'Store Changes']
        ]
      : [
          ['Create', 'Add Dish'],
          ['Create Recipe', 'Add Dish'],
          ['New Recipe', 'Add Dish'],
          ['Save', 'Store Changes'],
          ['Save Changes', 'Store Changes']
        ];

  return `
<script data-bench-drift="${mode}">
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
    const nodes = root.querySelectorAll('button, a, [role="button"], [data-testid]');
    for (const el of nodes) {
      const tid = el.getAttribute && el.getAttribute('data-testid');
      if (tid && !tid.endsWith('-v2')) {
        el.setAttribute('data-testid', tid + '-v2');
      }
      rewriteTextNodes(el);
    }
  }

  function start() {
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
  if (FAULT_MODE === 'bug' && req.method === 'POST' && pathOnly === '/api/recipes') {
    return { detail: 'Simulated database write regression: failed to persist recipe' };
  }
  if (FAULT_MODE === 'mixed' && req.method === 'DELETE' && /^\/api\/recipes\/[^/]+$/.test(pathOnly)) {
    return { detail: 'Simulated database delete regression: failed to delete recipe' };
  }
  return null;
}

const wantsDriftHtml = FAULT_MODE === 'drift' || FAULT_MODE === 'mixed';
const DRIFT_SCRIPT = wantsDriftHtml ? buildDriftScript(FAULT_MODE) : '';

const server = http.createServer((clientReq, clientRes) => {
  const pathOnly = (clientReq.url || '').split('?')[0];
  if (clientReq.method === 'GET' && pathOnly === '/__fault-proxy/status') {
    const body = JSON.stringify({ mode: FAULT_MODE, upstream: UPSTREAM_URL.origin, port: PROXY_PORT });
    clientRes.writeHead(200, {
      'content-type': 'application/json',
      'content-length': Buffer.byteLength(body)
    });
    clientRes.end(body);
    return;
  }

  const bugPayload = getInjectedBug(clientReq);
  if (bugPayload) {
    const payload = JSON.stringify(bugPayload);
    clientRes.writeHead(500, {
      'content-type': 'application/json',
      'content-length': Buffer.byteLength(payload)
    });
    clientRes.end(payload);
    return;
  }

  const forwardHeaders = { ...clientReq.headers, host: UPSTREAM_URL.host };
  if (wantsDriftHtml) {
    delete forwardHeaders['accept-encoding'];
  }

  const proxyReq = http.request(
    {
      hostname: UPSTREAM_URL.hostname,
      port: UPSTREAM_URL.port || 80,
      path: clientReq.url,
      method: clientReq.method,
      headers: forwardHeaders
    },
    (upstreamRes) => {
      const contentType = String(upstreamRes.headers['content-type'] || '');
      const isHtml = contentType.includes('text/html');

      if (wantsDriftHtml && isHtml) {
        const chunks = [];
        upstreamRes.on('data', (chunk) => chunks.push(chunk));
        upstreamRes.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          const injected = body.includes('</body>')
            ? body.replace('</body>', `${DRIFT_SCRIPT}</body>`)
            : body + DRIFT_SCRIPT;
          const outBuf = Buffer.from(injected, 'utf8');
          const headers = { ...upstreamRes.headers };
          delete headers['content-encoding'];
          delete headers['transfer-encoding'];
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
    `[fault-proxy] Listening on http://localhost:${PROXY_PORT} -> ${UPSTREAM_URL.origin} (FAULT_MODE=${FAULT_MODE})`
  );
});
