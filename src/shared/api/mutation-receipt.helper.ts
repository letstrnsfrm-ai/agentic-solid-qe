import { Page, Response } from '@playwright/test';
import { MutationReceipt } from '@contracts/mutation-receipt.contract';

export interface MutationMatcher {
  readonly urlPattern: string | RegExp;
  readonly method?: string;
  readonly timeoutMs?: number;
}

function matchesUrlPattern(url: string, pattern: string | RegExp): boolean {
  if (pattern instanceof RegExp) return pattern.test(url);
  const raw = String(pattern || '').trim();
  if (!raw) return true;
  if (raw.includes('*')) {
    const escaped = raw
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*');
    return new RegExp(escaped).test(url);
  }
  return url.includes(raw);
}

/**
 * Captures the correlated HTTP response triggered by a UI mutation action
 * (`Promise.all([page.waitForResponse(...), triggerFn()])`) and returns a
 * typed `MutationReceipt<T>` with zero `expect()` calls inside `src/`.
 */
export async function captureMutationReceipt<T = Record<string, unknown>>(
  page: Page,
  matcher: MutationMatcher,
  triggerFn: () => Promise<unknown>
): Promise<MutationReceipt<T>> {
  const startedAt = Date.now();
  const targetMethod = matcher.method ? matcher.method.toUpperCase() : '';
  const responsePromise: Promise<Response> = page.waitForResponse(
    (res) => {
      if (targetMethod && res.request().method().toUpperCase() !== targetMethod) {
        return false;
      }
      return matchesUrlPattern(res.url(), matcher.urlPattern);
    },
    matcher.timeoutMs ? { timeout: matcher.timeoutMs } : undefined
  );

  const [response] = await Promise.all([responsePromise, triggerFn()]);
  const latencyMs = Math.max(0, Date.now() - startedAt);

  let body: T | null = null;
  try {
    body = (await response.json()) as T;
  } catch {
    body = null;
  }

  return {
    status: response.status(),
    ok: response.ok(),
    method: response.request().method().toUpperCase(),
    url: response.url(),
    body,
    latencyMs,
  };
}
