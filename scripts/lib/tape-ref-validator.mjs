/**
 * Symbolic Data Builder ref indexer/validator & chaos/latency contract validator
 * for `scripts/validate-tapes.mjs`. Zero external dependencies.
 */
import fs from 'node:fs';
import path from 'node:path';

const MAX_BUILDER_FILE_BYTES = 1024 * 1024;

export const EXTRA_CHAOS_KEYS = ['chaosMode', 'offline', 'abort', 'abortErrorCode', 'delayMs'];

const VALID_CHAOS_MODES = new Set(['fulfill', 'abort', 'offline', 'delay']);

const VALID_ABORT_ERROR_CODES = new Set([
  'aborted', 'accessdenied', 'addressunreachable', 'blockedbyclient', 'blockedbyresponse',
  'connectionaborted', 'connectionclosed', 'connectionfailed', 'connectionrefused',
  'connectionreset', 'internetdisconnected', 'namenotresolved', 'timedout', 'failed',
]);

function validateChaosFields(obj, label, errors) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
  if (obj.chaosMode !== undefined && (typeof obj.chaosMode !== 'string' || !VALID_CHAOS_MODES.has(obj.chaosMode))) {
    errors.push(`${label} Invalid chaosMode '${obj.chaosMode}'. Must be one of: fulfill, abort, offline, delay.`);
  }
  if (obj.offline !== undefined && typeof obj.offline !== 'boolean') {
    errors.push(`${label} Invalid offline '${obj.offline}'. Must be a boolean.`);
  }
  if (obj.abort !== undefined) {
    const validAbort = typeof obj.abort === 'boolean' || (typeof obj.abort === 'string' && VALID_ABORT_ERROR_CODES.has(obj.abort.trim().toLowerCase()));
    if (!validAbort) errors.push(`${label} Invalid abort '${obj.abort}'. Must be a boolean or valid Playwright abort error code.`);
  }
  if (obj.abortErrorCode !== undefined && (typeof obj.abortErrorCode !== 'string' || !VALID_ABORT_ERROR_CODES.has(obj.abortErrorCode.trim().toLowerCase()))) {
    errors.push(`${label} Invalid abortErrorCode '${obj.abortErrorCode}'. Must be a valid Playwright abort error code.`);
  }
  if (obj.delayMs !== undefined && (typeof obj.delayMs !== 'number' || !Number.isInteger(obj.delayMs) || obj.delayMs < 0 || obj.delayMs > 60000)) {
    errors.push(`${label} Invalid delayMs '${obj.delayMs}'. Must be an integer between 0 and 60000.`);
  }
}

/**
 * Validates `networkContracts[].maxLatencyMs` and optional chaos fields on
 * `networkContracts[]` and `semanticSteps[]`.
 */
export function validateChaosAndLatencyContracts(tape, file) {
  const errors = [];
  for (const nc of Array.isArray(tape?.networkContracts) ? tape.networkContracts : []) {
    if (!nc || typeof nc !== 'object' || Array.isArray(nc)) continue;
    if (nc.maxLatencyMs !== undefined && (typeof nc.maxLatencyMs !== 'number' || !Number.isInteger(nc.maxLatencyMs) || nc.maxLatencyMs <= 0)) {
      errors.push(`[${file}] Invalid networkContracts.maxLatencyMs '${nc.maxLatencyMs}'. Must be a positive integer.`);
    }
    validateChaosFields(nc, `[${file}] networkContracts`, errors);
  }
  for (const step of Array.isArray(tape?.semanticSteps) ? tape.semanticSteps : []) {
    validateChaosFields(step, `[${file}] semanticSteps`, errors);
  }
  return errors;
}

/** Strips `//` and `/* ... *\/` comments while preserving string literals. */
function stripTsComments(source) {
  let out = '';
  for (let i = 0, len = source.length; i < len;) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < len) {
        const c = source[i++];
        out += c;
        if (c === '\\' && i < len) out += source[i++];
        else if (c === quote) break;
      }
      continue;
    }
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

/**
 * Replaces string and template literal interiors with same-length spaces so
 * keyword/delimiter scanning never matches text inside literals while keeping offsets identical.
 */
