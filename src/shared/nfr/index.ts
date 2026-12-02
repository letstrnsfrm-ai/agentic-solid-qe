export { AccessibilityCollector } from './accessibility.collector';
export { collectFallbackDomViolations } from './accessibility.fallback';
export type { FallbackA11yFinding, FallbackDomScanOptions } from './accessibility.fallback';
export { PerformanceCollector } from './performance.collector';
export { SecurityHygieneCollector } from './security.collector';
export { auditCspStrength, auditStorageEntries } from './security.helpers';
export type { StorageEntry } from './security.helpers';
export { LayoutCollector } from './layout.collector';
export type {
  BrokenImageInfo,
  LayoutAuditPolicy,
  LayoutAuditReport,
  LayoutFinding,
  LayoutSnapshot,
} from './layout.collector';
export { attachRuntimeGuard, isStrictRuntimeGuardEnabled } from './runtime-guard';
export type { RuntimeGuardHandle, RuntimeGuardOptions } from './runtime-guard';
export type {
  AccessibilityAuditPolicy,
  AccessibilityAuditReport,
  AccessibilityImpact,
  AccessibilityViolationSummary,
  NfrSeverity,
  PerformanceAuditReport,
  PerformanceBudgetPolicy,
  PerformanceFinding,
  RuntimeAnomaly,
  RuntimeAnomalyKind,
  RuntimeGuardPolicy,
  SecurityFinding,
  SecurityHygienePolicy,
  SecurityHygieneReport,
  WebVitalsSnapshot,
} from './nfr.types';
