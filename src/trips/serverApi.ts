/**
 * Client for the Shitwise server (server/), the SQLite alternative to
 * Supabase. Every function mirrors its Supabase counterpart in tripApi.ts /
 * ratingApi.ts and throws errors shaped like Supabase's ({message, code,
 * status}) so serviceError.ts handles both backends alike.
 */
import {apiBaseUrl} from '../backendConfig';

const tokenKey = 'shitwise.serverSession';

function readToken() {
  try {
    return window.localStorage?.getItem(tokenKey) ?? null;
  } catch {
    return null;
  }
}

function storeToken(token: string | null) {
  try {
    if (token) {
      window.localStorage?.setItem(tokenKey, token);
    } else {
      window.localStorage?.removeItem(tokenKey);
    }
  } catch {
    // Private mode: the session lasts until the page closes.
  }
  memoryToken = token;
}

let memoryToken: string | null = null;

type Options = {method?: string; body?: unknown; signal?: AbortSignal};

export async function api<T>(path: string, options: Options = {}): Promise<T> {
  const token = readToken() ?? memoryToken;
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }
  const response = await fetch(`${apiBaseUrl()}/api${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
  });
  const text = await response.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // Not the Shitwise server (e.g. a static host answering with HTML).
    throw {
      message: 'Could not connect to the Shitwise server.',
      status: response.ok ? 0 : response.status,
    };
  }
  if (!response.ok) {
    throw {
      message: data?.message ?? `Request failed (${response.status}).`,
      code: data?.code,
      status: response.status,
    };
  }
  return data as T;
}

function authHeaders(): Record<string, string> {
  const token = readToken() ?? memoryToken;
  return token ? {authorization: `Bearer ${token}`} : {};
}

async function failureOf(response: Response) {
  let message = `Request failed (${response.status}).`;
  let code: string | undefined;
  try {
    const data = await response.json();
    message = data?.message ?? message;
    code = data?.code;
  } catch {}
  return {message, code, status: response.status};
}

/** Uploads a file as the raw request body (receipts). */
export async function upload<T>(path: string, file: Blob, name: string) {
  const response = await fetch(`${apiBaseUrl()}/api${path}`, {
    method: 'PUT',
    headers: {
      ...authHeaders(),
      'content-type': file.type || 'application/octet-stream',
      'x-file-name': encodeURIComponent(name),
    },
    body: file,
  });
  if (!response.ok) {
    throw await failureOf(response);
  }
  return (await response.json()) as T;
}

/** Downloads a file the server only hands out with the session token. */
export async function download(path: string): Promise<Blob> {
  const response = await fetch(`${apiBaseUrl()}/api${path}`, {
    headers: authHeaders(),
  });
  if (!response.ok) {
    throw await failureOf(response);
  }
  return response.blob();
}

export const query = (params: Record<string, string | number>) =>
  '?' +
  new URLSearchParams(
    Object.entries(params).map(([name, value]) => [name, String(value)]),
  ).toString();

export async function savedUser(): Promise<{id: string} | undefined> {
  if (!(readToken() ?? memoryToken)) {
    return undefined;
  }
  try {
    const {user} = await api<{user: {id: string}}>('/session');
    return user;
  } catch (failure) {
    if ((failure as {status?: number}).status === 401) {
      storeToken(null);
      return undefined;
    }
    throw failure;
  }
}

export async function ensureGuest(): Promise<{id: string}> {
  const existing = await savedUser();
  if (existing) {
    return existing;
  }
  const {user, token} = await api<{user: {id: string}; token: string}>(
    '/session',
    {method: 'POST'},
  );
  storeToken(token);
  return user;
}
