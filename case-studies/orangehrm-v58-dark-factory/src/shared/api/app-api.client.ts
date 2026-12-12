import type { APIRequestContext } from '@playwright/test';
import type { ApiClientContract, ApiResponseEnvelope } from '@contracts/api-client.contract';

/**
 * Reusable Typed Backend API Client (SRP: zero expect() calls).
 * Prefer reading live persona/entity state or seeding isolated records via API
 * rather than hardcoding shared UI names in specs.
 */
export class AppApiClient implements ApiClientContract {
  readonly baseUrl: string;

  constructor(
    readonly request: APIRequestContext,
    baseUrl = process.env.BASE_URL ?? ''
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async getJson<TBody = unknown>(endpoint: string): Promise<ApiResponseEnvelope<TBody>> {
    const response = await this.request.get(this.resolveUrl(endpoint));
    const body = (await response.json().catch(() => null)) as TBody;
    return { status: response.status(), ok: response.ok(), headers: response.headers(), body };
  }

  async postJson<TBody = unknown>(
    endpoint: string,
    data: unknown
  ): Promise<ApiResponseEnvelope<TBody>> {
    const response = await this.request.post(this.resolveUrl(endpoint), { data });
    const body = (await response.json().catch(() => null)) as TBody;
    return { status: response.status(), ok: response.ok(), headers: response.headers(), body };
  }

  async deleteJson<TBody = unknown>(endpoint: string): Promise<ApiResponseEnvelope<TBody>> {
    const response = await this.request.delete(this.resolveUrl(endpoint));
    const body = (await response.json().catch(() => null)) as TBody;
    return { status: response.status(), ok: response.ok(), headers: response.headers(), body };
  }

  private resolveUrl(endpoint: string): string {
    if (/^https?:\/\//i.test(endpoint)) return endpoint;
    const normalized = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    return this.baseUrl ? `${this.baseUrl}${normalized}` : normalized;
  }
}
