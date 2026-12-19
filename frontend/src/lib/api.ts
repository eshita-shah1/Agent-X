// The only HTTP client of the app. Every request goes to `${VITE_API_BASE_URL}/api/v1`; with no base URL the request is
// same-origin (the Vite dev server and nginx both proxy /api to the backend).
// The access token is kept for this browser tab only (sessionStorage). The backend issues no refresh tokens: when a
// token is refused (expired, or revoked by a sign-out) the session ends and the sign-in page is shown.

const TOKEN_KEY = 'agentx.accessToken';
const BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(
    public status: number,
    public detail: string,
    public code: string | null = null
  ) {
    super(detail);
  }
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function loadToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

// Fired after every sign-in or sign-out so every panel on the page uses the same session.
export const SESSION_EVENT = 'agentx:session';
export interface SessionChange {
  token: string | null;
  expired: boolean;
}

export function saveToken(token: string | null, expired = false): void {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // storage unavailable (private window): the session simply is not remembered
  }
  window.dispatchEvent(new CustomEvent<SessionChange>(SESSION_EVENT, { detail: { token, expired } }));
}

type Detail = string | { code?: string; message?: string } | { loc?: (string | number)[]; msg?: string }[] | undefined;

function describe(detail: Detail, fallback: string): [string, string | null] {
  if (typeof detail === 'string') return [detail, null];
  if (Array.isArray(detail)) {
    // FastAPI validation errors: name the field the server refused
    const lines = detail.map((d) => {
      const field = (d.loc ?? []).filter((p) => p !== 'body').join('.');
      return field ? `${field}: ${d.msg}` : String(d.msg);
    });
    return [lines.join('; '), 'VALIDATION'];
  }
  if (detail?.message) return [detail.message, detail.code ?? null];
  return [fallback, null];
}

export type Params = Record<string, string | number | boolean | null | undefined>;

export function query(params: Params): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.append(key, String(value));
  }
  const s = search.toString();
  return s ? `?${s}` : '';
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  token?: string | null; // defaults to the current session
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const token = options.token === undefined ? loadToken() : options.token;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}/api/v1${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'The Agent-X backend cannot be reached. Check that it is running, then try again.', 'NETWORK');
  }
  if (!response.ok) {
    let text = response.status >= 500 ? 'The backend could not complete the request.' : response.statusText;
    let code: string | null = null;
    try {
      [text, code] = describe((await response.json()).detail, text);
    } catch {
      // not JSON (for example a proxy error page)
    }
    // Only the session that made the request may end: a late 401 must not sign out a newer one.
    if (response.status === 401 && token && token === loadToken()) saveToken(null, true);
    throw new ApiError(response.status, text, code);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const api = {
  get: <T>(path: string, params?: Params) => apiRequest<T>(path + query(params ?? {})),
  post: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'POST', body }),
  put: <T>(path: string, body: unknown) => apiRequest<T>(path, { method: 'PUT', body }),
};