function maskStringLiterals(src) {
  let out = '';
  for (let i = 0, len = src.length; i < len;) {
    const ch = src[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < len) {
        if (src[i] === '\\' && i + 1 < len) { out += '  '; i += 2; }
        else if (src[i] === quote) { out += quote; i += 1; break; }
        else { out += src[i] === '\n' ? '\n' : ' '; i += 1; }
      }
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

/**
 * Finds the matching closing delimiter for `openCh` at `startIdx` in string-masked source.
 */
function skipBalanced(src, startIdx, openCh, closeCh) {
  let depth = 0;
  for (let i = startIdx; i < src.length; i += 1) {
    if (openCh === '<' && src[i] === '=' && src[i + 1] === '>') {
      i += 1;
      continue;
    }
    if (src[i] === openCh) depth += 1;
    else if (src[i] === closeCh) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

const RETURN_TYPE_PREFIX = new Set([':', '|', '&', '=>', '<', '(', '[', ',', 'extends']);

/**
 * Scans past an optional `: ReturnType` annotation (including inline/multi-line object
 * type literals and nested generics) to find the method body opening `{`.
 */
function findMethodBodyOpen(src, startIdx) {
  let i = startIdx;
  const len = src.length;
  while (i < len && /\s/.test(src[i])) i += 1;
  if (src[i] === '{') return i;
  if (src[i] !== ':') return -1;
  i += 1;
  let prev = ':';
  while (i < len) {
    const ch = src[i];
    if (/\s/.test(ch)) { i += 1; continue; }
    if (ch === ';') return -1;
    if (ch === '=' && src[i + 1] === '>') { prev = '=>'; i += 2; continue; }
    if (ch === '(' || ch === '[' || ch === '<') {
      const closeCh = ch === '(' ? ')' : ch === '[' ? ']' : '>';
      const end = skipBalanced(src, i, ch, closeCh);
      if (end === -1) return -1;
      prev = closeCh;
      i = end + 1;
      continue;
    }
    if (ch === '{') {
      if (RETURN_TYPE_PREFIX.has(prev)) {
        const end = skipBalanced(src, i, '{', '}');
        if (end === -1) return -1;
        prev = '}';
        i = end + 1;
        continue;
      }
      return i;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < len && /[A-Za-z0-9_$]/.test(src[j])) j += 1;
      prev = src.slice(i, j);
      i = j;
      continue;
    }
    prev = ch;
    i += 1;
  }
  return -1;
}

/** Extracts top-level property keys from an object literal body `{ ... }`. */
function extractTopLevelObjectKeys(objBody) {
  const properties = new Set();
  let hasSpread = false;
  let dParen = 0;
  let dBracket = 0;
  let dBrace = 0;
  let tokenStart = 0;
  const segments = [];
  for (let i = 0; i < objBody.length; i += 1) {
    const ch = objBody[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      for (i += 1; i < objBody.length; i += 1) {
        if (objBody[i] === '\\') { i += 1; continue; }
        if (objBody[i] === quote) break;
      }
      continue;
    }
    if (ch === '(') dParen += 1;
    else if (ch === ')') dParen -= 1;
    else if (ch === '[') dBracket += 1;
    else if (ch === ']') dBracket -= 1;
    else if (ch === '{') dBrace += 1;
    else if (ch === '}') dBrace -= 1;
    else if (ch === ',' && dParen === 0 && dBracket === 0 && dBrace === 0) {
      segments.push(objBody.slice(tokenStart, i));
      tokenStart = i + 1;
    }
  }
  segments.push(objBody.slice(tokenStart));
  for (const rawSeg of segments) {
    const seg = rawSeg.trim();
    if (!seg) continue;
    if (seg.startsWith('...')) { hasSpread = true; continue; }
    const keyMatch = seg.match(/^(?:['"]([A-Za-z_$][A-Za-z0-9_$]*)['"]|([A-Za-z_$][A-Za-z0-9_$]*))\s*(?::|$)/);
    if (keyMatch) properties.add(keyMatch[1] || keyMatch[2]);
  }
  return { properties, hasSpread };
}

/**
 * Scans method-level `return` statements (skipping nested `function` / `=> { ... }` bodies),
 * unioning object-literal properties and marking spread or non-object returns conservatively.
 */
function analyzeMethodReturns(methodBody, maskedBody) {
  const properties = new Set();
  let hasSpread = false;
  let objectReturns = 0;
  let nonObjectReturn = false;
  const len = maskedBody.length;
  let i = 0;
  while (i < len) {
    const ch = maskedBody[i];
    if (ch === '=' && maskedBody[i + 1] === '>') {
      let k = i + 2;
      while (k < len && /\s/.test(maskedBody[k])) k += 1;
      if (maskedBody[k] === '{') {
        const end = skipBalanced(maskedBody, k, '{', '}');
        i = end === -1 ? len : end + 1;
        continue;
      }
      i += 2;
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < len && /[A-Za-z0-9_$]/.test(maskedBody[j])) j += 1;
      const word = maskedBody.slice(i, j);
      let p = i - 1;
      while (p >= 0 && /\s/.test(maskedBody[p])) p -= 1;
      const isMember = p >= 0 && maskedBody[p] === '.';
      if (!isMember && word === 'function') {
        let k = j;
        while (k < len && maskedBody[k] !== '(' && maskedBody[k] !== '{') k += 1;
        if (maskedBody[k] === '(') {
          const cp = skipBalanced(maskedBody, k, '(', ')');
          const bo = cp === -1 ? -1 : findMethodBodyOpen(maskedBody, cp + 1);
          const bc = bo === -1 ? -1 : skipBalanced(maskedBody, bo, '{', '}');
          i = bc === -1 ? j : bc + 1;
          continue;
        }
      } else if (!isMember && word === 'class') {
        const bo = maskedBody.indexOf('{', j);
        const bc = bo === -1 ? -1 : skipBalanced(maskedBody, bo, '{', '}');
        i = bc === -1 ? j : bc + 1;
        continue;
      } else if (!isMember && word === 'return') {
        let k = j;
        while (k < len && /\s/.test(maskedBody[k])) k += 1;
        if (maskedBody[k] === ':') { i = k + 1; continue; }
        let objOpen = -1;
        let wrapClose = -1;
        if (maskedBody[k] === '{') {
          objOpen = k;
        } else if (maskedBody[k] === '(') {
          let m = k + 1;
          while (m < len && /\s/.test(maskedBody[m])) m += 1;
          if (maskedBody[m] === '{') {
            objOpen = m;
            wrapClose = skipBalanced(maskedBody, k, '(', ')');
          }
        }
        if (objOpen !== -1) {
          const objClose = skipBalanced(maskedBody, objOpen, '{', '}');
          if (objClose === -1) { nonObjectReturn = true; break; }
          const extracted = extractTopLevelObjectKeys(methodBody.slice(objOpen + 1, objClose));
          for (const prop of extracted.properties) properties.add(prop);
          if (extracted.hasSpread) hasSpread = true;
          objectReturns += 1;
          i = (wrapClose > objClose ? wrapClose : objClose) + 1;
          continue;
        }
        nonObjectReturn = true;
      }
      i = j;
      continue;
    }
    i += 1;
  }
  return { returnsObject: objectReturns > 0 && !nonObjectReturn, hasSpread, properties };
}

/**
 * Parses a builder TypeScript file and populates `index` with exported classes,
 * static methods, and statically-known object-literal return keys.
 */
function parseBuilderSource(source, relFile, index) {
  const cleaned = stripTsComments(source);
  const masked = maskStringLiterals(cleaned);
  const classRegex = /\bexport\s+class\s+([A-Za-z_][A-Za-z0-9_]*)\b[^{]*\{/g;
  let classMatch;
  while ((classMatch = classRegex.exec(masked)) !== null) {
    const className = classMatch[1];
    const openBraceIdx = classMatch.index + classMatch[0].length - 1;
    const closeBraceIdx = skipBalanced(masked, openBraceIdx, '{', '}');
    if (closeBraceIdx === -1) continue;
    const classBody = cleaned.slice(openBraceIdx + 1, closeBraceIdx);
    const maskedBody = masked.slice(openBraceIdx + 1, closeBraceIdx);
    const methods = new Map();

    const methodRegex = /\b(?:public\s+)?static\s+(?:async\s+)?([A-Za-z_][A-Za-z0-9_]*)\b/g;
    let mMatch;
    while ((mMatch = methodRegex.exec(maskedBody)) !== null) {
      const methodName = mMatch[1];
      let cursor = mMatch.index + mMatch[0].length;
      while (cursor < maskedBody.length && /\s/.test(maskedBody[cursor])) cursor += 1;
      if (maskedBody[cursor] === '<') {
        const angleClose = skipBalanced(maskedBody, cursor, '<', '>');
        if (angleClose === -1) continue;
        cursor = angleClose + 1;
        while (cursor < maskedBody.length && /\s/.test(maskedBody[cursor])) cursor += 1;
      }
      if (maskedBody[cursor] !== '(') continue;
      const parenClose = skipBalanced(maskedBody, cursor, '(', ')');
      if (parenClose === -1) continue;
      const bodyOpenIdx = findMethodBodyOpen(maskedBody, parenClose + 1);
      if (bodyOpenIdx === -1) continue;
      const bodyCloseIdx = skipBalanced(maskedBody, bodyOpenIdx, '{', '}');
      if (bodyCloseIdx === -1) continue;

      const methodBody = classBody.slice(bodyOpenIdx + 1, bodyCloseIdx);
      const maskedMethodBody = maskedBody.slice(bodyOpenIdx + 1, bodyCloseIdx);
      methods.set(methodName, analyzeMethodReturns(methodBody, maskedMethodBody));
      methodRegex.lastIndex = bodyCloseIdx + 1;
    }

    index.set(className, { file: relFile, methods });
    classRegex.lastIndex = closeBraceIdx + 1;
  }
}

function scanBuilderDir(dirAbs, rootDir, index) {
  if (!fs.existsSync(dirAbs)) return;
  let entries;
  try { entries = fs.readdirSync(dirAbs, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    if (entry.isSymbolicLink() || !entry.isFile() || !entry.name.endsWith('.builder.ts')) continue;
    const fullPath = path.join(dirAbs, entry.name);
    try {
      const stat = fs.lstatSync(fullPath);
      if (stat.isSymbolicLink() || stat.size > MAX_BUILDER_FILE_BYTES) continue;
      parseBuilderSource(fs.readFileSync(fullPath, 'utf8'), path.relative(rootDir, fullPath).replace(/\\/g, '/'), index);
    } catch { /* skip unreadable files */ }
  }
}

/** Indexes all `*.builder.ts` files under `src/data/` and `src/domains/<squad>/data/`. */
export function indexDataBuilders(rootDir) {
  const index = new Map();
  if (!rootDir || !fs.existsSync(rootDir)) return index;
  scanBuilderDir(path.join(rootDir, 'src/data'), rootDir, index);
  const domainsDir = path.join(rootDir, 'src/domains');
  if (fs.existsSync(domainsDir)) {
    try {
      for (const entry of fs.readdirSync(domainsDir, { withFileTypes: true })) {
        if (!entry.isSymbolicLink() && entry.isDirectory()) scanBuilderDir(path.join(domainsDir, entry.name, 'data'), rootDir, index);
      }
    } catch { /* ignore unreadable domains dir */ }
  }
  return index;
}

const BUILDER_REF_RE = /^[A-Z][A-Za-z0-9_]*\.[A-Za-z_][A-Za-z0-9_]*(?:\(\))?(?:\.[A-Za-z_][A-Za-z0-9_]*(?:\(\))?)*$/;
const ASSET_EXT_RE = /\.(png|jpe?g|webp|gif|svg|yml|yaml|json|txt|html)$/i;
const ZERO_ARG_ASSERTIONS = new Set(['toBeVisible', 'toBeHidden', 'toBeEnabled', 'toBeDisabled', 'toBeChecked', 'toHaveStatus']);

function pushIfBuilderRef(refs, field, value) {
  if (typeof value !== 'string') return;
  const trimmed = value.trim();
  if (!trimmed || ASSET_EXT_RE.test(trimmed) || !BUILDER_REF_RE.test(trimmed)) return;
  refs.push({ field, ref: trimmed });
}

/** Collects all symbolic Data Builder references from a Session Tape. */
export function collectTapeBuilderRefs(tape) {
  const refs = [];
  if (!tape || typeof tape !== 'object') return refs;
  pushIfBuilderRef(refs, 'persona.dataBuilderRef', tape.persona?.dataBuilderRef);
  if (Array.isArray(tape.actors)) {
    tape.actors.forEach((a, i) => pushIfBuilderRef(refs, `actors[${i}].dataBuilderRef`, a?.dataBuilderRef));
  }
  if (Array.isArray(tape.semanticSteps)) {
    tape.semanticSteps.forEach((s, i) => {
      pushIfBuilderRef(refs, `semanticSteps[${i}].inputDataRef`, s?.inputDataRef);
      pushIfBuilderRef(refs, `semanticSteps[${i}].conditionRef`, s?.conditionRef);
      pushIfBuilderRef(refs, `semanticSteps[${i}].locatorContract.parentScope.filterTextRef`, s?.locatorContract?.parentScope?.filterTextRef);
    });
  }
  if (Array.isArray(tape.networkContracts)) {
    tape.networkContracts.forEach((nc, i) => pushIfBuilderRef(refs, `networkContracts[${i}].requestBuilderRef`, nc?.requestBuilderRef));
  }
  if (Array.isArray(tape.expectedStates)) {
    tape.expectedStates.forEach((st, i) => {
      if (!ZERO_ARG_ASSERTIONS.has(st?.assertionType)) {
        const val = st?.expectedValueRef;
        if (!(st?.assertionType === 'toHaveURL' && typeof val === 'string' && val.startsWith('/'))) {
          pushIfBuilderRef(refs, `expectedStates[${i}].expectedValueRef`, val);
        }
      }
      pushIfBuilderRef(refs, `expectedStates[${i}].locatorContract.parentScope.filterTextRef`, st?.locatorContract?.parentScope?.filterTextRef);
    });
  }
  return refs;
}

/**
 * Validates symbolic Data Builder refs against indexed `src/data/*.builder.ts` files.
 * - Existing builder class with missing method or missing statically-known object property -> ERROR.
 * - Missing builder class -> WARNING by default, ERROR when `strictRefs: true`.
 */
export function validateTapeBuilderRefs(tape, file, { rootDir = null, builderIndex = null, strictRefs = false } = {}) {
  const errors = [];
  const warnings = [];
  const index = builderIndex || (rootDir ? indexDataBuilders(rootDir) : null);
  if (!index) return { errors, warnings };
  for (const { field, ref } of collectTapeBuilderRefs(tape)) {
    const parts = ref.split('.');
    if (parts.length < 2) continue;
    const className = parts[0];
    const methodName = parts[1].replace(/\(\)$/, '');
    const propName = parts.length >= 3 ? parts[2].replace(/\(\)$/, '') : null;
    if (!index.has(className)) {
      const msg = `[${file}] Symbolic builder ref '${ref}' (${field}) references unknown Data Builder class '${className}'.`;
      (strictRefs ? errors : warnings).push(msg);
      continue;
    }
    const cls = index.get(className);
    if (!cls.methods.has(methodName)) {
      errors.push(`[${file}] Symbolic builder ref '${ref}' (${field}) references missing static method '${className}.${methodName}()' (not found in ${cls.file}).`);
      continue;
    }
    if (propName) {
      const meta = cls.methods.get(methodName);
      if (meta.returnsObject && !meta.hasSpread && !meta.properties.has(propName)) {
        errors.push(`[${file}] Symbolic builder ref '${ref}' (${field}) references missing property '${propName}' on '${className}.${methodName}()' (available: ${[...meta.properties].join(', ') || 'none'}).`);
      }
    }
  }
  return { errors, warnings };
}
