import type {
  AccessibilityAuditPolicy,
  LayoutAuditPolicy,
  PerformanceBudgetPolicy,
  RuntimeGuardPolicy,
  SecurityHygienePolicy,
} from '@shared/nfr';

/**
 * Typed NFR Budget & Policy Data Builder (SRP — zero magic thresholds in specs).
 * Provides tiered severity and CI-aware defaults for @a11y, @perf, @security, @layout, and runtime telemetry.
 */
export class NfrBudgetBuilder {
  static wcagAA(overrides: Partial<AccessibilityAuditPolicy> = {}): AccessibilityAuditPolicy {
    return {
      wcagTags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
      blockingImpacts: ['critical', 'serious'],
      allowlistedRuleIds: [],
      allowFallbackDomScan: false,
      ...overrides,
    };
  }

  static wcagAAFallbackDom(overrides: Partial<AccessibilityAuditPolicy> = {}): AccessibilityAuditPolicy {
    return NfrBudgetBuilder.wcagAA({ allowFallbackDomScan: true, ...overrides });
  }

  static webVitalsStandard(overrides: Partial<PerformanceBudgetPolicy> = {}): PerformanceBudgetPolicy {
    return {
      lcpWarnMs: 2500,
      lcpMaxMs: 4000,
      clsWarn: 0.1,
      clsMax: 0.25,
      ttfbWarnMs: 800,
      ttfbMaxMs: 1800,
      domContentLoadedWarnMs: 2000,
      domContentLoadedMaxMs: 5000,
      loadWarnMs: 4000,
      loadMaxMs: 8000,
      ciTimingMultiplier: 1.5,
      maxInpMs: 200,
      maxTbtMs: 300,
      maxTransferBytes: 5 * 1024 * 1024,
      maxRequests: 100,
      ...overrides,
    };
  }

  static webVitals(overrides: Partial<PerformanceBudgetPolicy> = {}): PerformanceBudgetPolicy {
    return NfrBudgetBuilder.webVitalsStandard(overrides);
  }

  static securityBaseline(overrides: Partial<SecurityHygienePolicy> = {}): SecurityHygienePolicy {
    return {
      requiredHeaders: ['x-content-type-options', 'x-frame-options'],
      recommendedHeaders: ['content-security-policy', 'referrer-policy', 'strict-transport-security'],
      requireHttpOnlyOnAuthCookies: true,
      requireSecureCookies: true,
      checkMixedContent: true,
      skipHttpsChecksOnLocalhost: true,
      authCookieNamePattern: '(?:session|sess|auth|token|jwt|sid|csrf)',
      checkStorageSecrets: true,
      checkCspStrength: true,
      ...overrides,
    };
  }

  static securityHygiene(overrides: Partial<SecurityHygienePolicy> = {}): SecurityHygienePolicy {
    return NfrBudgetBuilder.securityBaseline(overrides);
  }

  /**
   * Security preset for static/client-side SPAs (e.g., Swag Labs demo) that cannot set
   * server HTTP security headers or HttpOnly/Secure cookies. Moves required headers into
   * recommended warnings while keeping mixed-content and browser-storage secret checks strict.
   */
  static securityStaticSpa(overrides: Partial<SecurityHygienePolicy> = {}): SecurityHygienePolicy {
    const base = NfrBudgetBuilder.securityBaseline();
    return NfrBudgetBuilder.securityBaseline({
      requiredHeaders: [],
      recommendedHeaders: [...base.requiredHeaders, ...base.recommendedHeaders],
      requireHttpOnlyOnAuthCookies: false,
      requireSecureCookies: false,
      ...overrides,
    });
  }

  static layout(overrides: Partial<LayoutAuditPolicy> = {}): LayoutAuditPolicy {
    return {
      checkHorizontalOverflow: true,
      maxOverflowPx: 0,
      checkBrokenImages: true,
      allowBrokenImagePatterns: [],
      ...overrides,
    };
  }

  static runtimeGuard(overrides: Partial<RuntimeGuardPolicy> = {}): RuntimeGuardPolicy {
    return {
      capturePageErrors: true,
      captureConsoleErrors: true,
      captureServerErrors: true,
      ignoreUrlPatterns: [],
      ignoreMessagePatterns: [],
      maxAnomaliesPerTest: 50,
      ...overrides,
    };
  }
}
