export { AccessibilityCollector } from './accessibility.collector';
export { PerformanceCollector } from './performance.collector';
export { SecurityHygieneCollector } from './security.collector';
export { attachRuntimeGuard } from './runtime-guard';
export type { RuntimeGuardHandle } from './runtime-guard';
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
