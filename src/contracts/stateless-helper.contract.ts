/**
 * Liskov Substitution Contract (LSP) for stateless / rootless UI component helpers
 * (e.g., DropdownHelper, SelectDropdownHelper) that operate on a caller-supplied Locator
 * rather than owning a single fixed `root` container.
 *
 * Guardrails (enforced by npm run audit:solid):
 *   - <= 150 lines per helper (SRP)
 *   - Zero expect() calls inside src/components/ or src/shared/components/
 */
export interface StatelessHelperContract {
  readonly stateless: true;
}
