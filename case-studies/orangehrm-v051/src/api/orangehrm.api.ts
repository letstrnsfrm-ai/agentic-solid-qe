import type { APIRequestContext } from '@playwright/test';
import type { ApiClientContract, ApiResponseEnvelope } from '@contracts/api-client.contract';

export interface OrangeHrmListEnvelope<T> {
  readonly data: T[];
  readonly meta?: { readonly total?: number };
}

export interface OrangeHrmItemEnvelope<T> {
  readonly data: T;
}

export interface PimEmployeeRecord {
  readonly empNumber: number;
  readonly employeeId: string;
  readonly firstName: string;
  readonly middleName?: string;
  readonly lastName: string;
}

export interface CreateEmployeePayload {
  readonly firstName: string;
  readonly middleName?: string;
  readonly lastName: string;
  readonly employeeId: string;
}

/**
 * Typed OrangeHRM REST API v2 Client (SRP & LSP: implements ApiClientContract, zero expect()).
 */
export class OrangeHrmApiClient implements ApiClientContract {
  readonly baseUrl: string;

  constructor(
    readonly request: APIRequestContext,
    baseUrl = process.env.BASE_URL ?? 'https://opensource-demo.orangehrmlive.com'
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async getJson<TBody = unknown>(endpoint: string): Promise<ApiResponseEnvelope<TBody>> {
    const response = await this.request.get(this.resolveUrl(endpoint));
    const body = (await response.json().catch(() => null)) as TBody;
    return { status: response.status(), ok: response.ok(), headers: response.headers(), body };
  }

  async postJson<TBody = unknown>(endpoint: string, data: unknown): Promise<ApiResponseEnvelope<TBody>> {
    const response = await this.request.post(this.resolveUrl(endpoint), { data });
    const body = (await response.json().catch(() => null)) as TBody;
    return { status: response.status(), ok: response.ok(), headers: response.headers(), body };
  }

  async deleteJson<TBody = unknown>(endpoint: string, data: unknown): Promise<ApiResponseEnvelope<TBody>> {
    const response = await this.request.delete(this.resolveUrl(endpoint), { data });
    const body = (await response.json().catch(() => null)) as TBody;
    return { status: response.status(), ok: response.ok(), headers: response.headers(), body };
  }

  async getDashboardShortcuts(): Promise<ApiResponseEnvelope<OrangeHrmItemEnvelope<Record<string, boolean>>>> {
    return this.getJson('/web/index.php/api/v2/dashboard/shortcuts');
  }

  async listEmployees(limit = 10): Promise<ApiResponseEnvelope<OrangeHrmListEnvelope<PimEmployeeRecord>>> {
    return this.getJson(`/web/index.php/api/v2/pim/employees?limit=${limit}&offset=0`);
  }

  async createEmployee(payload: CreateEmployeePayload): Promise<ApiResponseEnvelope<OrangeHrmItemEnvelope<PimEmployeeRecord>>> {
    return this.postJson('/web/index.php/api/v2/pim/employees', {
      firstName: payload.firstName,
      middleName: payload.middleName ?? '',
      lastName: payload.lastName,
      employeeId: payload.employeeId,
    });
  }

  async deleteEmployees(empNumbers: number[]): Promise<ApiResponseEnvelope<unknown>> {
    return this.deleteJson('/web/index.php/api/v2/pim/employees', { ids: empNumbers });
  }

  async listUsers(limit = 10): Promise<ApiResponseEnvelope<OrangeHrmListEnvelope<{ id: number; userName: string }>>> {
    return this.getJson(`/web/index.php/api/v2/admin/users?limit=${limit}&offset=0`);
  }

  async listJobTitles(limit = 10): Promise<ApiResponseEnvelope<OrangeHrmListEnvelope<{ id: number; title: string }>>> {
    return this.getJson(`/web/index.php/api/v2/admin/job-titles?limit=${limit}&offset=0`);
  }

  async listEmploymentStatuses(): Promise<ApiResponseEnvelope<OrangeHrmListEnvelope<{ id: number; name: string }>>> {
    return this.getJson('/web/index.php/api/v2/admin/employment-statuses?limit=20&offset=0');
  }

  async listLeaveTypes(): Promise<ApiResponseEnvelope<OrangeHrmListEnvelope<{ id: number; name: string }>>> {
    return this.getJson('/web/index.php/api/v2/leave/leave-types?limit=20&offset=0');
  }

  async listVacancies(limit = 10): Promise<ApiResponseEnvelope<OrangeHrmListEnvelope<{ id: number; name: string }>>> {
    return this.getJson(`/web/index.php/api/v2/recruitment/vacancies?limit=${limit}&offset=0`);
  }

  async getBuzzFeed(limit = 5): Promise<ApiResponseEnvelope<OrangeHrmListEnvelope<{ id: number }>>> {
    return this.getJson(`/web/index.php/api/v2/buzz/feed?limit=${limit}&offset=0&sortOrder=DESC&sortField=share.createdAtUtc`);
  }

  private resolveUrl(endpoint: string): string {
    if (/^https?:\/\//i.test(endpoint)) return endpoint;
    const normalized = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    return this.baseUrl ? `${this.baseUrl}${normalized}` : normalized;
  }
}
