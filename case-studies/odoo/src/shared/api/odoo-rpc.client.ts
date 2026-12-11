export interface OdooRpcResponse<T = unknown> {
  readonly status: number;
  readonly ok: boolean;
  readonly protocolOk: boolean;
  readonly rpcError: string | null;
  readonly rpcErrorType: string | null;
  readonly result: T | null;
}

export interface OdooAuthResult {
  readonly uid: number;
  readonly username: string;
  readonly name: string;
  readonly cookie: string;
}

/**
 * Typed Odoo 18 JSON-RPC Client (`src/shared/api/odoo-rpc.client.ts`).
 * Zero `expect()` calls — returns typed `OdooRpcResponse<T>` with HTTP-200
 * protocol error extraction (`AccessError`, `UserError`, `ValidationError`).
 */
export class OdooRpcClient {
  private cookie = '';
  private uid = 0;
  private readonly baseUrl: string;
  private readonly db: string;

  constructor(baseUrl?: string, db?: string) {
    this.baseUrl = (baseUrl || process.env.BASE_URL || 'http://localhost:8069').replace(/\/+$/, '');
    this.db = db || process.env.ODOO_DB || 'odoo_qe';
  }

  get currentUid(): number {
    return this.uid;
  }

  async authenticate(login: string, password: string): Promise<OdooAuthResult> {
    const res = await fetch(`${this.baseUrl}/web/session/authenticate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', params: { db: this.db, login, password } }),
    });
    const setCookie = res.headers.get('set-cookie') || '';
    const sid = setCookie.split(';')[0] || '';
    const json = (await res.json()) as {
      result?: { uid?: number | false; username?: string; name?: string };
      error?: { message?: string; data?: { message?: string } };
    };
    if (json.error || !json.result?.uid) {
      throw new Error(json.error?.data?.message || json.error?.message || `Odoo auth failed for ${login}`);
    }
    this.cookie = sid;
    this.uid = Number(json.result.uid);
    return {
      uid: this.uid,
      username: String(json.result.username || login),
      name: String(json.result.name || login),
      cookie: sid,
    };
  }

  async getSessionInfo(overrideCookie?: string): Promise<OdooRpcResponse<Record<string, unknown>>> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const ck = overrideCookie !== undefined ? overrideCookie : this.cookie;
    if (ck) headers.Cookie = ck;
    const res = await fetch(`${this.baseUrl}/web/session/get_session_info`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', params: {} }),
    });
    return this.parseRpcResponse<Record<string, unknown>>(res);
  }

  async safeCallKw<T = unknown>(
    model: string,
    method: string,
    args: unknown[] = [],
    kwargs: Record<string, unknown> = {},
    overrideCookie?: string
  ): Promise<OdooRpcResponse<T>> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const ck = overrideCookie !== undefined ? overrideCookie : this.cookie;
    if (ck) headers.Cookie = ck;
    const res = await fetch(`${this.baseUrl}/web/dataset/call_kw/${model}/${method}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        method: 'call',
        params: { model, method, args, kwargs },
      }),
    });
    return this.parseRpcResponse<T>(res);
  }

  async callKw<T = unknown>(
    model: string,
    method: string,
    args: unknown[] = [],
    kwargs: Record<string, unknown> = {}
  ): Promise<T> {
    const out = await this.safeCallKw<T>(model, method, args, kwargs);
    if (!out.ok || !out.protocolOk) {
      throw new Error(`Odoo RPC ${model}.${method} failed: ${out.rpcError || `HTTP ${out.status}`}`);
    }
    return out.result as T;
  }

  async create(model: string, values: Record<string, unknown>): Promise<number> {
    return this.callKw<number>(model, 'create', [values]);
  }

  async searchRead<T = Record<string, unknown>>(
    model: string,
    domain: unknown[] = [],
    fields: string[] = ['id', 'name'],
    limit = 50
  ): Promise<T[]> {
    return this.callKw<T[]>(model, 'search_read', [domain], { fields, limit });
  }

  async write(model: string, ids: number[], values: Record<string, unknown>): Promise<boolean> {
    return this.callKw<boolean>(model, 'write', [ids, values]);
  }

  async unlink(model: string, ids: number[]): Promise<boolean> {
    if (ids.length === 0) return true;
    return this.callKw<boolean>(model, 'unlink', [ids]);
  }

  async safeCleanup(model: string, ids: number[]): Promise<void> {
    if (ids.length === 0) return;
    await this.safeCallKw(model, 'unlink', [ids]).catch(() => undefined);
  }

  private async parseRpcResponse<T>(res: Response): Promise<OdooRpcResponse<T>> {
    let json: {
      result?: T;
      error?: { message?: string; data?: { name?: string; message?: string } };
    } = {};
    try {
      json = (await res.json()) as typeof json;
    } catch {
      /* non-json body */
    }
    const rpcError = json.error ? String(json.error.data?.message || json.error.message || 'JSON-RPC error') : null;
    const rpcErrorType = json.error?.data?.name ? String(json.error.data.name) : null;
    const protocolOk = rpcError === null;
    return {
      status: res.status,
      ok: res.ok && protocolOk,
      protocolOk,
      rpcError,
      rpcErrorType,
      result: protocolOk ? (json.result ?? null) : null,
    };
  }
}
