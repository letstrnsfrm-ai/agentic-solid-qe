#!/usr/bin/env node
/**
 * Deterministic SOLID, 3-Tier Federated Brain & Skill Token Budget Gate (FR-3.2, FR-3.3, Section 6).
 * Supports both single-team flat layout and 100+ engineer Federated Domain layout
 * (.agents/domain/domains/<squad>/, src/domains/<squad>/, and composed @fixtures/*.fixture).
 * Zero external runtime dependencies.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { estimateTokens, TOKEN_BUDGETS } from './lib/cli-output.mjs';
import { auditOverrides } from './lib/audit-overrides.mjs';
import { auditScriptsRatchet } from './lib/audit-scripts-ratchet.mjs';
import { auditOntologyGate } from './lib/ontology.mjs';
import { auditBuilderDatasetMatrixSize, auditPitOfSuccess, detectMultiSquadLayout, extractSpecMagicStringLiterals, isStatelessHelperComponent, specCreatesOrMutatesData } from './lib/audit-solid-rules.mjs';
import { loadAuditConfig, runAuditSuppressions } from './lib/audit-solid-suppressions.mjs';
import { auditLocatorStrength } from './lib/audit-locator-advisory.mjs';
import { auditPlaywrightPractices } from './lib/audit-playwright-practices.mjs';
import { auditDuplicatesAndSharedModules, auditFileNaming, auditSpecBusinessTitles, stripAllowedBusinessTerms } from './lib/audit-duplicates-and-naming.mjs';
import { emitAuditResult, filterFindingsByFiles, getGitChangedFiles, parseAuditCliArgs } from './lib/audit-cli-format.mjs';
import { buildImpactGraph, inferSquadFromPath, stripComments } from './impact-graph.mjs';

const ROOT = process.cwd();
const auditConfig = loadAuditConfig(ROOT);
const MAX_COMPONENT_LINES = 150;
const MAX_PAGE_LINES = 250;
const MAX_FIXTURE_LINES = 200;
const MAX_BUILDER_LINES = 200;
const MAX_TESTS_PER_SPEC = 10;
const MAX_DOMAIN_LINES = 150;
const MAX_GLOBAL_SHARDS_BEFORE_SQUAD_HUB = 10;
const SHARD_STALE_DAYS = 90;
const MAX_SKILL_TOKENS = TOKEN_BUDGETS.skillMd;
const MAX_REFERENCE_TOKENS = TOKEN_BUDGETS.referenceMd;
const MAX_AGENTS_MD_TOKENS = TOKEN_BUDGETS.agentsMd;
const MAX_COPILOT_INSTRUCTIONS_TOKENS = TOKEN_BUDGETS.copilotInstructions;
const MAX_SCAN_FILE_BYTES = 1024 * 1024; // 1 MB cap
const warnings = [];

const cliOpts = parseAuditCliArgs(process.argv.slice(2));
const filterSquad = cliOpts.filterSquad;
if (filterSquad && !/^[a-z0-9-]+$/.test(filterSquad)) {
  console.error(`❌ Invalid --squad value '${filterSquad}'. Must match ^[a-z0-9-]+$.`);
  process.exit(1);
}

let violations = [];
const flaggedOversizedOrSymlink = new Set();

function walkFiles(dir, extFilter) {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(ROOT, fullPath).replace(/\\/g, '/');
    const isAuditedTree =
      relPath.startsWith('src/') || relPath.startsWith('tests/') || relPath.startsWith('.agents/');
    if (entry.isSymbolicLink()) {
      if (isAuditedTree && !flaggedOversizedOrSymlink.has(relPath)) {
        flaggedOversizedOrSymlink.add(relPath);
        violations.push(
          `[Enterprise Code Security Gate] ${relPath} is a symbolic link inside an audited directory. Remove symbolic links from src/, tests/, and .agents/.`
        );
      }
      continue;
    }
    if (entry.isDirectory()) {
      files.push(...walkFiles(fullPath, extFilter));
    } else if (!extFilter || fullPath.endsWith(extFilter)) {
      try {
        const st = fs.lstatSync(fullPath);
        if (st.isFile()) {
          if (st.size <= MAX_SCAN_FILE_BYTES) {
            files.push(fullPath);
          } else if (isAuditedTree && !flaggedOversizedOrSymlink.has(relPath)) {
            flaggedOversizedOrSymlink.add(relPath);
            violations.push(
              `[Enterprise Code Security Gate] ${relPath} exceeds the 1 MB static-audit size cap (${st.size} bytes).`
            );
          }
        }
      } catch {
        /* skip unreadable file */
      }
    }
  }
  return files;
}

function rel(filePath) {
  return path.relative(ROOT, filePath).replace(/\\/g, '/');
}

// 1a. Audit Always-On Instruction Files (AGENTS.md <= 600 tok, .github/copilot-instructions.md <= 600 tok)
const agentsMdFile = path.join(ROOT, 'AGENTS.md');
if (fs.existsSync(agentsMdFile)) {
  const agentsTok = estimateTokens(fs.readFileSync(agentsMdFile, 'utf8'));
  if (agentsTok > MAX_AGENTS_MD_TOKENS) {
    violations.push(
      `[NFR Always-On Token Budget] AGENTS.md is ~${agentsTok} tokens (max ${MAX_AGENTS_MD_TOKENS}). Move detailed prose to skill references/.`
    );
  }
}
const copilotInstrFile = path.join(ROOT, '.github/copilot-instructions.md');
if (fs.existsSync(copilotInstrFile)) {
  const copilotTok = estimateTokens(fs.readFileSync(copilotInstrFile, 'utf8'));
  if (copilotTok > MAX_COPILOT_INSTRUCTIONS_TOKENS) {
    violations.push(
      `[NFR Always-On Token Budget] .github/copilot-instructions.md is ~${copilotTok} tokens (max ${MAX_COPILOT_INSTRUCTIONS_TOKENS}). Keep it a lean router without eager reference preloading.`
    );
  }
}

// 1b-ver. Audit Release Manifest Consistency (CHANGELOG.json internal sync + framework package.json sync)
const changelogFile = path.join(ROOT, 'CHANGELOG.json');
const rootPkgFile = path.join(ROOT, 'package.json');
if (fs.existsSync(changelogFile)) {
  try {
    const changelog = JSON.parse(fs.readFileSync(changelogFile, 'utf8'));
    const topReleaseVer = changelog?.releases?.[0]?.version;
    if (changelog?.latestVersion && topReleaseVer && changelog.latestVersion !== topReleaseVer) {
      violations.push(
        `[Release Version Drift] CHANGELOG.json latestVersion (${changelog.latestVersion}) !== releases[0].version (${topReleaseVer}).`
      );
    }
    if (fs.existsSync(rootPkgFile)) {
      const rootPkg = JSON.parse(fs.readFileSync(rootPkgFile, 'utf8'));
      if (
        rootPkg?.name === 'agentic-solid-qe' &&
        rootPkg?.version &&
        changelog?.latestVersion &&
        rootPkg.version !== changelog.latestVersion
      ) {
        violations.push(
          `[Release Version Drift] package.json version (${rootPkg.version}) !== CHANGELOG.json latestVersion (${changelog.latestVersion}). Keep framework manifests aligned.`
        );
      }
      if (rootPkg?.name === 'agentic-solid-qe' && rootPkg?.version && fs.existsSync(path.join(ROOT, '.git'))) {
        try {
          const tagRes = spawnSync('git', ['tag', '--list', 'v*'], { cwd: ROOT, encoding: 'utf8', timeout: 3000 });
          if (tagRes.status === 0 && tagRes.stdout) {
            const parseSemver = (v) => {
              const m = String(v || '').trim().match(/^v?(\d+)\.(\d+)\.(\d+)$/);
              return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
            };
            const cmpSemver = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
            const pkgVer = parseSemver(rootPkg.version);
            if (pkgVer) {
              for (const rawTag of tagRes.stdout.split(/\r?\n/)) {
                const tagVer = parseSemver(rawTag);
                if (tagVer && cmpSemver(tagVer, pkgVer) > 0) {
                  violations.push(
                    `[Release Version Drift] Git tag '${rawTag.trim()}' is newer than package.json version (${rootPkg.version}). Bump package.json and CHANGELOG.json before or when tagging releases.`
                  );
                  break;
                }
              }
            }
          }
        } catch {
          /* ignore if git tag query unavailable */
        }
      }
    }
  } catch {
    violations.push('[Release Version Drift] CHANGELOG.json is invalid JSON.');
  }
}

