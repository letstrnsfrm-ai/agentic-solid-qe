import type { Page } from '@playwright/test';
import type {
  PerformanceAuditReport,
  PerformanceBudgetPolicy,
  PerformanceFinding,
  WebVitalsSnapshot,
} from './nfr.types';

const IS_CI = Boolean(process.env.CI || process.env.TF_BUILD);

/**
 * Pure Frontend Performance & Core Web Vitals Collector (SRP — zero dependencies, zero expect()).
 * Captures Navigation Timing, FCP, LCP, CLS (buffered observer), INP, TBT, and resource budgets.
 */
export class PerformanceCollector {
  async capture(page: Page): Promise<WebVitalsSnapshot> {
    const url = page.url();
    const raw = await page.evaluate(async () => {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      const paints = performance.getEntriesByType('paint');
      const fcpEntry = paints.find((p) => p.name === 'first-contentful-paint');
      const lcpEntries = performance.getEntriesByType('largest-contentful-paint');
      const shiftEntries = performance.getEntriesByType('layout-shift') as Array<
        PerformanceEntry & { value?: number; hadRecentInput?: boolean }
      >;

      const observeBuffered = <T extends PerformanceEntry>(
        type: string,
        extra?: Record<string, unknown>
      ): Promise<T[]> => {
        if (typeof PerformanceObserver === 'undefined') return Promise.resolve([]);
        return new Promise<T[]>((resolve) => {
          const collected: T[] = [];
          let settled = false;
          const finish = () => { if (!settled) { settled = true; resolve(collected); } };
          try {
            const obs = new PerformanceObserver((list) => { collected.push(...(list.getEntries() as T[])); });
            obs.observe({ type, buffered: true, ...(extra ?? {}) } as PerformanceObserverInit);
            setTimeout(() => { obs.disconnect(); finish(); }, 50);
          } catch { finish(); }
        });
      };

      const hasObserver = typeof PerformanceObserver !== 'undefined';
      const [lcpObs, shiftObs, longTaskObs, eventObs] = await Promise.all([
        lcpEntries.length === 0 ? observeBuffered<PerformanceEntry>('largest-contentful-paint') : Promise.resolve([]),
        shiftEntries.length === 0
          ? observeBuffered<PerformanceEntry & { value?: number; hadRecentInput?: boolean }>('layout-shift')
          : Promise.resolve([]),
        observeBuffered<PerformanceEntry>('longtask'),
        observeBuffered<PerformanceEntry & { interactionId?: number }>('event', { durationThreshold: 16 }),
      ]);

      const allLcp = lcpEntries.length > 0 ? lcpEntries : lcpObs;
      const lcpMs = allLcp.length > 0 ? allLcp[allLcp.length - 1].startTime : null;
      const allShifts = shiftEntries.length > 0 ? shiftEntries : shiftObs;
      const cls = allShifts.reduce((sum, e) => (e.hadRecentInput ? sum : sum + (e.value ?? 0)), 0);
      const tbtMs = hasObserver
        ? longTaskObs.reduce((sum, e) => sum + Math.max(0, (e.duration ?? 0) - 50), 0)
        : null;
      const interactions = eventObs.filter((e) => typeof e.interactionId === 'number' && e.interactionId > 0);
      const inpMs = interactions.length > 0 ? Math.max(...interactions.map((e) => e.duration ?? 0)) : null;

      const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      const requestCount = resources.length;
      const transferBytes = resources.reduce((sum, r) => {
        const transfer = typeof r.transferSize === 'number' && r.transferSize > 0 ? r.transferSize : 0;
        const encoded = typeof r.encodedBodySize === 'number' && r.encodedBodySize > 0 ? r.encodedBodySize : 0;
        return sum + (transfer || encoded);
      }, 0);

      const round = (n: number | null | undefined): number | null =>
        typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.round(n * 1000) / 1000 : null;

      return {
        ttfbMs: nav ? round(nav.responseStart - nav.requestStart) : null,
        fcpMs: fcpEntry ? round(fcpEntry.startTime) : null,
        lcpMs: round(lcpMs),
        cls: round(cls),
        domContentLoadedMs: nav ? round(nav.domContentLoadedEventEnd) : null,
        loadEventMs: nav && nav.loadEventEnd > 0 ? round(nav.loadEventEnd) : null,
        inpMs: round(inpMs),
        tbtMs: round(tbtMs),
        transferBytes,
        requestCount,
      };
    });

    return { url, ...raw };
  }

