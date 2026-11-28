/**
 * Unique-value helpers for the shared OrangeHRM demo. Every created record
 * (employee, candidate, vacancy, ...) gets a unique suffix so parallel and
 * repeated runs never collide with each other or with other people's data.
 */
export function uniqueSuffix(): string {
  const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(2, 12);
  const rand = Math.floor(Math.random() * 900 + 100);
  return `${stamp}${rand}`;
}

export function uniqueName(prefix: string): string {
  return `${prefix}${uniqueSuffix()}`;
}
