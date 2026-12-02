/**
 * Shared Non-Functional Testing (NFR) contracts (ISP & DIP).
 * Pure data interfaces consumed by collectors in src/shared/nfr/ and builders in src/data/.
 */

export type NfrSeverity = 'hard-fail' | 'warning';

export type AccessibilityImpact = 'minor' | 'moderate' | 'serious' | 'critical';

export interface AccessibilityAuditPolicy {
  readonly wcagTags: readonly string[];
  readonly blockingImpacts: readonly AccessibilityImpact[];
  readonly allowlistedRuleIds?: readonly string[];
  readonly includeSelector?: string;
  readonly excludeSelectors?: readonly string[];
  readonly allowFallbackDomScan?: boolean;
}

export interface AccessibilityViolationSummary {
  readonly id: string;
  readonly impact: AccessibilityImpact;
  readonly help: string;
  readonly helpUrl?: string;
  readonly nodesCount: number;
  readonly targets: readonly string[];
}

export interface AccessibilityAuditReport {
  readonly url: string;
  readonly engine: 'axe-core' | 'dom-fallback' | 'missing-optional-dependency';
  readonly blockingViolations: readonly AccessibilityViolationSummary[];
  readonly warnings: readonly AccessibilityViolationSummary[];
  readonly summary: string;
}

export interface PerformanceBudgetPolicy {
  readonly lcpWarnMs: number;
  readonly lcpMaxMs: number;
  readonly clsWarn: number;
  readonly clsMax: number;
  readonly ttfbWarnMs: number;
  readonly ttfbMaxMs: number;
  readonly domContentLoadedWarnMs?: number;
  readonly domContentLoadedMaxMs?: number;
  readonly loadWarnMs: number;
  readonly loadMaxMs: number;
  readonly ciTimingMultiplier: number;
  readonly maxInpMs?: number;
  readonly maxTbtMs?: number;
  readonly maxTransferBytes?: number;
  readonly maxRequests?: number;
}

export interface WebVitalsSnapshot {
  readonly url: string;
  readonly ttfbMs: number | null;
  readonly fcpMs: number | null;
  readonly lcpMs: number | null;
  readonly cls: number | null;
  readonly domContentLoadedMs: number | null;
  readonly loadEventMs: number | null;
  readonly inpMs?: number | null;
  readonly tbtMs?: number | null;
  readonly transferBytes?: number | null;
  readonly requestCount?: number | null;
}

export interface PerformanceFinding {
  readonly metric:
    | 'lcpMs' | 'cls' | 'ttfbMs' | 'domContentLoadedMs' | 'loadEventMs'
    | 'inpMs' | 'tbtMs' | 'transferBytes' | 'requestCount';
  readonly actual: number;
  readonly threshold: number;
  readonly severity: NfrSeverity;
  readonly message: string;
}

export interface PerformanceAuditReport {
  readonly url: string;
  readonly isCI: boolean;
  readonly effectiveMultiplier: number;
  readonly metrics: WebVitalsSnapshot;
  readonly hardFailures: readonly PerformanceFinding[];
  readonly softWarnings: readonly PerformanceFinding[];
  readonly summary: string;
}

export interface SecurityHygienePolicy {
  readonly requiredHeaders: readonly string[];
  readonly recommendedHeaders: readonly string[];
  readonly requireHttpOnlyOnAuthCookies: boolean;
  readonly requireSecureCookies: boolean;
  readonly checkMixedContent: boolean;
  readonly skipHttpsChecksOnLocalhost: boolean;
  readonly authCookieNamePattern: string;
  readonly checkStorageSecrets?: boolean;
  readonly checkCspStrength?: boolean;
}

export interface SecurityFinding {
  readonly category: 'header' | 'cookie' | 'mixed-content' | 'storage' | 'csp';
  readonly rule: string;
  readonly severity: NfrSeverity;
  readonly message: string;
}

export interface SecurityHygieneReport {
  readonly url: string;
  readonly isLocalhost: boolean;
  readonly headersChecked: Readonly<Record<string, string>>;
  readonly cookiesChecked: number;
  readonly hardFailures: readonly SecurityFinding[];
  readonly warnings: readonly SecurityFinding[];
  readonly summary: string;
}

export type RuntimeAnomalyKind = 'pageerror' | 'console.error' | 'http-5xx';

export interface RuntimeAnomaly {
  readonly kind: RuntimeAnomalyKind;
  readonly message: string;
  readonly url?: string;
  readonly status?: number;
  readonly timestamp: string;
}

export interface RuntimeGuardPolicy {
  readonly capturePageErrors: boolean;
  readonly captureConsoleErrors: boolean;
  readonly captureServerErrors: boolean;
  readonly ignoreUrlPatterns?: readonly string[];
  readonly ignoreMessagePatterns?: readonly string[];
  readonly maxAnomaliesPerTest?: number;
  readonly failOnRuntimeAnomalies?: boolean;
}

