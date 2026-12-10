import type { Bookmark } from './bookmarkUtils';
import type { ReaderDocument } from './readerTypes';

export interface AuthStatus {
  locked: boolean;
  envLocked: boolean;
  authenticated: boolean;
}

export interface ExtensionTokenRecord {
  id: string;
  label: string;
  prefix: string;
  createdAt: string;
}

export interface SignedFirefoxInfo {
  signedAt: string;
  extensionId: string;
  version: string;
  filename: string;
  size: number;
}

export interface SignedFirefoxStatus {
  signed: boolean;
  info: SignedFirefoxInfo | null;
  hasEnvCredentials: boolean;
}

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  sessionToken: string | null = null
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (sessionToken) {
    headers.set('Authorization', `Bearer ${sessionToken}`);
  }

  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof data?.error === 'string'
        ? data.error
        : `Request failed (${res.status})`
    );
  }
  return data as T;
}

export function fetchAuthStatus(sessionToken: string | null) {
  return requestJson<AuthStatus>('/api/auth/status', {}, sessionToken);
}

export function loginWorkspace(password: string) {
  return requestJson<{ token: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
}

export function setupWorkspacePassword(password: string) {
  return requestJson<{ token: string; locked: boolean }>('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
}

export function clearWorkspacePassword(sessionToken: string | null) {
  return requestJson<{ locked: boolean }>(
    '/api/auth/setup',
    { method: 'DELETE' },
    sessionToken
  );
}

export function logoutWorkspace(sessionToken: string | null) {
  return requestJson<{ ok: boolean }>(
    '/api/auth/logout',
    { method: 'POST' },
    sessionToken
  );
}

export function fetchBookmarks(sessionToken: string | null) {
  return requestJson<{ bookmarks: Bookmark[] }>(
    '/api/bookmarks',
    {},
    sessionToken
  );
}

export function createBookmark(
  payload: {
    url: string;
    title: string;
    note: string;
    tags: string[];
    pinned: boolean;
    unread: boolean;
    source?: 'web' | 'extension';
  },
  tokenOverride: string | null = null
) {
  return requestJson<{ bookmark: Bookmark; created: boolean }>(
    '/api/bookmarks',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    tokenOverride
  );
}

export function patchBookmark(
  id: string,
  patch: Partial<{
    url: string;
    title: string;
    note: string;
    tags: string[];
    pinned: boolean;
    unread: boolean;
    archived: boolean;
  }>,
  sessionToken: string | null
) {
  return requestJson<{ bookmark: Bookmark }>(
    `/api/bookmarks/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
    sessionToken
  );
}

export function removeBookmark(id: string, sessionToken: string | null) {
  return requestJson<{ ok: boolean }>(
    `/api/bookmarks/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    sessionToken
  );
}

export function fetchUrlTitle(url: string, sessionToken: string | null) {
  return requestJson<{ title: string }>(
    '/api/bookmarks/fetch-meta',
    {
      method: 'POST',
      body: JSON.stringify({ url }),
    },
    sessionToken
  );
}

export function fetchExtensionTokens(sessionToken: string | null) {
  return requestJson<{
    tokens: ExtensionTokenRecord[];
    hasEnvToken: boolean;
  }>('/api/tokens', {}, sessionToken);
}

export function generateExtensionToken(
  label: string,
  sessionToken: string | null
) {
  return requestJson<{ record: ExtensionTokenRecord; token: string }>(
    '/api/tokens',
    {
      method: 'POST',
      body: JSON.stringify({ label }),
    },
    sessionToken
  );
}

export function deleteExtensionToken(id: string, sessionToken: string | null) {
  return requestJson<{ ok: boolean }>(
    `/api/tokens/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    sessionToken
  );
}

export function fetchReaderDocument(
  bookmarkId: string,
  sessionToken: string | null
) {
  return requestJson<{ document: ReaderDocument }>(
    `/api/reader?id=${encodeURIComponent(bookmarkId)}`,
    {},
    sessionToken
  );
}

export function fetchSignedFirefoxStatus(sessionToken: string | null) {
  return requestJson<SignedFirefoxStatus>(
    '/api/extension/firefox/signed',
    {},
    sessionToken
  );
}

export function signFirefoxExtension(
  payload: { issuer?: string; secret?: string; extensionId?: string },
  sessionToken: string | null
) {
  return requestJson<{ signed: boolean; info: SignedFirefoxInfo }>(
    '/api/extension/firefox/sign',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    sessionToken
  );
}

