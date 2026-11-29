import { NfrBudgetBuilder } from '@data/nfr-budget.builder';

/**
 * Wave 4 NFR & API Matrix Data Builder (DIP).
 */
export class Wave4DataBuilder {
  static a11yPolicy() {
    // Tracked app defect: defects/DEFECT-20261129-orangehrm-html-root-omits-lang-attribute-wcag-3-.md
    return NfrBudgetBuilder.wcagAAFallbackDom({
      allowlistedRuleIds: ['html-has-lang'],
    });
  }

  static publicDemoPerfPolicy() {
    return NfrBudgetBuilder.webVitalsStandard({
      lcpWarnMs: 6000,
      lcpMaxMs: 15000,
      ttfbWarnMs: 3000,
      ttfbMaxMs: 10000,
      domContentLoadedWarnMs: 6000,
      domContentLoadedMaxMs: 15000,
      loadWarnMs: 10000,
      loadMaxMs: 25000,
      clsWarn: 0.25,
      clsMax: 0.5,
    });
  }

  static securityPolicy() {
    // Tracked app defect: defects/DEFECT-20261129-orangehrm-http-responses-omit-x-frame-options-se.md
    return NfrBudgetBuilder.securityBaseline({
      requiredHeaders: ['x-content-type-options'],
      authCookieNamePattern: '(?:orangehrm|session|sess|auth|token|jwt|sid|csrf)',
    });
  }

  static apiMatrix() {
    return {
      okStatus: 200,
      adminUsername: 'Admin',
    };
  }
}
