import type { StateSeederContract } from '@contracts/state-seeder.contract';
import type { AppApiClient } from '@shared/api/app-api.client';

export interface SeededStateInput {
  readonly endpoint?: string;
  readonly payload?: Record<string, unknown>;
  readonly teardownEndpoint?: string;
}

export interface SeededStateHandle {
  readonly id: string;
  readonly source: 'api' | 'fallback';
  readonly teardownEndpoint?: string;
  readonly metadata?: Record<string, unknown>;
}

/**
 * Composable Domain State Seeder (LSP — zero expect() calls).
 * Extend or compose specialized seeders (e.g., EmployeeSeeder, OrderSeeder) so specs
 * seed isolated records via API and automatically tear them down in fixture teardown.
 */
export class StateSeeder implements StateSeederContract<SeededStateInput, SeededStateHandle> {
  private readonly seededHandles: SeededStateHandle[] = [];

  constructor(private readonly api: AppApiClient) {}

  async seed(input?: SeededStateInput): Promise<SeededStateHandle> {
    if (input?.endpoint) {
      const res = input.payload
        ? await this.api.postJson<Record<string, unknown>>(input.endpoint, input.payload)
        : await this.api.getJson<Record<string, unknown>>(input.endpoint);
      const id = String((res.body as { id?: unknown } | null)?.id ?? 'live-state');
      const handle: SeededStateHandle = {
        id,
        source: res.ok ? 'api' : 'fallback',
        teardownEndpoint: input.teardownEndpoint?.replace(':id', encodeURIComponent(id)),
        metadata: res.body ?? undefined,
      };
      if (handle.teardownEndpoint) this.seededHandles.push(handle);
      return handle;
    }
    return { id: `seed-${Date.now()}`, source: 'fallback' };
  }

  async teardown(handle: SeededStateHandle): Promise<void> {
    if (!handle.teardownEndpoint) return;
    await this.api.deleteJson(handle.teardownEndpoint);
  }

  // --- Live-read sampling (shared demo: read current values, never assume) ---

  async listEmployees(limit = 100): Promise<LiveEmployee[]> {
    const res = await this.api.getJson<ApiList<LiveEmployee>>(
      `/web/index.php/api/v2/pim/employees?limit=${limit}&offset=0`,
    );
    return res.body?.data ?? [];
  }

  async listDirectoryEmployees(limit = 100): Promise<LiveEmployee[]> {
    const res = await this.api.getJson<ApiList<LiveEmployee>>(
      `/web/index.php/api/v2/directory/employees?limit=${limit}&offset=0`,
    );
    return res.body?.data ?? [];
  }

  async listCandidates(limit = 100): Promise<LiveCandidate[]> {
    const res = await this.api.getJson<ApiList<LiveCandidate>>(
      `/web/index.php/api/v2/recruitment/candidates?limit=${limit}&offset=0`,
    );
    return res.body?.data ?? [];
  }

  /** First employee with a plain alphabetic name (demo page 1 is junk data). */
  async sampleNamedEmployee(): Promise<LiveEmployee | null> {
    const all = await this.listEmployees();
    return (
      all.find((e) => /^[A-Za-z]{2,}$/.test(e.firstName) && /^[A-Za-z]{2,}$/.test(e.lastName)) ?? null
    );
  }

  /** A live system username for Admin search (demo users churn). */
  async sampleUsername(): Promise<string | null> {
    const res = await this.api.getJson<ApiList<{ userName?: string }>>(
      '/web/index.php/api/v2/admin/users?limit=10&offset=0',
    );
    return res.body?.data?.find((u) => u.userName)?.userName ?? null;
  }

  async teardownAll(): Promise<void> {
    while (this.seededHandles.length > 0) {
      const handle = this.seededHandles.pop();
      if (handle) await this.teardown(handle);
    }
  }
}

export interface LiveEmployee {
  readonly empNumber: number;
  readonly firstName: string;
  readonly middleName: string;
  readonly lastName: string;
  readonly employeeId: string;
  readonly jobTitle?: { title?: string | null } | null;
  readonly employmentStatus?: { name?: string | null } | null;
  readonly location?: { name?: string | null } | null;
}

export interface LiveCandidate {
  readonly id: number;
  readonly firstName: string;
  readonly middleName: string;
  readonly lastName: string;
  readonly vacancy?: { name?: string | null } | null;
  readonly status?: { label?: string | null } | null;
  readonly hiringManager?: { firstName?: string; lastName?: string } | null;
}

interface ApiList<T> {
  readonly data?: T[];
}
