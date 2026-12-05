/**
 * OpenAPI / Swagger Zero-Dependency Parser & Domain Extractor (Slice 2B).
 * Supports JSON and standard OpenAPI 3.x / Swagger 2.0 YAML documents without external deps.
 * Never persists raw secrets; extracts only schema-level entities, actions, seeder recipes,
 * and candidate hypotheses with `observed` provenance.
 */
import { assertNoSecretsInObject } from './secret-guard.mjs';

const PII_FIELD_RE = /(?:email|phone|mobile|ssn|first_?name|last_?name|full_?name|address|postal|zip|dob|birth|card|iban|account_?number|tax_?id)/i;
const SECRET_KEY_RE = /(?:pass(?:word|wd|code)?|secret|token|api[_-]?key|access[_-]?key|auth[_-]?token|cvv|cvc|private[_-]?key)/i;
const SAFE_PROP_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const VALID_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

function toPascal(raw) {
  return String(raw || '').replace(/[^a-zA-Z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('') || 'Entity';
}

function toCamel(raw) {
  const p = toPascal(raw);
  return p.charAt(0).toLowerCase() + p.slice(1);
}

function toKebab(raw) {
  return String(raw || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'rule';
}

function singularize(word) {
  const w = String(word || '').trim();
  if (w.length <= 3) return w;
  if (/ies$/i.test(w)) return `${w.slice(0, -3)}y`;
  if (/(?:ches|shes|xes|sses)$/i.test(w)) return w.slice(0, -2);
  if (/s$/i.test(w) && !/(?:ss|us|is|status)$/i.test(w)) return w.slice(0, -1);
  return w;
}

function stripYamlComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote) {
      if (ch === quote && line[i - 1] !== '\\') quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function parseScalarYaml(raw) {
  const s = String(raw || '').trim();
  if (!s || s === 'null' || s === '~') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  if (/^-?\d+(?:\.\d+)?$/.test(s)) return Number(s);
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim();
    return inner ? inner.split(',').map((p) => parseScalarYaml(p)) : [];
  }
  if (s.startsWith('{') && s.endsWith('}')) {
    const obj = {};
    const inner = s.slice(1, -1).trim();
    if (!inner) return obj;
    for (const part of inner.split(',')) {
      const idx = part.indexOf(':');
      if (idx > 0) {
        const k = String(parseScalarYaml(part.slice(0, idx)) ?? part.slice(0, idx).trim());
        obj[k] = parseScalarYaml(part.slice(idx + 1));
      }
    }
    return obj;
  }
  return s;
}

function splitYamlKeyVal(str) {
  let quote = null;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (quote) {
      if (ch === quote && str[i - 1] !== '\\') quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ':' && (i + 1 === str.length || str[i + 1] === ' ')) {
      const key = String(parseScalarYaml(str.slice(0, i).trim()) ?? '');
      const valStr = str.slice(i + 1).trim();
      return { key, valStr };
    }
  }
  return null;
}

export function parseSimpleYaml(yamlText = '') {
  const tokens = [];
  for (const rawLine of String(yamlText).split(/\r?\n/)) {
    const cleaned = stripYamlComment(rawLine).replace(/\s+$/, '');
    const trimmed = cleaned.trim();
    if (!trimmed || trimmed === '---' || trimmed === '...') continue;
    const indent = cleaned.length - cleaned.trimStart().length;
    tokens.push({ indent, trimmed });
  }
  if (tokens.length === 0) return {};

  let idx = 0;
  function parseBlock(minIndent) {
    if (idx >= tokens.length) return {};
    const isSeq = tokens[idx].trimmed.startsWith('- ') || tokens[idx].trimmed === '-';
    if (isSeq) {
      const arr = [];
      while (idx < tokens.length && tokens[idx].indent >= minIndent && (tokens[idx].trimmed.startsWith('- ') || tokens[idx].trimmed === '-')) {
        const cur = tokens[idx];
        const rest = cur.trimmed === '-' ? '' : cur.trimmed.slice(2).trim();
        idx += 1;
        if (!rest) {
          arr.push(idx < tokens.length && tokens[idx].indent > cur.indent ? parseBlock(tokens[idx].indent) : null);
          continue;
        }
        const kv = splitYamlKeyVal(rest);
        if (kv) {
          const itemObj = {};
          if (kv.valStr) itemObj[kv.key] = parseScalarYaml(kv.valStr);
          else itemObj[kv.key] = idx < tokens.length && tokens[idx].indent > cur.indent + 2 ? parseBlock(tokens[idx].indent) : {};
          if (idx < tokens.length && tokens[idx].indent > cur.indent && !tokens[idx].trimmed.startsWith('- ')) {
            Object.assign(itemObj, parseBlock(cur.indent + 2));
          }
          arr.push(itemObj);
        } else {
          arr.push(parseScalarYaml(rest));
        }
      }
      return arr;
    }

    const obj = {};
    while (idx < tokens.length && tokens[idx].indent >= minIndent && !tokens[idx].trimmed.startsWith('- ') && tokens[idx].trimmed !== '-') {
      const cur = tokens[idx];
      if (cur.indent > minIndent) break;
      const kv = splitYamlKeyVal(cur.trimmed);
      idx += 1;
      if (!kv || !kv.key) continue;
      if (kv.valStr) {
        obj[kv.key] = parseScalarYaml(kv.valStr);
      } else if (idx < tokens.length && tokens[idx].indent > cur.indent) {
        obj[kv.key] = parseBlock(tokens[idx].indent);
      } else {
        obj[kv.key] = {};
      }
    }
    return obj;
  }
  return parseBlock(tokens[0].indent);
}

export function parseOpenApiDocument(rawText, filePath = '') {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) throw new Error(`Empty OpenAPI document '${filePath || 'input'}'.`);
  const parsed = filePath.toLowerCase().endsWith('.json') || trimmed.startsWith('{')
    ? JSON.parse(trimmed)
    : parseSimpleYaml(trimmed);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Invalid OpenAPI root object in '${filePath || 'input'}'.`);
  }
  assertNoSecretsInObject(parsed, filePath || 'openapi');
  if (!parsed.openapi && !parsed.swagger) {
    throw new Error(`Document '${filePath || 'input'}' missing 'openapi' or 'swagger' version field.`);
  }
  return parsed;
}

function refSchemaName(node) {
  if (!node || typeof node !== 'object') return null;
  if (typeof node.$ref === 'string') {
    const seg = node.$ref.split('/').pop();
    return seg ? toPascal(seg) : null;
  }
  if (node.items && typeof node.items === 'object') return refSchemaName(node.items);
  return null;
}

function inferEntityFromApiPath(rawPath) {
  const segs = String(rawPath || '/').split('/').filter(Boolean);
  for (let i = segs.length - 1; i >= 0; i -= 1) {
    const low = segs[i].toLowerCase();
    if (['api', 'v1', 'v2', 'v3', 'rest'].includes(low) || /^\{.*\}$/.test(low)) continue;
    return toPascal(singularize(segs[i]));
  }
  return 'Application';
}

export function extractDomainFromOpenApi(spec, { sourceFile = '' } = {}) {
  const evidence = sourceFile ? `OpenAPI schema (${sourceFile})` : 'OpenAPI schema';
  const rawSchemas = spec?.components?.schemas || spec?.definitions || {};
  const entityMap = new Map();
  const hypotheses = [];

  for (const [schemaName, schemaObj] of Object.entries(rawSchemas)) {
    if (!schemaObj || typeof schemaObj !== 'object') continue;
    const entId = toPascal(schemaName);
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(entId)) continue;
    const reqSet = new Set(Array.isArray(schemaObj.required) ? schemaObj.required : []);
    const props = [];
    const enumStates = [];
    for (const [pName, pObj] of Object.entries(schemaObj.properties || {})) {
      if (!SAFE_PROP_RE.test(pName) || SECRET_KEY_RE.test(pName)) continue;
      const type = String(pObj?.type || (pObj?.$ref ? refSchemaName(pObj) : 'string'));
      const pii = PII_FIELD_RE.test(pName);
      props.push({ name: pName, type, ...(reqSet.has(pName) ? { required: true } : {}), ...(pii ? { pii: true } : {}) });
      if (/^(?:status|state|stage|lifecycle)$/i.test(pName) && Array.isArray(pObj?.enum)) {
        for (const s of pObj.enum) {
          const norm = String(s).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_');
          if (/^[a-z0-9_-]+$/.test(norm) && !enumStates.includes(norm)) enumStates.push(norm);
        }
      }
    }
    const states = enumStates.length > 0 ? enumStates : ['initial', 'active'];
    entityMap.set(entId, {
      id: entId,
      name: schemaName,
      description: String(schemaObj.description || `OpenAPI entity ${schemaName}`).slice(0, 240),
      states,
      properties: props,
      routes: [],
      provenance: { confidence: 'observed', source: 'openapi', evidence },
    });
    if (enumStates.length >= 2) {
      hypotheses.push({
        id: `hyp-openapi-transitions-${toKebab(entId)}`.slice(0, 80),
        kind: 'transition',
        priority: 'p1',
        entity: entId,
        source: 'openapi',
        claim: `${entId} exposes lifecycle states [${enumStates.join(', ')}] in OpenAPI schema.`,
        question: `Which transitions between [${enumStates.join(', ')}] on ${entId} are valid vs forbidden?`,
        evidence: [`${evidence}: ${schemaName}.states = ${enumStates.join(', ')}`],
      });
    }
  }

  const actions = [];
  const seederByEntity = new Map();
  for (const [rawPath, pathItem] of Object.entries(spec?.paths || {})) {
    if (!pathItem || typeof pathItem !== 'object') continue;
    for (const [rawMethod, op] of Object.entries(pathItem)) {
      const method = rawMethod.toUpperCase();
      if (!VALID_METHODS.has(method) || !op || typeof op !== 'object') continue;
      const bodySchema = refSchemaName(op.requestBody?.content?.['application/json']?.schema);
      const okSchema = refSchemaName(op.responses?.['200']?.content?.['application/json']?.schema || op.responses?.['201']?.content?.['application/json']?.schema || op.responses?.['200']?.schema);
      const entId = (bodySchema && entityMap.has(bodySchema) ? bodySchema : null) || (okSchema && entityMap.has(okSchema) ? okSchema : null) || inferEntityFromApiPath(rawPath);
      if (!entityMap.has(entId)) {
        entityMap.set(entId, { id: entId, name: entId, states: ['initial', 'active'], properties: [], routes: [], provenance: { confidence: 'observed', source: 'openapi', evidence } });
      }
      const verb = method === 'POST' ? 'create' : method === 'DELETE' ? 'delete' : method === 'GET' ? 'view' : 'update';
      const actId = toCamel(op.operationId || `${verb}_${entId}_${toKebab(rawPath)}`);
      actions.push({
        id: actId,
        name: String(op.summary || `${method} ${rawPath}`).slice(0, 120),
        targetEntity: entId,
        ...(Array.isArray(op['x-roles']) ? { actorPersonas: op['x-roles'].map((r) => toKebab(r)) } : {}),
        apiEndpoints: [{ method, pathPattern: rawPath }],
        provenance: { confidence: 'observed', source: 'openapi', evidence: `${method} ${rawPath}` },
      });
      if (method === 'POST' || method === 'DELETE') {
        const rec = seederByEntity.get(entId) || { entity: entId, notes: evidence };
        if (method === 'POST' && !rec.createEndpoint) rec.createEndpoint = { method, pathPattern: rawPath };
        if (method === 'DELETE' && !rec.teardownEndpoint) rec.teardownEndpoint = { method, pathPattern: rawPath };
        seederByEntity.set(entId, rec);
      }
      for (const [code, resp] of Object.entries(op.responses || {})) {
        if (!['400', '403', '409', '422'].includes(String(code))) continue;
        const desc = String(resp?.description || `HTTP ${code} guard`).slice(0, 200);
        const isAuthz = String(code) === '403';
        hypotheses.push({
          id: `hyp-oa-${toKebab(actId)}-${code}`.slice(0, 80),
          kind: isAuthz ? 'persona-permission' : 'invariant',
          priority: isAuthz ? 'p0' : 'p1',
          entity: entId,
          action: actId,
          source: 'openapi',
          claim: `${method} ${rawPath} documents HTTP ${code}: ${desc}`,
          question: `Confirm ${isAuthz ? 'role/permission rule' : 'validation invariant'} for ${method} ${rawPath} (${code}: ${desc})?`,
          evidence: [`${evidence}: ${method} ${rawPath} -> ${code}`],
          proposedPatch: {
            target: 'ontology-invariant',
            payload: {
              id: `inv-${toKebab(actId)}-${code}`.slice(0, 64),
              description: `${method} ${rawPath} HTTP ${code}: ${desc}`.slice(0, 240),
              severity: isAuthz ? 'p0' : 'p1',
              entity: entId,
              action: actId,
              enforcedBy: { apiEndpoints: [`${method} ${rawPath}`] },
            },
          },
        });
      }
    }
  }

  const seederRecipes = [...seederByEntity.values()].filter((r) => r.createEndpoint);
  return {
    ontologyPatch: {
      entities: [...entityMap.values()],
      actions,
      ...(seederRecipes.length > 0 ? { environmentContract: { seederRecipes } } : {}),
    },
    hypotheses,
  };
}