// 1. Audit SKILL.md Token Budget (<= 500 tokens) & Reference Topic Chunk Budget (<= 800 tokens)
const skillFiles = walkFiles(path.join(ROOT, '.agents/skills'), 'SKILL.md');
for (const file of skillFiles) {
  const content = fs.readFileSync(file, 'utf8');
  const estimatedTokens = estimateTokens(content);
  if (estimatedTokens > MAX_SKILL_TOKENS) {
    violations.push(
      `[NFR Token Budget] ${rel(file)} is ~${estimatedTokens} tokens (max ${MAX_SKILL_TOKENS}). Move detailed templates to references/.`
    );
  }

  const refsDir = path.join(path.dirname(file), 'references');
  if (fs.existsSync(refsDir)) {
    for (const refFile of walkFiles(refsDir, '.md')) {
      const refName = path.basename(refFile);
      if (refName === 'local-overrides.md') continue;
      if (!content.includes(refName)) {
        violations.push(
          `[Orphaned Skill Reference] ${rel(refFile)} is not indexed in ${rel(file)}. Link every reference file from SKILL.md so progressive disclosure never loses knowledge.`
        );
      }
      const refTokens = estimateTokens(fs.readFileSync(refFile, 'utf8'));
      if (refTokens > MAX_REFERENCE_TOKENS) {
        if (refName === 'legacy-reference.md') {
          warnings.push(
            `[Reference Size Advisory] ${rel(refFile)} is ~${refTokens} tokens (target <= ${MAX_REFERENCE_TOKENS}). Consider splitting into topic chunks.`
          );
        } else {
          violations.push(
            `[NFR Reference Token Budget] ${rel(refFile)} is ~${refTokens} tokens (max ${MAX_REFERENCE_TOKENS}). Split monolithic references into focused <= ${MAX_REFERENCE_TOKENS}-token topic files indexed from SKILL.md.`
          );
        }
      }
    }
  }
}

// 1b. Audit 3-Tier Federated Domain Memory (Tier 0 Hub + Tier 1 Squad Hubs + Tier 2 Shards <= 150 lines)
const domainIndexFile = path.join(ROOT, '.agents/domain/domain-memory.md');
const globalShardFiles = walkFiles(path.join(ROOT, '.agents/domain/shards'), '.md');
const domainsRoot = path.join(ROOT, '.agents/domain/domains');
const squadHubFiles = [];
const squadShardFiles = [];

if (fs.existsSync(domainsRoot)) {
  for (const entry of fs.readdirSync(domainsRoot, { withFileTypes: true })) {
    if (entry.isSymbolicLink() || !entry.isDirectory()) continue;
    if (filterSquad && entry.name !== filterSquad) continue;
    const hubFile = path.join(domainsRoot, entry.name, 'index.md');
    if (fs.existsSync(hubFile)) squadHubFiles.push(hubFile);
    squadShardFiles.push(...walkFiles(path.join(domainsRoot, entry.name, 'shards'), '.md'));
  }
}

if (fs.existsSync(domainIndexFile)) {
  const indexContent = fs.readFileSync(domainIndexFile, 'utf8');
  const indexLines = indexContent.split('\n').length;
  if (indexLines > MAX_DOMAIN_LINES) {
    violations.push(
      `[Domain Memory Cap] ${rel(domainIndexFile)} has ${indexLines} lines (max ${MAX_DOMAIN_LINES}). Move squad details into .agents/domain/domains/<squad>/index.md.`
    );
  }

  for (const hub of squadHubFiles) {
    const hubRel = rel(hub);
    const hubContent = fs.readFileSync(hub, 'utf8');
    const hubLines = hubContent.split('\n').length;
    if (hubLines > MAX_DOMAIN_LINES) {
      violations.push(
        `[Domain Sub-Hub Cap] ${hubRel} has ${hubLines} lines (max ${MAX_DOMAIN_LINES}). Split into feature shards.`
      );
    }
    const squadName = path.basename(path.dirname(hub));
    if (!indexContent.includes(hubRel) && !indexContent.includes(`domains/${squadName}`)) {
      violations.push(
        `[Unindexed Domain Sub-Hub] ${hubRel} is not referenced in .agents/domain/domain-memory.md.`
      );
    }
  }

  for (const shard of globalShardFiles) {
    const shardRel = rel(shard);
    const shardLines = fs.readFileSync(shard, 'utf8').split('\n').length;
    if (shardLines > MAX_DOMAIN_LINES) {
      violations.push(
        `[Domain Shard Cap] ${shardRel} has ${shardLines} lines (max ${MAX_DOMAIN_LINES}). Compact duplicates or split into sub-feature shards.`
      );
    }
    if (!indexContent.includes(path.basename(shard))) {
      violations.push(
        `[Unindexed Domain Shard] ${shardRel} is not referenced in .agents/domain/domain-memory.md.`
      );
    }
  }

  for (const shard of squadShardFiles) {
    const shardRel = rel(shard);
    const shardLines = fs.readFileSync(shard, 'utf8').split('\n').length;
    if (shardLines > MAX_DOMAIN_LINES) {
      violations.push(
        `[Domain Shard Cap] ${shardRel} has ${shardLines} lines (max ${MAX_DOMAIN_LINES}). Compact duplicates or split into sub-feature shards.`
      );
    }
    const squadName = path.relative(domainsRoot, shard).split(path.sep)[0];
    const parentHub = path.join(domainsRoot, squadName, 'index.md');
    const parentHubContent = fs.existsSync(parentHub) ? fs.readFileSync(parentHub, 'utf8') : '';
    if (
      !parentHubContent.includes(path.basename(shard)) &&
      !indexContent.includes(path.basename(shard))
    ) {
      violations.push(
        `[Unindexed Squad Shard] ${shardRel} is not referenced in ${rel(parentHub)} or .agents/domain/domain-memory.md.`
      );
    }
  }

  if (globalShardFiles.length > MAX_GLOBAL_SHARDS_BEFORE_SQUAD_HUB && squadHubFiles.length === 0) {
    violations.push(
      `[Federated Scaling Cap] Found ${globalShardFiles.length} global shards in .agents/domain/shards/ (max ${MAX_GLOBAL_SHARDS_BEFORE_SQUAD_HUB} without Tier-1 squad hubs). Move shards into .agents/domain/domains/<squad>/shards/ with an index.md hub.`
    );
  }

  // Domain Brain Hygiene: duplicate routes & stale Last Verified (> 90 days)
  const routeToShards = new Map();
  const nowMs = Date.now();
  for (const shard of [...globalShardFiles, ...squadShardFiles]) {
    const shardRel = rel(shard);
    const shardText = fs.readFileSync(shard, 'utf8');
    const verifiedMatch = shardText.match(/\*\*Last Verified:\*\*\s*`?(\d{4}-\d{2}-\d{2})`?/i);
    if (verifiedMatch) {
      const verifiedMs = Date.parse(verifiedMatch[1]);
      if (!Number.isNaN(verifiedMs)) {
        const ageDays = Math.floor((nowMs - verifiedMs) / (1000 * 60 * 60 * 24));
        if (ageDays > SHARD_STALE_DAYS) {
          warnings.push(
            `[Stale Domain Shard] ${shardRel} was last verified ${ageDays} days ago (${verifiedMatch[1]} > ${SHARD_STALE_DAYS}d). Re-verify via /01-cli-explorer or /03-drift-healer.`
          );
        }
      }
    }
    const routeLineMatch = shardText.match(/\*\*(?:Route|Routes|URL Paths?):\*\*([^\n]+)/i);
    if (routeLineMatch) {
      for (const rm of routeLineMatch[1].matchAll(/`(\/[a-zA-Z0-9/_:-]*)`/g)) {
        const route = rm[1];
        if (route === '/') continue;
        const list = routeToShards.get(route) || [];
        list.push(shardRel);
        routeToShards.set(route, list);
      }
    }
  }
  for (const [route, shardList] of routeToShards.entries()) {
    if (shardList.length > 1) {
      warnings.push(
        `[Duplicate Domain Route] Route '${route}' is declared in multiple shards: ${shardList.join(', ')}.`
      );
    }
  }
}

