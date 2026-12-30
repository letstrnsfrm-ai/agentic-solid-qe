import type { Page } from '@playwright/test';

export interface MutationResult<T = unknown> {
  status: number;
  ok: boolean;
  body: T | null;
}

/**
 * Steel-man response capture helper: attaches .catch so a timed-out waitForResponse
 * never masks an underlying locator/click error thrown by trigger().
 */
export async function waitForMutation<T = unknown>(
  page: Page,
  matcher: { urlPattern: string; method?: string },
  trigger: () => Promise<void>,
  timeoutMs = 10_000
): Promise<MutationResult<T>> {
  const responsePromise = page.waitForResponse(
    (res) => {
      const methodOk = !matcher.method || res.request().method().toUpperCase() === matcher.method.toUpperCase();
      return methodOk && res.url().includes(matcher.urlPattern);
    },
    { timeout: timeoutMs }
  );

  // Prevent unhandled rejection if trigger() throws before responsePromise is awaited.
  responsePromise.catch(() => undefined);

  await trigger();
  const res = await responsePromise;
  const raw = await res.text().catch(() => '');
  let body: T | null = null;
  try {
    body = raw ? (JSON.parse(raw) as T) : null;
  } catch {
    body = null;
  }
  return { status: res.status(), ok: res.ok(), body };
}
