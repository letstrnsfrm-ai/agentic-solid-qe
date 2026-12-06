import type { Locator, Page } from '@playwright/test';
import { waitForTableSettled } from './table-settle';

export interface CustomOptionOptions {
  /** Optional listbox/option selector inside a portal. Default: `[role="option"]`. */
  readonly optionSelector?: string;
  /** Maximum time to wait for portal options to render (ms). Default: 10000. */
  readonly timeoutMs?: number;
  /** Use exact text matching when locating the option. Default: false. */
  readonly exact?: boolean;
}

export interface TypeaheadOptions {
  /** Optional portal option selector. Default: `[role="option"]`. */
  readonly optionSelector?: string;
  /** Text pattern indicating async results are still loading. Default: `/searching|loading/i`. */
  readonly loadingPattern?: RegExp;
  /** Maximum time to wait for async suggestions (ms). Default: 10000. */
  readonly timeoutMs?: number;
}

export interface LiveSampleOptions {
  /** Optional loading spinner locator or selector to settle before sampling. */
  readonly spinner?: Locator | string;
  /** Optional empty-state locator or selector (e.g. "No Records Found"). */
  readonly emptyState?: Locator | string;
  /** Placeholder values to skip (e.g. "-- Select --", "N/A"). */
  readonly ignorePattern?: RegExp;
  /** Maximum time to wait for items to settle (ms). Default: 15000. */
  readonly timeoutMs?: number;
}

const DEFAULT_IGNORE_SAMPLE_RE = /^(?:--.*--|select|choose|none|n\/a|-|\s*)$/i;

/**
 * Selects an option from a non-`<select>` SPA dropdown/combobox (Radix, MUI, AntD, `.oxd-*`).
 * SRP <= 150 lines, zero `expect()`, zero `waitForTimeout()`.
 */
export async function chooseCustomOption(
  page: Page,
  trigger: Locator,
  optionText: string,
  options: CustomOptionOptions = {}
): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 10_000;
  const optSel = options.optionSelector || '[role="option"]';
  const target = String(optionText ?? '').trim();

  await trigger.first().click({ timeout: timeoutMs });
  const portalOptions = page.locator(optSel);
  await portalOptions.first().waitFor({ state: 'visible', timeout: timeoutMs });

  const matched = options.exact
    ? portalOptions.filter({ hasText: new RegExp(`^\\s*${escapeRegex(target)}\\s*$`) }).first()
    : portalOptions.filter({ hasText: target }).first();

  await matched.waitFor({ state: 'visible', timeout: timeoutMs });
  await matched.click({ timeout: timeoutMs });
  await portalOptions.first().waitFor({ state: 'hidden', timeout: Math.min(timeoutMs, 5_000) }).catch(() => {});
}

/**
 * Types a query into an async SPA autocomplete/typeahead input, waits for loading placeholders
 * to clear, and selects the matching (or first) option from the portal listbox.
 */
export async function fillTypeahead(
  page: Page,
  input: Locator,
  query: string,
  matchText?: string,
  options: TypeaheadOptions = {}
): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 10_000;
  const optSel = options.optionSelector || '[role="option"]';
  const loadingRe = options.loadingPattern ?? /searching|loading/i;

  await replaceInput(input, query);
  const portalOptions = page.locator(optSel);
  await portalOptions.first().waitFor({ state: 'visible', timeout: timeoutMs });

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const firstText = ((await portalOptions.first().textContent().catch(() => '')) ?? '').trim();
    if (firstText && !loadingRe.test(firstText)) break;
    await page.waitForFunction(() => new Promise((r) => setTimeout(r, 120)));
  }

  const desired = String(matchText ?? query).trim();
  const filtered = desired ? portalOptions.filter({ hasText: desired }).first() : portalOptions.first();
  const chosen = (await filtered.count()) > 0 ? filtered : portalOptions.first();
  await chosen.click({ timeout: timeoutMs });
}

/**
 * Clears any pre-populated or masked input value before filling, preventing SPA concatenation
 * bugs (e.g. `"2026-01-012020-01-01"`).
 */
export async function replaceInput(input: Locator, value: string): Promise<void> {
  const target = input.first();
  const nextVal = String(value ?? '');
  await target.click();
  await target.fill('');
  const remaining = await target.inputValue().catch(() => '');
  if (remaining.length > 0) {
    await target.press('ControlOrMeta+a');
    await target.press('Backspace');
  }
  await target.fill(nextVal);
}

/**
 * Samples a non-placeholder live value from a settled SPA table, list, or option set.
 * Returns `null` when the live dataset is genuinely empty so specs can emit an explicit
 * `@guard-reason:` runtime skip instead of failing on stale hardcoded filter values.
 */
export async function sampleLiveValue(
  page: Page,
  items: Locator,
  options: LiveSampleOptions = {}
): Promise<string | null> {
  const ignoreRe = options.ignorePattern ?? DEFAULT_IGNORE_SAMPLE_RE;
  const count = await waitForTableSettled(page, items, {
    spinner: options.spinner,
    emptyState: options.emptyState,
    timeoutMs: options.timeoutMs,
  });
  if (count === 0) return null;

  const limit = Math.min(count, 25);
  for (let i = 0; i < limit; i++) {
    const raw = ((await items.nth(i).textContent().catch(() => '')) ?? '').trim();
    if (raw && !ignoreRe.test(raw)) return raw;
  }
  return null;
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
