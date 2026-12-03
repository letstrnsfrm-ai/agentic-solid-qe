/**
 * Regression & feature tests for v0.52.0 issues #105, #106, #107, and #108:
 *   - #105: validateTapeOntologyBindings cross-entity transition & action-transition consistency
 *   - #106: cortex tape patch --unbind-* and --clear-ontology flags
 *   - #107: audit-solid & triage-cli defect traceability for test.fail() probes
 *   - #108: upgrade-framework prefers SHA-verified HTTPS release tarball over npx github:
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { validateTapeOntologyBindings } from '../lib/ontology/validate.mjs';
import { applyOntologyBindings, tryConsumeOntologyFlag } from '../lib/tape-ontology-bind.mjs';
import { auditSkipTraceability } from '../lib/audit-solid-rules.mjs';
import { scaffoldDefectReport } from '../lib/triage-cli.mjs';
import { isEallowgitError, buildReleaseTarballUrl } from '../upgrade-framework.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const SAMPLE_ONTOLOGY = {
  version: '1.0',
  entities: [
    {
      id: 'Order',
      states: ['draft', 'submitted'],
      transitions: [{ from: 'draft', to: 'submitted', action: 'submitOrder' }],
    },
    {
      id: 'Invoice',
      states: ['open', 'paid'],
      transitions: [{ from: 'open', to: 'paid', action: 'payInvoice' }],
    },
  ],
  actions: [
    { id: 'submitOrder', targetEntity: 'Order', fromState: 'draft', toState: 'submitted' },
    { id: 'payInvoice', targetEntity: 'Invoice', fromState: 'open', toState: 'paid' },
    { id: 'viewOrder', targetEntity: 'Order' },
  ],
  invariants: [{ id: 'order-total-positive', description: 'Total > 0' }],
};

// ---------------------------------------------------------------------------
// Issue #105: Cross-entity transition & action-transition validation
// ---------------------------------------------------------------------------
test('#105: validateTapeOntologyBindings flags cross-entity transitions not in ontology.entities', () => {
  const tape = {
    ontology: {
      entities: ['Order'],
      transitions: ['Order:draft->submitted', 'Invoice:open->paid'],
    },
  };
  const errors = validateTapeOntologyBindings(tape, 'order-tape.json', SAMPLE_ONTOLOGY);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /Invoice:open->paid/);
  assert.match(errors[0], /not listed in ontology\.entities/);
});

test('#105: validateTapeOntologyBindings flags bound action whose transition is missing from ontology.transitions', () => {
  const tape = {
    ontology: {
      entities: ['Order'],
      actions: ['submitOrder'],
      transitions: [],
    },
  };
  const errors = validateTapeOntologyBindings(tape, 'order-tape.json', SAMPLE_ONTOLOGY);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /submitOrder/);
  assert.match(errors[0], /Order:draft->submitted/);
  assert.match(errors[0], /missing from ontology\.transitions/);
});

test('#105: validateTapeOntologyBindings passes for consistent bindings and read-only actions without state transitions', () => {
  const tape = {
    ontology: {
      entities: ['Order'],
      actions: ['submitOrder', 'viewOrder'],
      transitions: ['Order:draft->submitted'],
      invariants: ['order-total-positive'],
    },
  };
  const errors = validateTapeOntologyBindings(tape, 'order-tape.json', SAMPLE_ONTOLOGY);
  assert.deepEqual(errors, []);
});

// ---------------------------------------------------------------------------
// Issue #106: --unbind-* and --clear-ontology in cortex tape patch
// ---------------------------------------------------------------------------
test('#106: applyOntologyBindings supports --unbind-* and prunes empty fields/object', () => {
  const tape = {
    ontology: {
      entities: ['Order', 'Invoice'],
      actions: ['submitOrder', 'payInvoice'],
      transitions: ['Order:draft->submitted', 'Invoice:open->paid'],
      invariants: ['order-total-positive'],
    },
  };

  applyOntologyBindings(tape, {
    unbindEntities: ['Invoice'],
    unbindActions: ['payInvoice'],
    unbindTransitions: ['Invoice:open->paid'],
    unbindInvariants: ['order-total-positive'],
  });

  assert.deepEqual(tape.ontology, {
    entities: ['Order'],
    actions: ['submitOrder'],
    transitions: ['Order:draft->submitted'],
  });

  // Unbinding the remaining entries deletes tape.ontology cleanly
  applyOntologyBindings(tape, {
    unbindEntities: ['Order'],
    unbindActions: ['submitOrder'],
    unbindTransitions: ['Order:draft->submitted'],
  });
  assert.equal('ontology' in tape, false);
});

test('#106: tryConsumeOntologyFlag parses --clear-ontology and --unbind-* flags', () => {
  const args = [
    '--clear-ontology',
    '--unbind-entity', 'Invoice',
    '--bind-entity', 'Order',
    '--bind-transition', 'Order:draft->submitted',
  ];
  const opts = {};
  const requireVal = (arr, idx, flag) => {
    if (arr[idx] === undefined) throw new Error(`Missing ${flag}`);
    return arr[idx];
  };
  for (let i = 0; i < args.length; i += 1) {
    const next = tryConsumeOntologyFlag(args, i, opts, requireVal);
    assert.notEqual(next, null);
    i = next;
  }
  assert.equal(opts.clearOntology, true);
  assert.deepEqual(opts.unbindEntities, ['Invoice']);
  assert.deepEqual(opts.bindEntities, ['Order']);
  assert.deepEqual(opts.bindTransitions, ['Order:draft->submitted']);
});

test('#106: cortex tape patch CLI supports --clear-ontology + --bind-* atomic replace end-to-end', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-issue106-'));
  try {
    const tapesDir = path.join(tmpDir, '.exploratory', 'tapes');
    fs.mkdirSync(tapesDir, { recursive: true });
    const tapePath = path.join(tapesDir, 'checkout-p1.json');
    fs.writeFileSync(
      tapePath,
      JSON.stringify(
        {
          schemaVersion: '1.0.0',
          scenarioId: 'checkout-p1',
          recordedAt: '2026-12-02T00:00:00.000Z',
          title: 'Checkout flow',
          charter: 'happy-path-baseline',
          baseUrl: 'https://example.test/checkout',
          tags: ['@p1'],
          persona: { role: 'buyer', dataBuilderRef: 'UserBuilder.buyer()' },
          preconditions: [],
          networkContracts: [],
          semanticSteps: [
            {
              stepIndex: 1,
              intent: 'open checkout page',
              businessStep: 'Navigate to Checkout',
              pageRoute: '/checkout',
              componentCandidate: 'CheckoutComponent',
              action: 'goto',
              locatorContract: { strategy: 'url', value: '/checkout' },
            },
          ],
          expectedStates: [
            {
              description: 'Confirmation visible',
              businessStep: 'Verify Checkout confirmation',
              targetComponent: 'CheckoutComponent',
              targetProperty: 'confirmationBanner',
              assertionType: 'toBeVisible',
              expectedValueRef: 'true',
              afterStepIndex: 1,
            },
          ],
          ontology: {
            entities: ['StaleEntity'],
            actions: ['staleAction'],
            transitions: ['StaleEntity:a->b'],
          },
        },
        null,
        2
      ),
      'utf8'
    );

    const tapeCli = path.join(REPO_ROOT, 'scripts', 'tape-cli.mjs');
    const res = spawnSync(
      process.execPath,
      [
        tapeCli,
        'patch',
        'checkout-p1',
        '--clear-ontology',
        '--bind-entity', 'Order',
        '--bind-action', 'submitOrder',
        '--bind-transition', 'Order:draft->submitted',
        '--json',
      ],
      { cwd: tmpDir, encoding: 'utf8' }
    );
    assert.equal(res.status, 0, `stderr: ${res.stderr}\nstdout: ${res.stdout}`);

    const updated = JSON.parse(fs.readFileSync(tapePath, 'utf8'));
    assert.deepEqual(updated.ontology, {
      entities: ['Order'],
      actions: ['submitOrder'],
      transitions: ['Order:draft->submitted'],
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Issue #107: audit-solid & triage-cli defect traceability for test.fail()
// ---------------------------------------------------------------------------
test('#107: auditSkipTraceability flags untraceable test.fail() calls including conditional test.fail(cond, reason)', () => {
  const bareFail = `
test('reproduces bug', async ({ page }) => {
  test.fail();
  await expect(page.getByText('ok')).toBeVisible();
});
`;
  const condFail = `
test('webkit bug', async ({ page, browserName }) => {
  test.fail(browserName === 'webkit', 'known layout issue');
  await expect(page.getByText('ok')).toBeVisible();
});
`;
  const bareFindings = auditSkipTraceability('tests/bug.spec.ts', bareFail);
  assert.equal(bareFindings.length, 1);
  assert.match(bareFindings[0], /\[Defect Traceability\]/);
  assert.match(bareFindings[0], /test\.fail\(\.\.\.\)/);

  const condFindings = auditSkipTraceability('tests/bug.spec.ts', condFail);
  assert.equal(condFindings.length, 1);
  assert.match(condFindings[0], /test\.fail\(\.\.\.\)/);
});

test('#107: auditSkipTraceability accepts traced test.fail() calls with defect or issue reference', () => {
  const traced = `
test('reproduces bug', async ({ page }) => {
  // See defects/DEFECT-20261201-totals-mismatch.md
  test.fail();
  await expect(page.getByText('ok')).toBeVisible();
});

test('webkit bug', async ({ page, browserName }) => {
  test.fail(browserName === 'webkit', 'Tracked in #107');
  await expect(page.getByText('ok')).toBeVisible();
});
`;
  const findings = auditSkipTraceability('tests/bug.spec.ts', traced);
  assert.deepEqual(findings, []);
});

test('#107: scaffoldDefectReport includes test.fail() live probe traceability guidance', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-issue107-'));
  try {
    const created = scaffoldDefectReport({
      rootDir: tmpDir,
      title: 'Totals mismatch on invoice page',
      dateStamp: '20261202',
    });
    const content = fs.readFileSync(created.absPath, 'utf8');
    assert.match(content, /test\.fail\(\)/);
    assert.match(content, /test\.skip\(\)/);
    assert.match(content, /test\.fixme\(\)/);
    assert.match(content, /See defects\/DEFECT-20261202-totals-mismatch-on-invoice-page\.md/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Issue #108: upgrade-framework prefers SHA-verified HTTPS tarball over npx github:
// ---------------------------------------------------------------------------
test('#108: upgrade-framework main() prefers runTarballOrCloneSync directly without npx github: EALLOWGIT roundtrip', () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, 'scripts', 'upgrade-framework.mjs'), 'utf8');
  const mainStart = src.indexOf('async function main()');
  assert.ok(mainStart > 0, 'main() should exist in upgrade-framework.mjs');
  const mainBody = src.slice(mainStart);

  assert.match(mainBody, /runTarballOrCloneSync\(/, 'main() should invoke runTarballOrCloneSync directly');
  assert.doesNotMatch(mainBody, /github:\$\{repoSlug\}/, 'main() should not attempt npx github: fetch');
  assert.equal(isEallowgitError('npm error code EALLOWGIT'), true);
  assert.match(buildReleaseTarballUrl('letstrnsfrm-ai/agentic-solid-qe', 'v0.52.0'), /^https:\/\/codeload\.github\.com\//);
});
