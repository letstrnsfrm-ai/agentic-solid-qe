/**
 * Shared Secret Hygiene, Prototype-Pollution & Confined File I/O Guards
 * for domain-learning artifacts (.agents/domain/, .agents/overrides/, defects/).
 * Zero external runtime dependencies.
 */
import fs from 'node:fs';
import path from 'node:path';

export const MAX_DOMAIN_FILE_BYTES = 1024 * 1024; // 1 MB cap

export const FORBIDDEN_PROTO_KEYS = new Set([
  '__proto__',
  'prototype',
  'constructor',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
]);

const SECRET_TEXT_RULES = [
  { name: 'Bearer token', regex: /\bBearer\s+[A-Za-z0-9._-]{8,}/ },
  { name: 'Basic auth header', regex: /\bAuthorization\s*:\s*Basic\s+[A-Za-z0-9+/]{12,}={0,2}/i },
  { name: 'JWT token', regex: /\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}(?:\.[A-Za-z0-9_-]{2,})?/ },
  { name: 'GitHub token', regex: /\b(?:gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,})/ },
  { name: 'GitLab token', regex: /\bglpat-[A-Za-z0-9_-]{8,}/ },
  { name: 'Slack token', regex: /\bxox[baprs]-[A-Za-z0-9-]{8,}/ },
  { name: 'AWS access key', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'OpenAI/Anthropic API key', regex: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}/ },
  { name: 'Google API key', regex: /\bAIza[0-9A-Za-z_-]{30,}/ },
  { name: 'Stripe secret/key', regex: /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{8,}/ },
  {
    name: 'Cookie header',
    regex: /\b(?:Set-)?Cookie:\s*[A-Za-z0-9_.-]+=([^\r\n;\s]{4,})/i,
    allowToken: (match) => {
      const val = String(match[1] || '');
      return (
        val.startsWith('[REDACTED') ||
        val.startsWith('<') ||
        val.startsWith('${') ||
        val.includes('...')
      );
    },
  },
  { name: 'PEM private key', regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
  { name: 'Database URI credentials', regex: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s/]+:[^@\s/]+@/i },
  {
    name: 'Hardcoded credential assignment',
    regex: /\b(password|passwd|passcode|secret|client[_-]?secret|webhook[_-]?secret|private[_-]?key|api[_-]?key|access[_-]?token|auth[_-]?token|refresh[_-]?token|id[_-]?token|bearer[_-]?token|session[_-]?token|csrf[_-]?token)\s*[:=]\s*(['"`]?)([^\s'"`,;}{]{4,})\2/i,
    allowToken: (match) => {
      const val = String(match[3] || '');
      return (
        val === '[REDACTED]' ||
        val.startsWith('[REDACTED') ||
        val.startsWith('<') ||
        val.startsWith('${') ||
        /^\$[A-Za-z_]/.test(val) ||
        val.includes('process.env') ||
        val.includes('requireEnv(') ||
        val === 'invalid-test-credential'
      );
    },
  },
];

export function redactSecretsInText(text, extraSecrets = []) {
  let out = String(text || '');
  if (!out) return '';
  for (const secret of Array.isArray(extraSecrets) ? extraSecrets : []) {
    const s = String(secret || '');
    if (s.length >= 6) {
      out = out.split(s).join('[REDACTED]');
    }
  }
  for (const rule of SECRET_TEXT_RULES) {
    const globalRe = new RegExp(rule.regex.source, rule.regex.flags.includes('g') ? rule.regex.flags : `${rule.regex.flags}g`);
    out = out.replace(globalRe, (...args) => {
      if (typeof rule.allowToken === 'function' && rule.allowToken(args)) {
        return args[0];
      }
      return rule.name === 'Hardcoded credential assignment'
        ? `${args[1]}=[REDACTED]`
        : '[REDACTED]';
    });
  }
  return out;
}

export function detectSecretViolation(text) {
  const s = String(text || '');
  if (!s) return null;
  for (const rule of SECRET_TEXT_RULES) {
    const m = s.match(rule.regex);
    if (!m) continue;
    if (typeof rule.allowToken === 'function' && rule.allowToken(m)) continue;
    return rule.name;
  }
  return null;
}

export function assertNoSecretsInText(text, label = 'input') {
  const hit = detectSecretViolation(text);
  if (hit) {
    throw new Error(`Security Error: ${label} contains a potential ${hit}. Redact or reference env vars instead.`);
  }
}

export function assertNoSecretsInObject(value, label = 'payload') {
  const seen = new Set();
  const walk = (node, curLabel) => {
    if (typeof node === 'string') {
      assertNoSecretsInText(node, curLabel);
      return;
    }
    if (!node || typeof node !== 'object') return;
    if (seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      node.forEach((item, idx) => walk(item, `${curLabel}[${idx}]`));
      return;
    }
    for (const key of Object.getOwnPropertyNames(node)) {
      if (FORBIDDEN_PROTO_KEYS.has(key)) {
        throw new Error(`Security Error: ${curLabel} contains forbidden prototype key '${key}'.`);
      }
      walk(node[key], `${curLabel}.${key}`);
    }
  };
  walk(value, label);
}

export function assertSafeWritePath(rootDir, targetPath, label = 'path') {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(targetPath);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Security Error: ${label} escapes workspace root ('${targetPath}').`);
  }
  let cur = resolvedTarget;
  while (cur !== resolvedRoot) {
    try {
      if (fs.lstatSync(cur).isSymbolicLink()) {
        throw new Error(`Security Error: Refusing symlinked path for ${label}: '${path.relative(resolvedRoot, cur)}'.`);
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  const realRoot = fs.existsSync(resolvedRoot) ? fs.realpathSync(resolvedRoot) : resolvedRoot;
  let existing = resolvedTarget;
  while (existing !== resolvedRoot && !fs.existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) break;
    existing = parent;
  }
  if (fs.existsSync(existing)) {
    const realExisting = fs.realpathSync(existing);
    const realRel = path.relative(realRoot, realExisting);
    if (realRel.startsWith('..') || path.isAbsolute(realRel)) {
      throw new Error(`Security Error: ${label} realpath escapes workspace root.`);
    }
  }
  return resolvedTarget;
}

export function writeSafeWorkspaceFile(rootDir, relOrAbsPath, content, label = 'file') {
  const resolved = path.isAbsolute(relOrAbsPath)
    ? relOrAbsPath
    : path.join(path.resolve(rootDir), relOrAbsPath);
  const safeAbs = assertSafeWritePath(rootDir, resolved, label);
  fs.mkdirSync(path.dirname(safeAbs), { recursive: true });
  fs.writeFileSync(safeAbs, content, 'utf8');
  return safeAbs;
}

export function readSafeWorkspaceJson(rootDir, relPath) {
  const resolvedRoot = path.resolve(rootDir);
  const fullPath = path.resolve(resolvedRoot, relPath);
  if (!fs.existsSync(fullPath)) {
    return { exists: false, path: relPath, data: null, parseError: null };
  }
  try {
    assertSafeWritePath(resolvedRoot, fullPath, relPath);
    const st = fs.lstatSync(fullPath);
    if (!st.isFile() || st.size > MAX_DOMAIN_FILE_BYTES) {
      return {
        exists: true,
        path: relPath,
        data: null,
        parseError: `Security Error: Refusing to read ${relPath} (not a regular file or >1MB).`,
      };
    }
    return {
      exists: true,
      path: relPath,
      data: JSON.parse(fs.readFileSync(fullPath, 'utf8')),
      parseError: null,
    };
  } catch (err) {
    return {
      exists: true,
      path: relPath,
      data: null,
      parseError: err.message.startsWith('Security Error:')
        ? err.message
        : `Invalid JSON in ${relPath}: ${err.message}`,
    };
  }
}
