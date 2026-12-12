import crypto from 'node:crypto';

/**
 * Generates a collision-free suffix for parallel and repeated test runs.
 * Use inside Data Builders (e.g. EmployeeBuilder, UserBuilder) so records never collide.
 */
export function uniqueSuffix(prefix = ''): string {
  const ts = Date.now().toString(36).slice(-5);
  const rand = crypto.randomBytes(2).toString('hex');
  return prefix ? `${prefix}-${ts}${rand}` : `${ts}${rand}`;
}
