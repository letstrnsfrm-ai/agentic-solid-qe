import type { StateSeederContract } from '@contracts/state-seeder.contract';
import type { AppApiClient } from '@shared/api/app-api.client';

export interface SeededStateHandle {
  readonly id: string;
  readonly source: 'api' | 'fallback';
  readonly metadata?: Record<string, unknown>;
}

/**
 * Composable Domain State Seeder (LSP — zero expect() calls).
 * Extend or compose specialized seeders (e.g., EmployeeSeeder, OrderSeeder) so specs
 * read live state or create isolated records via API instead of hardcoding volatile UI data.
 */
export class StateSeeder implements StateSeederContract<{ endpoint?: string }, SeededStateHandle> {
  constructor(private readonly api: AppApiClient) {}

  async seed(input?: { endpoint?: string }): Promise<SeededStateHandle> {
    if (input?.endpoint) {
      const res = await this.api.getJson<Record<string, unknown>>(input.endpoint);
      return {
        id: String((res.body as { id?: unknown } | null)?.id ?? 'live-state'),
        source: res.ok ? 'api' : 'fallback',
        metadata: res.body ?? undefined,
      };
    }
    return { id: `seed-${Date.now()}`, source: 'fallback' };
  }
}
