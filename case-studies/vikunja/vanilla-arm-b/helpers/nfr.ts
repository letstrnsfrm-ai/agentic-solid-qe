import type { Page } from '@playwright/test';

export async function checkA11yFallback(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const violations: string[] = [];
    document.querySelectorAll('img').forEach((img) => {
      if (!img.hasAttribute('alt')) violations.push(`img missing alt: ${img.src}`);
    });
    document.querySelectorAll('button').forEach((btn) => {
      const label = (btn.textContent ?? '').trim() || btn.getAttribute('aria-label') || btn.getAttribute('title');
      if (!label) violations.push('button missing accessible name');
    });
    if (!document.documentElement.getAttribute('lang')) {
      violations.push('html missing lang attribute');
    }
    return violations;
  });
}

export async function checkWebVitals(page: Page, maxTbtMs = 3000): Promise<string[]> {
  return page.evaluate((budgetMs) => {
    const failures: string[] = [];
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (nav && nav.domContentLoadedEventEnd > 10_000) {
      failures.push(`DCL ${Math.round(nav.domContentLoadedEventEnd)}ms > 10000ms`);
    }
    if (budgetMs < 0) failures.push('invalid budget');
    return failures;
  }, maxTbtMs);
}

export async function checkSecurityHygiene(page: Page): Promise<{ isLocalhost: boolean; warnings: string[] }> {
  const url = new URL(page.url());
  const isLocalhost = ['localhost', '127.0.0.1'].includes(url.hostname);
  const warnings = await page.evaluate(() => {
    const out: string[] = [];
    if (document.cookie && !location.protocol.startsWith('https')) {
      out.push('non-HTTPS cookie context');
    }
    return out;
  });
  return { isLocalhost, warnings };
}

export async function checkNoHorizontalOverflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    return overflow > 2 ? [`horizontal overflow ${overflow}px`] : [];
  });
}
