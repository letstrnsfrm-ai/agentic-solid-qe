import { Page, Response } from '@playwright/test';
import { MutationReceipt } from '@contracts/mutation-receipt.contract';

export interface MutationMatcher {
  readonly urlPattern: string | RegExp;
  readonly method?: string;
  readonly requestBodyMatch?: string | RegExp | ((postData: string) => boolean);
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

function matchesRequestBody(
  postData: string | null,
  matcher?: string | RegExp | ((body: string) => boolean)
): boolean {
  if (!matcher) return true;
  const raw = postData ?? '';
  if (typeof matcher === 'function') return matcher(raw);
  if (matcher instanceof RegExp) return matcher.test(raw);
  return raw.includes(matcher);
}

function extractProtocolError(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const rec = body as Record<string, unknown>;
  if ('jsonrpc' in rec && rec.error && typeof rec.error === 'object') {
    const err = rec.error as Record<string, unknown>;
    const data = err.data && typeof err.data === 'object' ? (err.data as Record<string, unknown>) : null;
    const msg = data?.message ?? err.message ?? 'JSON-RPC error';
    return String(msg);
  }
  if (Array.isArray(rec.errors) && rec.errors.length > 0) {
    const first = rec.errors[0] as Record<string, unknown> | string;
    if (typeof first === 'string') return first;
    if (first && typeof first === 'object' && 'message' in first) return String(first.message);
    return 'GraphQL error';
  }
  return null;
}

export interface RpcMutationReceipt<T = Record<string, unknown>> extends MutationReceipt<T> {
  readonly protocolOk: boolean;
  readonly rpcError: string | null;
}

/**
 * Captures the correlated HTTP response triggered by a UI mutation action
 * (`Promise.all([page.waitForResponse(...), triggerFn()])`) and returns a
 * typed `RpcMutationReceipt<T>` (assignable to `MutationReceipt<T>`) with zero `expect()` calls inside `src/`.
 * Detects JSON-RPC and GraphQL protocol errors even when HTTP status is 200.
 */
export async function captureMutationReceipt<T = Record<string, unknown>>(
  page: Page,
  matcher: MutationMatcher,
  triggerFn: () => Promise<unknown>
): Promise<RpcMutationReceipt<T>> {
  const startedAt = Date.now();
  const targetMethod = matcher.method ? matcher.method.toUpperCase() : '';
  const responsePromise: Promise<Response> = page.waitForResponse(
    (res) => {
      if (targetMethod && res.request().method().toUpperCase() !== targetMethod) {
        return false;
      }
      if (!matchesUrlPattern(res.url(), matcher.urlPattern)) {
        return false;
      }
      return matchesRequestBody(res.request().postData(), matcher.requestBodyMatch);
    },
    matcher.timeoutMs ? { timeout: matcher.timeoutMs } : undefined
  );

  // Prevent unhandledRejection if triggerFn() throws (e.g. locator drift) before waitForResponse settles
  responsePromise.catch(() => undefined);
  await triggerFn();
  const response = await responsePromise;
  const latencyMs = Math.max(0, Date.now() - startedAt);

  let body: T | null = null;
  try {
    body = (await response.json()) as T;
  } catch {
    body = null;
  }

  const rpcError = extractProtocolError(body);
  const protocolOk = rpcError === null;

  return {
    status: response.status(),
    ok: response.ok() && protocolOk,
    protocolOk,
    rpcError,
    method: response.request().method().toUpperCase(),
    url: response.url(),
    body,
    latencyMs,
  };
}
