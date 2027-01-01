export class ApiError extends Error {
  constructor(
    public status: number,
    public body: Record<string, unknown>,
    public correlationId: string | null,
  ) {
    super(typeof body.detail === "string" ? body.detail : `HTTP ${status}`);
  }
}

export interface RawResponse {
  status: number;
  ok: boolean;
  body: Record<string, unknown>;
  correlationId: string | null;
  ms: number;
}

export interface ClientOptions {
  getToken: () => string | null;
  onUnauthorized?: () => void;
  baseUrl?: string;
}

export function createClient({ getToken, onUnauthorized, baseUrl = "" }: ClientOptions) {
  /** Returns status and body without throwing (used by the attack lab and by login forms). */
  async function raw(method: string, path: string, body?: unknown, withAuth = true): Promise<RawResponse> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const token = withAuth ? getToken() : null;
    if (token) headers.Authorization = `Bearer ${token}`;
    const t0 = performance.now();
    const res = await fetch(baseUrl + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let parsed: Record<string, unknown> = {};
    try {
      parsed = await res.json();
    } catch {
      /* empty or non-JSON body */
    }
    return {
      status: res.status,
      ok: res.ok,
      body: parsed,
      correlationId: res.headers.get("x-correlation-id"),
      ms: Math.round(performance.now() - t0),
    };
  }

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const r = await raw(method, path, body);
    if (r.status === 401 && getToken()) onUnauthorized?.();
    if (!r.ok) throw new ApiError(r.status, r.body, r.correlationId);
    return r.body as T;
  }

  return {
    raw,
    get: <T>(path: string) => request<T>("GET", path),
    post: <T>(path: string, body?: unknown) => request<T>("POST", path, body ?? {}),
  };
}

export type Client = ReturnType<typeof createClient>;