// 2. Audit Components & Wizard Steps across src/components, src/steps, src/shared/components, and src/domains/*/{components,steps}
const componentFiles = [
  ...new Set(
    filterSquad
      ? [
          ...walkFiles(path.join(ROOT, 'src/shared/components'), '.ts'),
          ...walkFiles(path.join(ROOT, 'src/domains', filterSquad), '.component.ts'),
          ...walkFiles(path.join(ROOT, 'src/domains', filterSquad), '.step.ts'),
        ]
      : [
          ...walkFiles(path.join(ROOT, 'src/components'), '.ts'),
          ...walkFiles(path.join(ROOT, 'src/steps'), '.step.ts'),
          ...walkFiles(path.join(ROOT, 'src/shared/components'), '.ts'),
          ...walkFiles(path.join(ROOT, 'src/domains'), '.component.ts'),
          ...walkFiles(path.join(ROOT, 'src/domains'), '.step.ts'),
        ]
  ),
];
for (const file of componentFiles) {
  const content = fs.readFileSync(file, 'utf8');
  const codeOnly = stripComments(content);
  const lines = content.split('\n').length;

  if (lines > MAX_COMPONENT_LINES) {
    violations.push(
      `[SRP Line Cap] ${rel(file)} has ${lines} lines (max ${MAX_COMPONENT_LINES}). Split into smaller atomic components or wizard steps.`
    );
  }

  if (/\bexpect\s*\(/.test(codeOnly)) {
    violations.push(
      `[SRP Assertion Ban] ${rel(file)} contains an expect() call. Assertions belong strictly in tests/*.spec.ts.`
    );
  }

  if (!isStatelessHelperComponent(file, codeOnly) && !/\bimplements\s+[A-Za-z0-9_]+/.test(codeOnly)) {
    violations.push(
      `[LSP Contract] ${rel(file)} must implement a shared contract interface from src/contracts/ (e.g., IdentifiableComponent, WizardStepContract, or StatelessHelperContract).`
    );
  }
}

// 3. Audit Pages across src/pages and src/domains/*/pages (SRP Zero expect())
const pageFiles = filterSquad
  ? walkFiles(path.join(ROOT, 'src/domains', filterSquad), '.page.ts')
  : [
      ...walkFiles(path.join(ROOT, 'src/pages'), '.ts'),
      ...walkFiles(path.join(ROOT, 'src/domains'), '.page.ts'),
    ];
for (const file of pageFiles) {
  const content = fs.readFileSync(file, 'utf8');
  const codeOnly = stripComments(content);
  const pageLines = content.split('\n').length;
  if (pageLines > MAX_PAGE_LINES) {
    violations.push(
      `[SRP Page Line Cap] ${rel(file)} has ${pageLines} lines (max ${MAX_PAGE_LINES}). Extract sub-sections into src/components/.`
    );
  }
  if (/\bexpect\s*\(/.test(codeOnly)) {
    violations.push(
      `[SRP Assertion Ban] ${rel(file)} contains an expect() call. Expose readonly Locators and assert in tests/*.spec.ts.`
    );
  }
}

// 3a-fix. Audit Fixtures (src/fixtures/app.fixture.ts & src/domains/*/fixtures/*.fixture.ts <= 200 lines)
const fixtureFiles = [
  ...walkFiles(path.join(ROOT, 'src/fixtures'), '.ts'),
  ...walkFiles(path.join(ROOT, 'src/domains'), '.fixture.ts'),
];
for (const file of fixtureFiles) {
  const lines = fs.readFileSync(file, 'utf8').split('\n').length;
  if (lines > MAX_FIXTURE_LINES) {
    violations.push(
      `[Fixture Scaling Cap] ${rel(file)} has ${lines} lines (max ${MAX_FIXTURE_LINES}). Split into squad-scoped src/domains/<squad>/fixtures/*.fixture.ts and compose via mergeTests.`
    );
  }
}

// 3a. Audit Backend API Clients across src/api and src/domains/*/api (SRP Zero expect() & LSP ApiClientContract)
const apiClientFiles = filterSquad
  ? [
      ...walkFiles(path.join(ROOT, 'src/domains', filterSquad), '.client.ts'),
      ...walkFiles(path.join(ROOT, 'src/domains', filterSquad), '.api.ts'),
    ]
  : [
      ...walkFiles(path.join(ROOT, 'src/api'), '.client.ts'),
      ...walkFiles(path.join(ROOT, 'src/api'), '.api.ts'),
      ...walkFiles(path.join(ROOT, 'src/domains'), '.client.ts'),
      ...walkFiles(path.join(ROOT, 'src/domains'), '.api.ts'),
    ];
for (const file of apiClientFiles) {
  const content = fs.readFileSync(file, 'utf8');
  const codeOnly = stripComments(content);
  const lines = content.split('\n').length;

  if (lines > MAX_COMPONENT_LINES) {
    violations.push(
      `[SRP Line Cap] ${rel(file)} has ${lines} lines (max ${MAX_COMPONENT_LINES}). Split into smaller focused API clients.`
    );
  }

  if (/\bexpect\s*\(/.test(codeOnly)) {
    violations.push(
      `[SRP Assertion Ban] ${rel(file)} contains an expect() call. Return typed ApiResponseEnvelope<T> and assert in tests/*.spec.ts.`
    );
  }
  if (!/\bimplements\s+[A-Za-z0-9_]+/.test(codeOnly)) {
    violations.push(
      `[LSP Contract] ${rel(file)} must implement ApiClientContract from src/contracts/api-client.contract.ts.`
    );
  }
}

// 3a-bis. Audit Composable State Seeders across src/seeders and src/domains/*/seeders (<= 150 lines, zero expect(), StateSeederContract)
const seederFiles = [
  ...new Set(
    filterSquad
      ? [
          ...walkFiles(path.join(ROOT, 'src/domains', filterSquad, 'seeders'), '.ts'),
          ...walkFiles(path.join(ROOT, 'src/domains', filterSquad), '.seeder.ts'),
          ...walkFiles(path.join(ROOT, 'src/domains', filterSquad), '-seeder.ts'),
        ]
      : [
          ...walkFiles(path.join(ROOT, 'src/seeders'), '.ts'),
          ...walkFiles(path.join(ROOT, 'src/domains'), '.seeder.ts'),
          ...walkFiles(path.join(ROOT, 'src/domains'), '-seeder.ts'),
        ]
  ),
];
for (const file of seederFiles) {
  const content = fs.readFileSync(file, 'utf8');
  const lines = content.split('\n').length;
  if (lines > MAX_COMPONENT_LINES) {
    violations.push(
      `[SRP Line Cap] ${rel(file)} has ${lines} lines (max ${MAX_COMPONENT_LINES}). Compose smaller domain seeders.`
    );
  }
  const codeOnly = stripComments(content);
  if (/\bexpect\s*\(/.test(codeOnly)) {
    violations.push(
      `[SRP Assertion Ban] ${rel(file)} contains an expect() call. Seeders create isolated state; assertions belong in tests/*.spec.ts.`
    );
  }
  if (!/\bimplements\s+StateSeederContract\b/.test(codeOnly)) {
    violations.push(
      `[LSP Contract] ${rel(file)} must implement StateSeederContract from src/contracts/state-seeder.contract.ts.`
    );
  }
}

// 3a-ter. Audit Reusable SOLID Flows across src/flows and src/domains/*/flows (<= 150 lines, zero expect(), FlowContract)
const flowFiles = filterSquad
  ? walkFiles(path.join(ROOT, 'src/domains', filterSquad), '.flow.ts')
  : [
      ...walkFiles(path.join(ROOT, 'src/flows'), '.flow.ts'),
      ...walkFiles(path.join(ROOT, 'src/domains'), '.flow.ts'),
    ];
for (const file of flowFiles) {
  const content = fs.readFileSync(file, 'utf8');
  const lines = content.split('\n').length;
  if (lines > MAX_COMPONENT_LINES) {
    violations.push(
      `[SRP Line Cap] ${rel(file)} has ${lines} lines (max ${MAX_COMPONENT_LINES}). Compose smaller domain flows.`
    );
  }
  const codeOnly = stripComments(content);
  if (/\bexpect\s*\(/.test(codeOnly)) {
    violations.push(
      `[SRP Assertion Ban] ${rel(file)} contains an expect() call. Flows execute reusable UI journeys; assertions belong in tests/*.spec.ts.`
    );
  }
  if (!/\bimplements\s+FlowContract\b/.test(codeOnly)) {
    violations.push(
      `[LSP Contract] ${rel(file)} must implement FlowContract from src/contracts/flow.contract.ts.`
    );
  }
}

// 3a-quater. Audit Pure NFR Collectors in src/shared/nfr (<= 150 lines, zero expect())
const nfrFiles = walkFiles(path.join(ROOT, 'src/shared/nfr'), '.ts');
for (const file of nfrFiles) {
  const content = fs.readFileSync(file, 'utf8');
  const lines = content.split('\n').length;
  if (lines > MAX_COMPONENT_LINES) {
    violations.push(
      `[SRP Line Cap] ${rel(file)} has ${lines} lines (max ${MAX_COMPONENT_LINES}). Split NFR collectors into smaller single-purpose modules.`
    );
  }
  const codeOnly = stripComments(content);
  if (/\bexpect\s*\(/.test(codeOnly)) {
    violations.push(
      `[SRP Assertion Ban] ${rel(file)} contains an expect() call. NFR collectors must return pure reports; assertions belong in tests/*.spec.ts.`
    );
  }
}

// 3b. Verify Published Capabilities in Domain Shards match exported classes/interfaces in src/
const allSrcTsFiles = walkFiles(path.join(ROOT, 'src'), '.ts');
const exportedSymbols = new Set();
for (const srcFile of allSrcTsFiles) {
  const srcCode = stripComments(fs.readFileSync(srcFile, 'utf8'));
  for (const m of srcCode.matchAll(/\bexport\s+(?:class|interface|type|const)\s+([A-Za-z0-9_]+)/g)) {
    exportedSymbols.add(m[1]);
  }
}

if (exportedSymbols.size > 0) {
  for (const shard of [...globalShardFiles, ...squadShardFiles]) {
    const shardContent = fs.readFileSync(shard, 'utf8');
    const capMatch = shardContent.match(/\*\*Published Capabilities:\*\*\s*(.+)/i);
    if (!capMatch) continue;
    const declaredCaps = capMatch[1]
      .split(',')
      .map((s) => s.trim().replace(/^`|`$/g, ''))
      .filter((s) => /^[A-Z][A-Za-z0-9_]*$/.test(s));
    for (const cap of declaredCaps) {
      if (!exportedSymbols.has(cap)) {
        violations.push(
          `[Shard Capability Drift] ${rel(shard)} declares Published Capability '${cap}' which is not exported anywhere in src/.`
        );
      }
    }
  }
}

// 4. Extract domain constants from global src/data/*.builder.ts and squad-scoped src/domains/<squad>/data/*.builder.ts
function extractBuilderLiterals(files) {
  const map = new Map();
  for (const bFile of files) {
    const bCode = stripComments(fs.readFileSync(bFile, 'utf8'))
      .replace(/^\s*import\s+.*$/gm, '')
      .replace(/\brole\s*:\s*[^,\n}]+/g, '');
    const stringMatches = bCode.matchAll(/(['"])((?:\\.|(?!\1)[^\\])+)\1/g);
    for (const match of stringMatches) {
      const val = match[2].trim();
      if (val.length >= 5) {
        map.set(val, rel(bFile));
      }
    }
  }
  return map;
}

const globalBuilderFiles = walkFiles(path.join(ROOT, 'src/data'), '.builder.ts');
const globalBuilderLiterals = extractBuilderLiterals(globalBuilderFiles);

const allBuilderFiles = [...globalBuilderFiles];
const squadBuilderLiterals = new Map(); // squad -> Map(literal -> sourceFile)
const srcDomainsDir = path.join(ROOT, 'src/domains');
if (fs.existsSync(srcDomainsDir)) {
  for (const entry of fs.readdirSync(srcDomainsDir, { withFileTypes: true })) {
    if (entry.isSymbolicLink() || !entry.isDirectory()) continue;
    const sFiles = walkFiles(path.join(srcDomainsDir, entry.name, 'data'), '.builder.ts');
    allBuilderFiles.push(...sFiles);
    squadBuilderLiterals.set(entry.name, extractBuilderLiterals(sFiles));
  }
}

for (const bFile of allBuilderFiles) {
  const bContent = fs.readFileSync(bFile, 'utf8');
  const bLines = bContent.split('\n').length;
  if (bLines > MAX_BUILDER_LINES) {
    violations.push(
      `[Builder Scaling Cap] ${rel(bFile)} has ${bLines} lines (max ${MAX_BUILDER_LINES}). Split into domain-specific *.builder.ts modules.`
    );
  }
  warnings.push(...auditBuilderDatasetMatrixSize(rel(bFile), bContent));
}

// 5. Audit Specs (OCP/ISP Fixture injection + Scoped DIP Data Builder & URL rules + 1000+ Test CI Shardability)
const specFiles = filterSquad
  ? walkFiles(path.join(ROOT, 'tests', filterSquad), '.spec.ts')
  : walkFiles(path.join(ROOT, 'tests'), '.spec.ts');

for (const file of specFiles) {
  const specRel = rel(file);
  const content = fs.readFileSync(file, 'utf8');
  const codeWithoutComments = stripComments(content);

  const testMatches = codeWithoutComments.match(/(?<![.\w])test\s*\(/g) || [];
  if (testMatches.length > MAX_TESTS_PER_SPEC) {
    violations.push(
      `[CI Shardability Cap] ${specRel} contains ${testMatches.length} test() blocks (max ${MAX_TESTS_PER_SPEC}). Split into smaller feature-scoped .spec.ts files for balanced CI sharding.`
    );
  }

  if (/\btest\.only\s*\(/.test(codeWithoutComments)) {
    violations.push(
      `[CI Focus Ban] ${specRel} contains test.only(), which silently skips the rest of the suite in CI.`
    );
  }

  auditConfig._termSuppressions = auditConfig._termSuppressions || [];
  violations.push(...auditSpecBusinessTitles(specRel, content, { allowedBusinessTerms: auditConfig.allowedBusinessTerms, suppressed: auditConfig._termSuppressions }));

  if (
    testMatches.length > 0 &&
    !/@(?:p0|p1|p2|smoke|regression|api-contract|a11y|perf|security|nfr|visual|shadow)\b/i.test(codeWithoutComments)
  ) {
    violations.push(
      `[CI Tagging Rule] ${specRel} is missing an execution tag (@p0, @smoke, @regression, @api-contract, or @a11y/@perf/@security/@nfr) for sharded CI filtering.`
    );
  }

  if (/^\s*import\s+(?!type\b)(?:(?!\bimport\b)[^;])*?\bfrom\s+['"]@playwright\/test['"]/m.test(codeWithoutComments)) {
    violations.push(
      `[OCP/ISP Fixture Rule] ${specRel} imports directly from '@playwright/test'. Import { test, expect } from '@fixtures/app.fixture' (or a mergeTests domain fixture) instead.`
    );
  }

  // Strip import lines and test/describe title strings before checking spec body literals
  const specBodyOnly = codeWithoutComments
    .replace(/^\s*import\s+.*$/gm, '')
    .replace(/\btest(?:\.describe)?\s*\(\s*(['"`])(?:\\.|(?!\1)[^\\])*\1/g, 'test(');

  if (
    specCreatesOrMutatesData(specBodyOnly) &&
    !/from\s+['"]@data\//.test(codeWithoutComments) &&
    !/from\s+['"]@domains\/[^'"]+\/data\//.test(codeWithoutComments) &&
    !/from\s+['"].*\/data\//.test(codeWithoutComments)
  ) {
    violations.push(
      `[DIP Data Builder Rule] ${specRel} does not import any Data Builder from src/data/ or src/domains/<squad>/data/.`
    );
  }

  // Allowlist standard non-routable XML/SOAP/W3C namespace URIs (e.g. xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/") (#53)
  const specBodyWithoutXmlns = specBodyOnly.replace(
    /\bxmlns(?::[a-zA-Z0-9_-]+)?\s*=\s*\\?(['"])https?:\/\/(?:schemas\.xmlsoap\.org|www\.w3\.org)\/[^'"]*\\?\1/gi,
    'xmlns=""'
  );
  if (/['"`]https?:\/\/[^'"`]+['"`]/.test(specBodyWithoutXmlns)) {
    violations.push(
      `[DIP Hardcoded URL Ban] ${specRel} contains a hardcoded http(s):// URL. Use baseURL via Page objects or Data Builders.`
    );
  }

  const specLiterals = extractSpecMagicStringLiterals(specBodyOnly);

  // Check global builder literals + matching squad builder literals (if spec is inside tests/<squad>/)
  const applicableLiterals = new Map(globalBuilderLiterals);
  const specParts = specRel.split('/');
  if (specParts.length > 2 && squadBuilderLiterals.has(specParts[1])) {
    for (const [k, v] of squadBuilderLiterals.get(specParts[1]).entries()) {
      applicableLiterals.set(k, v);
    }
  }

  for (const [builderVal, sourceBuilder] of applicableLiterals.entries()) {
    if (!auditConfig.allowLiterals.has(builderVal) && specLiterals.has(builderVal)) {
      violations.push(
        `[DIP Magic String Ban] ${specRel} hardcodes '${builderVal}' which is already defined in ${sourceBuilder}. Consume the Data Builder method instead.`
      );
    }
  }

  // Require business-domain test.step() blocks for UI specs; pure @api-contract specs get a soft warning
  const usesPageFixture =
    /\bpage\.(?:goto|locator|getBy[A-Z]|waitFor|reload|click|fill)\b/.test(codeWithoutComments) ||
    /async\s*\(\s*\{[^}]*\bpage\b[^}]*\}\s*\)/.test(codeWithoutComments);
  const isApiOnlySpec = /@api-contract\b/.test(codeWithoutComments) && !usesPageFixture;
  if (testMatches.length > 0 && !/\btest\.step\s*\(/.test(codeWithoutComments)) {
    if (isApiOnlySpec) {
      warnings.push(
        `[BDD/Business Step Rule] ${specRel} (@api-contract) omits test.step(). Consider wrapping multi-call API workflows in await test.step('...', async () => { ... }).`
      );
    } else {
      violations.push(
        `[BDD/Business Step Rule] ${specRel} does not use test.step(). Wrap high-level business behaviours in await test.step('...', async () => { ... }) so HTML reports show business behaviour instead of implementation steps.`
      );
    }
  }

  const IMPLEMENTATION_JARGON_REGEX =
    /\b(?:click|press|hover|locator|selector|xpath|css|dom|getbyrole|getbylabel|getbytestid|getbyplaceholder|getbytext|input\s+field|checkbox|dropdown|data-testid)\b/i;
  for (const stepMatch of codeWithoutComments.matchAll(
    /\btest\.step\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\])+)\1/g
  )) {
    const stepTitle = stepMatch[2].trim();
    const jargonMatch = stripAllowedBusinessTerms(stepTitle, auditConfig.allowedBusinessTerms).match(IMPLEMENTATION_JARGON_REGEX);
    if (jargonMatch) {
      violations.push(
        `[Business Language Rule] ${specRel} uses UI implementation jargon ('${jargonMatch[0]}') in test.step(${JSON.stringify(stepTitle)}). Describe high-level business behaviour instead of UI mechanics.`
      );
    }
  }
}

// 5b. Dead Code Hygiene: warn on unused Components or Data Builders
if (!filterSquad && (specFiles.length > 0 || pageFiles.length > 0)) {
  // Playwright setup/teardown files (e.g. tests/auth.setup.ts) legitimately consume Data Builders
  const lifecycleFiles = [
    ...walkFiles(path.join(ROOT, 'tests'), '.setup.ts'),
    ...walkFiles(path.join(ROOT, 'tests'), '.teardown.ts'),
  ];
  const fileContentsStripped = new Map(
    [...allSrcTsFiles, ...specFiles, ...lifecycleFiles].map((f) => [f, stripComments(fs.readFileSync(f, 'utf8'))])
  );
  for (const candidateFile of [...componentFiles, ...allBuilderFiles]) {
    const code = fileContentsStripped.get(candidateFile) || stripComments(fs.readFileSync(candidateFile, 'utf8'));
    const classMatch = code.match(/\bexport\s+class\s+([A-Za-z0-9_]+)/);
    if (!classMatch) continue;
    const sym = classMatch[1];
    const symRe = new RegExp(`\\b${sym}\\b`);
    let externalRefs = 0;
    for (const [f, text] of fileContentsStripped.entries()) {
      if (f === candidateFile) continue;
      if (symRe.test(text)) {
        externalRefs++;
        break;
      }
    }
    if (externalRefs === 0) {
      warnings.push(
        `[Unused Module Warning] ${rel(candidateFile)} exports '${sym}' which is not referenced outside its own file.`
      );
    }
  }
}

// 6. Audit src/, tests/, .agents/skills/, .agents/domain/, .exploratory/tapes/, .claude/, .github/, and defects/ for leaked secrets, Trojan-Source Unicode, and prompt injection
const SECRET_PATTERNS = [
  { name: 'GitHub Token', regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/ },
  { name: 'GitHub Fine-Grained PAT', regex: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { name: 'API Secret Key (sk-*)', regex: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  { name: 'AWS Access Key ID', regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: 'Google Cloud API Key', regex: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: 'Slack Token', regex: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/ },
  { name: 'npm Access Token', regex: /\bnpm_[A-Za-z0-9]{36}\b/ },
  { name: 'SendGrid API Key', regex: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/ },
  { name: 'Private Key Block', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  {
    name: 'Raw JWT Token',
    regex: /\b(?:Bearer\s+)?eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  },
  {
    name: 'Database Connection URI with Credentials',
    regex: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss|mssql|amqp|amqps):\/\/[^/\s:@'"`]+:[^/\s@'"`]+@[^\s'"`]+/i,
  },
  {
    name: 'HTTP(S) URL with Embedded Basic Auth Credentials',
    regex: /\bhttps?:\/\/[^/\s:@'"`]+:[^/\s@'"`]+@[^\s'"`]+/i,
  },
  { name: 'Insecure Default Password Placeholder', regex: /['"`]ChangeMe123!['"`]/ },
];

const BIDI_UNICODE_REGEX = /[\u202A-\u202E\u2066-\u2069]/;
const PROMPT_INJECTION_PATTERNS = [
  {
    name: 'Remote Shell Pipe Execution (curl/wget | sh)',
    regex: /\b(?:curl|wget)\b[^\n|]*\|\s*(?:ba)?sh\b/i,
  },
  {
    name: 'Prompt Override Injection Directive',
    regex: /\bignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions\b/i,
  },
];

// Verifying a repo runs its specs as code (Playwright executes tests/, which
// can import anything). There is no sandbox around that — it is inherent to
// test runners — so this gate is the mitigation: it fails the audit when
// specs or framework code contain process-spawning, VM, eval, or
// direct-network primitives. Treat `cortex verify` on an untrusted repo like
// running its code: only verify repos you trust, or verify in an isolated
// environment (throwaway container/VM) first.
const UNSAFE_TS_CODE_PATTERNS = [
  {
    name: 'Dynamic Code Execution (eval / Function)',
    regex: /\b(?:eval\s*\(|new\s+Function\s*\(|Function\s*\(\s*['"`])/,
  },
  {
    name: 'Shell Process Spawning / VM Sandbox in Test/Page Layer (child_process / vm)',
    regex:
      /(?:from\s+['"](?:node:)?(?:child_process|vm)['"]|require\s*\(\s*['"](?:node:)?(?:child_process|vm)['"]\s*\)|\bimport\s*\(\s*['"`](?:node:)?(?:child_process|vm)['"`]\s*\))/,
  },
  {
    name: 'Hardcoded TLS Verification Bypass (ignoreHTTPSErrors: true / NODE_TLS_REJECT_UNAUTHORIZED=0)',
    regex: /(?:\bignoreHTTPSErrors\s*:\s*true\b|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"`]0['"`])/,
  },
  {
    name: 'Hardcoded Content-Security-Policy Bypass (bypassCSP: true)',
    regex: /\bbypassCSP\s*:\s*true\b/,
  },
];

// Spec-only patterns: a spec that reaches the network outside the framework's
// API layer (src/api/* via Playwright's page.request / APIRequestContext)
// bypasses the framework's request handling and can exfiltrate data or pull
// in untrusted content while `cortex verify` runs it as code.
const UNSAFE_SPEC_PATTERNS = [
  {
    name: 'Direct Network Access in Spec (fetch / axios / node:http(s) — use src/api/* via page.request instead)',
    regex:
      /(?:(?<![.\w$])fetch|\b(?:globalThis|window|self)\.fetch)\s*\(|\baxios\s*(?:\(|\.)|(?:from\s+['"](?:axios|node:https?|https?)['"]|require\s*\(\s*['"](?:axios|node:https?|https?)['"]\s*\))/,
  },
];

const JS_TS_CODE_EXTS = ['.ts', '.mts', '.cts', '.js', '.mjs', '.cjs'];
function walkCodeExts(dir) {
  const seen = new Set();
  for (const ext of JS_TS_CODE_EXTS) {
    for (const f of walkFiles(dir, ext)) seen.add(f);
  }
  return [...seen];
}

const pwConfigFile = path.join(ROOT, 'playwright.config.ts');
const allCodeAndArtifactFiles = [
  ...new Set([
    ...(fs.existsSync(pwConfigFile) ? [pwConfigFile] : []),
    ...(fs.existsSync(agentsMdFile) ? [agentsMdFile] : []),
    ...(fs.existsSync(copilotInstrFile) ? [copilotInstrFile] : []),
    ...walkCodeExts(path.join(ROOT, 'src')),
    ...walkCodeExts(path.join(ROOT, 'tests')),
    ...walkFiles(path.join(ROOT, '.agents/skills')),
    ...walkFiles(path.join(ROOT, '.agents/domain'), '.md'),
    ...walkFiles(path.join(ROOT, '.agents/legacy-backups')),
    ...walkFiles(path.join(ROOT, '.playwright')),
    ...walkFiles(path.join(ROOT, '.exploratory/tapes'), '.json'),
    ...walkFiles(path.join(ROOT, '.claude/commands'), '.md'),
    ...walkFiles(path.join(ROOT, '.github/prompts'), '.md'),
    ...walkFiles(path.join(ROOT, '.github/workflows'), '.yml'),
    ...walkFiles(path.join(ROOT, '.github/workflows'), '.yaml'),
    ...walkFiles(path.join(ROOT, '.azure-pipelines'), '.yml'),
    ...walkFiles(path.join(ROOT, '.azure-pipelines'), '.yaml'),
    ...walkFiles(path.join(ROOT, 'defects'), '.md'),
  ]),
];

const TS_SENSITIVE_ASSIGN_REGEX =
  /(['"`]?)\b(password|passcode|pin|userPin|cardPin|securityPin|otp|cvv|cvc|ssn|secret|clientSecret|client_secret|privateKey|private_key|accessKey|access_key|apiKey|api_key|authToken|auth_token|accessToken|access_token|refreshToken|refresh_token|bearerToken)\b\1\s*[:=]\s*(['"`])((?:\\.|(?!\3)[^\\\r\n])+)\3/gi;

const TS_SENSITIVE_ENV_FALLBACK_REGEX =
  /\bprocess\.env\.([A-Za-z0-9_]+)\s*(?:\?\?|\|\|)\s*(['"`])((?:\\.|(?!\2)[^\\\r\n])+)\2/g;

const ARTIFACT_CREDENTIAL_ASSIGN_REGEX =
  /(['"`]?)\b(password|passcode|pin|otp|cvv|cvc|ssn|secret|client[_-]?secret|private[_-]?key|access[_-]?key|api[_-]?key|auth[_-]?token|access[_-]?token|refresh[_-]?token|token)\b\1\s*[:=]\s*(['"`])((?:\\.|(?!\3)[^\\\r\n]){4,})\3/gi;

for (const targetFile of allCodeAndArtifactFiles) {
  const relTarget = rel(targetFile);
  let rawText;
  try {
    rawText = fs.readFileSync(targetFile, 'utf8');
  } catch (err) {
    // An unreadable file must not silently skip the gate — record it so the
    // audit is visibly incomplete for that file instead of vouching for it.
    violations.push(
      `[Audit Read Failure] ${relTarget} could not be read (${err?.code || err?.message}); audit is incomplete for this file.`
    );
    continue;
  }

  if (BIDI_UNICODE_REGEX.test(rawText)) {
    violations.push(
      `[Trojan-Source Unicode Gate] ${relTarget} contains bidirectional Unicode control characters (U+202A..U+202E / U+2066..U+2069). Strip hidden control characters.`
    );
  }

  const isPromptOrMemoryArtifact =
    relTarget === 'AGENTS.md' ||
    relTarget === '.github/copilot-instructions.md' ||
    relTarget.startsWith('.agents/skills/') ||
    relTarget.startsWith('.agents/domain/') ||
    relTarget.startsWith('.agents/legacy-backups/') ||
    relTarget.startsWith('.claude/commands/') ||
    relTarget.startsWith('.github/prompts/') ||
    relTarget.startsWith('defects/') ||
    relTarget.startsWith('.exploratory/tapes/');
  if (isPromptOrMemoryArtifact) {
    for (const inj of PROMPT_INJECTION_PATTERNS) {
      if (inj.regex.test(rawText)) {
        violations.push(
          `[Agent Prompt Security Gate] ${relTarget} contains forbidden pattern '${inj.name}'. Remove untrusted shell pipes or prompt-override directives.`
        );
      }
    }
  }

  const isCodeExt = JS_TS_CODE_EXTS.some((ext) => targetFile.endsWith(ext));
  const inspectText = isCodeExt ? stripComments(rawText) : rawText;
  if (relTarget.startsWith('src/') || relTarget.startsWith('tests/') || relTarget === 'playwright.config.ts') {
    for (const unsafeRule of UNSAFE_TS_CODE_PATTERNS) {
      if (unsafeRule.regex.test(inspectText)) {
        violations.push(
          `[Enterprise Code Security Gate] ${relTarget} contains forbidden pattern '${unsafeRule.name}'.`
        );
      }
    }

    if (relTarget.startsWith('tests/')) {
      for (const specRule of UNSAFE_SPEC_PATTERNS) {
        if (specRule.regex.test(inspectText)) {
          violations.push(
            `[Enterprise Code Security Gate] ${relTarget} contains forbidden pattern '${specRule.name}'.`
          );
        }
      }
    }

    for (const match of inspectText.matchAll(TS_SENSITIVE_ASSIGN_REGEX)) {
      const propName = match[2];
      const literalVal = match[4].trim();
      if (
        literalVal &&
        literalVal !== 'invalid-test-credential' &&
        !literalVal.includes('${') &&
        !literalVal.startsWith('<') &&
        !/^\$[A-Z_][A-Z0-9_]*$/.test(literalVal)
      ) {
        violations.push(
          `[Secret Hygiene Gate] ${relTarget} hardcodes a plaintext credential in '${propName}'. Inject secrets via requireEnv() in src/data/*.builder.ts.`
        );
      }
    }

    for (const match of inspectText.matchAll(TS_SENSITIVE_ENV_FALLBACK_REGEX)) {
      const envName = match[1];
      const fallbackVal = match[3].trim();
      const isSensitiveEnv =
        /(?:password|passcode|\bpin\b|_pin|pin_|\botp\b|_otp|cvv|cvc|\bssn\b|_ssn|secret|private[_-]?key|access[_-]?key|api[_-]?key|token)/i.test(
          envName
        );
      if (isSensitiveEnv && fallbackVal && fallbackVal !== 'invalid-test-credential') {
        violations.push(
          `[Secret Hygiene Gate] ${relTarget} defines a non-empty fallback secret literal for process.env.${envName}. Use requireEnv('${envName}') instead of a hardcoded fallback credential.`
        );
      }
    }
  }

  for (const pattern of SECRET_PATTERNS) {
    if (pattern.regex.test(rawText)) {
      violations.push(
        `[Secret Hygiene Gate] ${relTarget} contains a ${pattern.name}. Inject sensitive values via environment variables in src/data/*.builder.ts.`
      );
    }
  }

  const isScannedArtifactOrScript =
    relTarget.startsWith('.agents/skills/') ||
    relTarget.startsWith('.agents/domain/') ||
    relTarget.startsWith('.agents/legacy-backups/') ||
    relTarget.startsWith('defects/') ||
    relTarget.startsWith('.playwright/');
  if (isScannedArtifactOrScript) {
    for (const match of rawText.matchAll(ARTIFACT_CREDENTIAL_ASSIGN_REGEX)) {
      const keyName = match[2];
      const assignedVal = match[4].trim();
      if (
        assignedVal &&
        assignedVal !== '[REDACTED]' &&
        !assignedVal.startsWith('[REDACTED') &&
        !assignedVal.startsWith('<') &&
        !assignedVal.startsWith('${') &&
        !/^\$\{\{/.test(assignedVal) &&
        !/^\$[A-Z_][A-Z0-9_]*$/.test(assignedVal) &&
        !assignedVal.includes('process.env') &&
        !assignedVal.includes('UserBuilder.')
      ) {
        violations.push(
          `[Secret Hygiene Gate] ${relTarget} contains a hardcoded '${keyName}' credential assignment. Parameterize secrets via process.env and record only key names in documentation.`
        );
      }
    }
  }
}

// 7. Audit Git Index & Staged Files for accidentally tracked .env, .auth/*.json, .cortex-vault/, .exploratory/checkpoints/*, .exploratory/live-*, .agent-browser/, .playwright-cli/, .playwright/, or .agents/legacy-backups/
const FORBIDDEN_GIT_TRACKED_FILE_REGEX =
  /^(?:(?:.*\/)?\.env|(?:.*\/)?\..*\.env|(?:.*\/)?\.env\.(?!example$)[^/]+|(?:.*\/)?\.auth\/.*\.json|(?:.*\/)?\.cortex-vault\/.*|\.exploratory\/checkpoints\/.*|\.exploratory\/live-[^/]+|\.agent-browser\/.*|\.playwright-cli\/.*|\.playwright\/.*|\.agents\/legacy-backups\/.*)$/i;

if (fs.existsSync(path.join(ROOT, '.git'))) {
  const trackedSet = new Set();
  for (const gitArgs of [
    ['ls-files', '-z', '--cached'],
    ['diff', '-z', '--cached', '--name-only'],
  ]) {
    try {
      const res = spawnSync('git', gitArgs, { cwd: ROOT, encoding: 'utf8' });
      if (res.status === 0 && res.stdout) {
        for (const entry of res.stdout.split('\0')) {
          const trimmed = entry.trim().replace(/\\/g, '/');
          if (trimmed) trackedSet.add(trimmed);
        }
      }
    } catch {
      /* ignore if git binary is unavailable */
    }
  }
  for (const trackedPath of trackedSet) {
    if (FORBIDDEN_GIT_TRACKED_FILE_REGEX.test(trackedPath)) {
      violations.push(
        `[Git Secret File Gate] '${trackedPath}' is tracked or staged in Git. Run 'git rm --cached -- ${JSON.stringify(trackedPath)}' so sensitive environment/session files are never committed.`
      );
    }
  }
}

// 8. Audit package.json for exact dependency version pinning (no floating ^, ~, *, >=, or latest ranges)
const pkgJsonPath = path.join(ROOT, 'package.json');
if (fs.existsSync(pkgJsonPath)) {
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
    const EXACT_SEMVER_REGEX = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
    for (const section of ['dependencies', 'devDependencies', 'optionalDependencies', 'overrides']) {
      const deps = pkg[section];
      if (!deps || typeof deps !== 'object') continue;
      for (const [depName, depVer] of Object.entries(deps)) {
        if (typeof depVer !== 'string') continue;
        if (!EXACT_SEMVER_REGEX.test(depVer.trim())) {
          violations.push(
            `[Enterprise Dependency Pinning Gate] package.json ${section}["${depName}"] uses non-pinned version "${depVer}". Pin exact semver versions (e.g., "1.2.3") and set save-exact=true in .npmrc.`
          );
        }
      }
    }
  } catch {
    /* ignore malformed package.json */
  }
}

// 9. Audit Cross-Squad Domain Isolation & Shared-Module Promotion Advisories
try {
  const impactGraph = buildImpactGraph(ROOT);
  for (const [consumerRel, imports] of impactGraph.fileImports.entries()) {
    const consumerSquad = inferSquadFromPath(consumerRel);
    if (!consumerSquad || consumerSquad === 'root' || consumerSquad === 'shared') continue;
    if (filterSquad && consumerSquad !== filterSquad) continue;
    for (const imp of imports) {
      const targetSquad = inferSquadFromPath(imp.resolvedRel);
      if (
        targetSquad &&
        targetSquad !== 'root' &&
        targetSquad !== 'shared' &&
        targetSquad !== consumerSquad
      ) {
        violations.push(
          `[Cross-Squad Boundary] ${consumerRel} (squad '${consumerSquad}') imports internal module '${imp.resolvedRel}' from squad '${targetSquad}'. Promote shared modules to src/shared/ or src/contracts/ to prevent knock-on regressions.`
        );
      }
    }
  }

  for (const node of Object.values(impactGraph.nodes)) {
    if (node.file.startsWith('src/shared/') || node.file.startsWith('src/contracts/')) continue;
    if (node.file.startsWith('src/fixtures/')) continue;
    const domainSquads = node.affectedSquads.filter((s) => s !== 'root' && s !== 'shared');
    if (domainSquads.length >= 2 && detectMultiSquadLayout(ROOT)) {
      warnings.push(
        `[Shared Promotion Advisory] ${node.file} is consumed across ${domainSquads.length} squads (${domainSquads.join(', ')}, fanIn=${node.fanIn}). Consider promoting it to src/shared/ with explicit ownership.`
      );
    }
  }
} catch {
  /* non-fatal if impact graph cannot be built */
}

// 10. Audit Sharded Team Overrides, Scripts Line Ratchet & Operational QE Ontology
const overridesAudit = auditOverrides(ROOT);
const scriptsRatchetAudit = auditScriptsRatchet(ROOT);
violations.push(...overridesAudit.violations, ...scriptsRatchetAudit.violations);
warnings.push(...overridesAudit.warnings, ...scriptsRatchetAudit.warnings);
const ontologySummaryNote = auditOntologyGate(ROOT, { violations, warnings });
auditPitOfSuccess({ root: ROOT, fs, path, stripComments, specFiles, apiFilesCount: apiClientFiles.length, seederFilesCount: seederFiles.length, totalShards: globalShardFiles.length + squadShardFiles.length, violations, warnings });
const changedFilesSet = getGitChangedFiles(ROOT);
const allTestTsFiles = walkFiles(path.join(ROOT, 'tests'), '.ts');
violations.push(...auditPlaywrightPractices(ROOT, { srcFiles: allSrcTsFiles, specFiles, maxActionTimeoutMs: auditConfig.maxActionTimeoutMs, warnings }));
violations.push(...auditFileNaming(ROOT, [...allSrcTsFiles, ...allTestTsFiles]));
const dupRes = auditDuplicatesAndSharedModules(ROOT, { srcFiles: allSrcTsFiles, specFiles, changedFilesSet });
violations.push(...dupRes.violations);
warnings.push(...dupRes.warnings);
auditLocatorStrength(ROOT, [...componentFiles, ...pageFiles, ...flowFiles], warnings, { stripComments, allowedCssPrefixes: auditConfig.allowedCssPrefixes, violations });
const supRes = runAuditSuppressions(ROOT, auditConfig, [...allSrcTsFiles, ...specFiles], violations, warnings);
const scopeSet = cliOpts.explicitFiles.length > 0 ? new Set(cliOpts.explicitFiles) : (cliOpts.changedOnly ? changedFilesSet : null);
violations = scopeSet ? filterFindingsByFiles(supRes.violations, scopeSet) : supRes.violations;
const finalWarnings = scopeSet ? filterFindingsByFiles(supRes.warnings, scopeSet) : supRes.warnings;
const totalShards = globalShardFiles.length + squadShardFiles.length;
const summaryText = `✅ SOLID & Federated Brain Audit Passed (${skillFiles.length} skills < ${MAX_SKILL_TOKENS} tokens, 1 root hub + ${squadHubFiles.length} domain hub(s) + ${totalShards} shard(s) <= ${MAX_DOMAIN_LINES} lines, ${componentFiles.length} components <= ${MAX_COMPONENT_LINES} lines, ${pageFiles.length} pages, ${specFiles.length} specs verified against ${globalBuilderLiterals.size} global Data Builder literals${ontologySummaryNote}).`;
emitAuditResult({ violations, warnings: finalWarnings, suppressed: [...supRes.suppressed, ...(auditConfig._termSuppressions || [])], summaryText, cliOpts });