  evaluate(snapshot: WebVitalsSnapshot, policy: PerformanceBudgetPolicy, isCI = IS_CI): PerformanceAuditReport {
    const mult = isCI ? Math.max(1, policy.ciTimingMultiplier) : 1;
    const hardFailures: PerformanceFinding[] = [];
    const softWarnings: PerformanceFinding[] = [];

    const checkMetric = (
      metric: PerformanceFinding['metric'],
      actual: number | null | undefined,
      warnThreshold: number | undefined,
      maxThreshold: number | undefined,
      applyMultiplier: boolean
    ) => {
      if (actual === null || actual === undefined) return;
      const effMax = maxThreshold !== undefined ? Math.round(maxThreshold * (applyMultiplier ? mult : 1) * 1000) / 1000 : undefined;
      const effWarn = warnThreshold !== undefined ? Math.round(warnThreshold * (applyMultiplier ? mult : 1) * 1000) / 1000 : undefined;
      if (effMax !== undefined && actual > effMax) {
        hardFailures.push({
          metric, actual, threshold: effMax, severity: 'hard-fail',
          message: `${metric}=${actual} exceeded hard ceiling ${effMax}${isCI && applyMultiplier ? ` (${mult}x CI)` : ''}`,
        });
      } else if (effWarn !== undefined && actual > effWarn) {
        softWarnings.push({
          metric, actual, threshold: effWarn, severity: 'warning',
          message: `${metric}=${actual} exceeded soft target ${effWarn}${isCI && applyMultiplier ? ` (${mult}x CI)` : ''}`,
        });
      }
    };

    checkMetric('lcpMs', snapshot.lcpMs, policy.lcpWarnMs, policy.lcpMaxMs, true);
    checkMetric('cls', snapshot.cls, policy.clsWarn, policy.clsMax, false);
    checkMetric('ttfbMs', snapshot.ttfbMs, policy.ttfbWarnMs, policy.ttfbMaxMs, true);
    checkMetric('domContentLoadedMs', snapshot.domContentLoadedMs, policy.domContentLoadedWarnMs, policy.domContentLoadedMaxMs, true);
    checkMetric('loadEventMs', snapshot.loadEventMs, policy.loadWarnMs, policy.loadMaxMs, true);
    checkMetric('inpMs', snapshot.inpMs, undefined, policy.maxInpMs, true);
    checkMetric('tbtMs', snapshot.tbtMs, undefined, policy.maxTbtMs, true);
    checkMetric('transferBytes', snapshot.transferBytes, undefined, policy.maxTransferBytes, false);
    checkMetric('requestCount', snapshot.requestCount, undefined, policy.maxRequests, false);

    const summary =
      hardFailures.length === 0 && softWarnings.length === 0
        ? `[perf] All budgets met (LCP=${snapshot.lcpMs ?? 'n/a'}ms, CLS=${snapshot.cls ?? 'n/a'}, TTFB=${snapshot.ttfbMs ?? 'n/a'}ms).`
        : `[perf] ${hardFailures.length} hard failure(s), ${softWarnings.length} warning(s): ${[...hardFailures, ...softWarnings]
            .map((f) => f.message)
            .join('; ')}`;

    return { url: snapshot.url, isCI, effectiveMultiplier: mult, metrics: snapshot, hardFailures, softWarnings, summary };
  }

  async audit(page: Page, policy: PerformanceBudgetPolicy): Promise<PerformanceAuditReport> {
    return this.evaluate(await this.capture(page), policy);
  }
}
