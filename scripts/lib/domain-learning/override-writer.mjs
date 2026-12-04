/**
 * Sharded Team Overrides Writer & Query Wrapper (`.agents/overrides/<topic>.md`).
 * Appends durable team rules without editing core SKILL.md files and enforces
 * the 800-token per-topic budget by advising topic splitting instead of summarization.
 */
import fs from 'node:fs';
import path from 'node:path';
import { TOKEN_BUDGETS, estimateTokens } from '../cli-output.mjs';
import { collectOverrides, isValidScopeToken, parseOverrideFile } from '../overrides-store.mjs';
import {
  MAX_DOMAIN_FILE_BYTES,
  assertNoSecretsInText,
  assertSafeWritePath,
  writeSafeWorkspaceFile,
} from './secret-guard.mjs';

const TOPIC_SLUG_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;

function formatTitleFromTopic(topic) {
  return String(topic || 'overrides')
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function normalizeScopesInput(scopes) {
  const arr = Array.isArray(scopes)
    ? scopes
    : String(scopes || '')
        .split(/[,|]+/)
        .map((s) => s.trim())
        .filter(Boolean);
  const cleaned = [...new Set(arr.map((s) => String(s || '').replace(/`/g, '').trim().toLowerCase()).filter(Boolean))];
  if (cleaned.length === 0) {
    throw new Error("At least one scope is required (e.g., 'global', 'route:/checkout', 'squad:billing', 'skill:01-cli-explorer').");
  }
  const invalid = cleaned.filter((s) => !isValidScopeToken(s));
  if (invalid.length > 0) {
    throw new Error(`Invalid scope token(s): ${invalid.join(', ')}. Use global, skill:<id>, squad:<name>, or route:<path>.`);
  }
  return cleaned;
}

export function appendTeamOverride(
  rootDir = process.cwd(),
  { topic, title = '', scopes = ['global'], rule, owner = '', lastVerified, dryRun = false } = {}
) {
  const cleanTopic = String(topic || '').trim().toLowerCase();
  if (!TOPIC_SLUG_RE.test(cleanTopic) || cleanTopic === 'readme') {
    throw new Error(`Invalid override topic '${topic}'. Use kebab-case (^[a-z0-9][a-z0-9-]{1,63}$, not 'readme').`);
  }
  const cleanRule = String(rule || '').replace(/\r?\n/g, ' ').trim();
  if (cleanRule.length < 4) {
    throw new Error('Override rule must be at least 4 characters.');
  }
  assertNoSecretsInText(cleanRule, 'override rule');
  if (title) assertNoSecretsInText(title, 'override title');
  if (owner) assertNoSecretsInText(owner, 'override owner');

  const validScopes = normalizeScopesInput(scopes);
  const today = lastVerified || new Date().toISOString().slice(0, 10);
  const relPath = `.agents/overrides/${cleanTopic}.md`;
  const absPath = assertSafeWritePath(rootDir, path.join(rootDir, relPath), relPath);

  let nextContent = '';
  let alreadyExists = false;
  let deduplicated = false;

  if (fs.existsSync(absPath)) {
    alreadyExists = true;
    const st = fs.lstatSync(absPath);
    if (!st.isFile() || st.size > MAX_DOMAIN_FILE_BYTES) {
      throw new Error(`Security Error: Refusing to modify ${relPath} (not a regular file or >1MB).`);
    }
    const existing = fs.readFileSync(absPath, 'utf8');
    const parsed = parseOverrideFile(existing, relPath);
    const mergedScopes = [...new Set([...parsed.scopes, ...validScopes])];
    let updated = existing;

    if (/\*\*Scope:\*\*[^\n]*/i.test(updated)) {
      updated = updated.replace(/\*\*Scope:\*\*[^\n]*/i, `**Scope:** ${mergedScopes.join(', ')}`);
    } else {
      updated = `**Scope:** ${mergedScopes.join(', ')}\n${updated}`;
    }
    if (/\*\*Last Verified:\*\*[^\n]*/i.test(updated)) {
      updated = updated.replace(/\*\*Last Verified:\*\*[^\n]*/i, `**Last Verified:** ${today}`);
    } else {
      updated = updated.replace(/(\*\*Scope:\*\*[^\n]*)/i, `$1\n**Last Verified:** ${today}`);
    }

    const existingBullets = updated
      .split(/\r?\n/)
      .filter((l) => /^\s*[-*]\s+/.test(l))
      .map((l) => l.replace(/^\s*[-*]\s+/, '').trim().toLowerCase());

    if (existingBullets.includes(cleanRule.toLowerCase())) {
      deduplicated = true;
      nextContent = updated.endsWith('\n') ? updated : `${updated}\n`;
    } else {
      const trimmed = updated.replace(/\s+$/, '');
      nextContent = `${trimmed}\n- ${cleanRule}\n`;
    }
  } else {
    const heading = (title || formatTitleFromTopic(cleanTopic)).trim();
    const lines = [
      `# ${heading}`,
      '',
      `**Scope:** ${validScopes.join(', ')}`,
      ...(owner ? [`**Owner:** ${owner.trim()}`] : []),
      `**Last Verified:** ${today}`,
      '',
      `- ${cleanRule}`,
      '',
    ];
    nextContent = lines.join('\n');
  }

  const tokens = estimateTokens(nextContent);
  if (tokens > TOKEN_BUDGETS.overrideMd) {
    const splitMatch = cleanTopic.match(/^(.*?)-(\d+)$/);
    const suggestedSplitTopic = splitMatch
      ? `${splitMatch[1]}-${Number(splitMatch[2]) + 1}`
      : `${cleanTopic.slice(0, 56)}-part-2`;
    return {
      ok: false,
      budgetExceeded: true,
      path: relPath,
      tokens,
      maxTokens: TOKEN_BUDGETS.overrideMd,
      suggestedSplitTopic,
      error: `${relPath} would reach ~${tokens} tokens (max ${TOKEN_BUDGETS.overrideMd}). Split into '.agents/overrides/${suggestedSplitTopic}.md' instead of summarizing.`,
    };
  }

  if (!dryRun) {
    writeSafeWorkspaceFile(rootDir, relPath, nextContent, relPath);
  }

  return {
    ok: true,
    path: relPath,
    topic: cleanTopic,
    scopes: validScopes,
    tokens,
    created: !alreadyExists,
    deduplicated,
    written: !dryRun,
  };
}

export function listTeamOverrides(rootDir = process.cwd(), { route = '', squad = '', skill = '', keywords = [] } = {}) {
  return collectOverrides(rootDir, { route, squad, skill, keywords });
}
