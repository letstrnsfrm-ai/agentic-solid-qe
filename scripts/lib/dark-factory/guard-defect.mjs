import fs from 'node:fs';
import path from 'node:path';

export function writeAssertionGuardDefect(rootDir, defectRef, goalId, violations = []) {
  try {
    const resolvedRoot = path.resolve(rootDir);
    const abs = path.resolve(resolvedRoot, defectRef);
    const rel = path.relative(resolvedRoot, abs);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return;
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const body = [
      `# Defect: Assertion-Preservation Guard Violation (${goalId})`,
      '',
      `- **Generated At:** ${new Date().toISOString()}`,
      `- **Category:** Assertion Guard / Possible Product Regression`,
      '',
      '## Violations',
      ...violations.map((v) => `- ${v}`),
      '',
    ].join('\n');
    fs.writeFileSync(abs, body, 'utf8');
  } catch (err) {
    console.warn(`⚠️  Failed to write defect file '${defectRef}': ${err.message}`);
  }
}
