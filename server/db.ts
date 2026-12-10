import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  extractDomain,
  normalizeUrl,
  parseTags,
  type Bookmark,
} from '../src/lib/bookmarkUtils.ts';

export interface ExtensionTokenRecord {
  id: string;
  label: string;
  prefix: string;
  createdAt: string;
}

interface BookmarkRow {
  id: string;
  url: string;
  title: string;
  domain: string;
  note: string;
  tags_json: string;
  pinned: number;
  unread: number;
  archived: number;
  source: string;
  created_at: string;
  updated_at: string;
}

const dataDir = path.resolve(process.env.DATA_DIR || './data');
fs.mkdirSync(dataDir, { recursive: true });
const dbPath = path.join(dataDir, 'bookmarks.db');

export const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS bookmarks (
    id TEXT PRIMARY KEY,
    url TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    domain TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    tags_json TEXT NOT NULL DEFAULT '[]',
    pinned INTEGER NOT NULL DEFAULT 0,
    unread INTEGER NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'web',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS extension_tokens (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    prefix TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

const SEED_BOOKMARKS: Array<{
  url: string;
  title: string;
  note: string;
  tags: string[];
  pinned: boolean;
  unread: boolean;
}> = [
  {
    url: 'https://docs.docker.com/compose/',
    title: 'Docker Compose Overview',
    note: 'Multi-container application spec, volumes, and healthcheck reference.',
    tags: ['docker', 'infra'],
    pinned: true,
    unread: false,
  },
  {
    url: 'https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions',
    title: 'MDN WebExtensions API Guide',
    note: 'Cross-browser extension APIs for Firefox and Chromium Manifest V3.',
    tags: ['firefox', 'extensions', 'docs'],
    pinned: true,
    unread: false,
  },
  {
    url: 'https://developer.chrome.com/docs/extensions/mv3/intro/',
    title: 'Chrome Extensions Manifest V3',
    note: 'Service workers, host permissions, and action popup architecture.',
    tags: ['chrome', 'extensions', 'docs'],
    pinned: false,
    unread: true,
  },
  {
    url: 'https://www.sqlite.org/wal.html',
    title: 'SQLite Write-Ahead Logging',
    note: 'Concurrency and durability tuning for single-file container databases.',
    tags: ['sqlite', 'database'],
    pinned: false,
    unread: false,
  },
  {
    url: 'https://tailwindcss.com/docs',
    title: 'Tailwind CSS v4 Documentation',
    note: 'Utility-first styling reference and custom variant configuration.',
    tags: ['css', 'frontend'],
    pinned: false,
    unread: true,
  },
];

function getSetting(key: string): string | null {
  const row = db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .get(key) as { value: string } | undefined;
  return row ? row.value : null;
}

function setSetting(key: string, value: string): void {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value);
}

function seedInitialBookmarks(): void {
  const alreadySeeded = getSetting('seeded');
  const countRow = db
    .prepare('SELECT COUNT(*) as count FROM bookmarks')
    .get() as { count: number };

  if (alreadySeeded === '1' || countRow.count > 0) {
    return;
  }

  const insertStmt = db.prepare(`
    INSERT INTO bookmarks (id, url, title, domain, note, tags_json, pinned, unread, archived, source, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'web', ?, ?)
  `);

  const now = Date.now();
  SEED_BOOKMARKS.forEach((item, index) => {
    const normalized = normalizeUrl(item.url);
    if (!normalized) return;
    const timestamp = new Date(now - index * 3600_000).toISOString();
    insertStmt.run(
      crypto.randomUUID(),
      normalized,
      item.title,
      extractDomain(normalized),
      item.note,
      JSON.stringify(parseTags(item.tags)),
      item.pinned ? 1 : 0,
      item.unread ? 1 : 0,
      timestamp,
      timestamp
    );
  });

  setSetting('seeded', '1');
}

seedInitialBookmarks();

function mapRow(row: BookmarkRow): Bookmark {
  let tags: string[] = [];
  try {
    const parsed = JSON.parse(row.tags_json);
    if (Array.isArray(parsed)) {
      tags = parseTags(parsed.map(String));
    }
  } catch {
    tags = [];
  }

  return {
    id: row.id,
    url: row.url,
    title: row.title,
    domain: row.domain,
    note: row.note,
    tags,
    pinned: row.pinned === 1,
    unread: row.unread === 1,
    archived: row.archived === 1,
    source: row.source === 'extension' ? 'extension' : 'web',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listBookmarks(): Bookmark[] {
  const rows = db
    .prepare('SELECT * FROM bookmarks ORDER BY pinned DESC, created_at DESC')
    .all() as unknown as BookmarkRow[];
  return rows.map(mapRow);
}

export function getBookmarkById(id: string): Bookmark | null {
  const row = db
    .prepare('SELECT * FROM bookmarks WHERE id = ?')
    .get(id) as unknown as BookmarkRow | undefined;
  return row ? mapRow(row) : null;
}

export function getBookmarkCount(): number {
  const row = db
    .prepare('SELECT COUNT(*) as count FROM bookmarks')
    .get() as { count: number };
  return row.count;
}

export function upsertBookmark(input: {
  url: string;
  title?: string;
  note?: string;
  tags?: string[] | string;
  pinned?: boolean;
  unread?: boolean;
  source?: 'web' | 'extension';
}): { bookmark: Bookmark; created: boolean } {
  const normalizedUrl = normalizeUrl(input.url);
  if (!normalizedUrl) {
    throw new Error('Please enter a valid http:// or https:// URL.');
  }

  const domain = extractDomain(normalizedUrl);
  const cleanTitle = (input.title || '').trim().slice(0, 240) || domain;
  const cleanNote = (input.note || '').trim().slice(0, 1000);
  const cleanTags = parseTags(input.tags ?? []);
  const now = new Date().toISOString();

  const existing = db
    .prepare('SELECT * FROM bookmarks WHERE url = ?')
    .get(normalizedUrl) as unknown as BookmarkRow | undefined;

  if (existing) {
    const mergedTags = parseTags([
      ...JSON.parse(existing.tags_json || '[]'),
      ...cleanTags,
    ]);
    const nextTitle = (input.title || '').trim() ? cleanTitle : existing.title;
    const nextNote = (input.note || '').trim() ? cleanNote : existing.note;

    db.prepare(
      `UPDATE bookmarks
       SET title = ?, note = ?, tags_json = ?, archived = 0, updated_at = ?
       WHERE id = ?`
    ).run(nextTitle, nextNote, JSON.stringify(mergedTags), now, existing.id);

    const updated = db
      .prepare('SELECT * FROM bookmarks WHERE id = ?')
      .get(existing.id) as unknown as BookmarkRow;
    return { bookmark: mapRow(updated), created: false };
  }

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO bookmarks (id, url, title, domain, note, tags_json, pinned, unread, archived, source, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
  ).run(
    id,
    normalizedUrl,
    cleanTitle,
    domain,
    cleanNote,
    JSON.stringify(cleanTags),
    input.pinned ? 1 : 0,
    input.unread ? 1 : 0,
    input.source === 'extension' ? 'extension' : 'web',
    now,
    now
  );

  const inserted = db
    .prepare('SELECT * FROM bookmarks WHERE id = ?')
    .get(id) as unknown as BookmarkRow;
  return { bookmark: mapRow(inserted), created: true };
}

export function updateBookmark(
  id: string,
  patch: {
    url?: string;
    title?: string;
    note?: string;
    tags?: string[] | string;
    pinned?: boolean;
    unread?: boolean;
    archived?: boolean;
  }
): Bookmark | null {
  const existing = db
    .prepare('SELECT * FROM bookmarks WHERE id = ?')
    .get(id) as unknown as BookmarkRow | undefined;

  if (!existing) {
    return null;
  }

  let nextUrl = existing.url;
  let nextDomain = existing.domain;
  if (patch.url !== undefined) {
    const normalized = normalizeUrl(patch.url);
    if (!normalized) {
      throw new Error('Please enter a valid http:// or https:// URL.');
    }
    nextUrl = normalized;
    nextDomain = extractDomain(normalized);
  }

  const nextTitle =
    patch.title !== undefined
      ? patch.title.trim().slice(0, 240) || nextDomain
      : existing.title;
  const nextNote =
    patch.note !== undefined ? patch.note.trim().slice(0, 1000) : existing.note;
  const nextTagsJson =
    patch.tags !== undefined
      ? JSON.stringify(parseTags(patch.tags))
      : existing.tags_json;
  const nextPinned =
    patch.pinned !== undefined ? (patch.pinned ? 1 : 0) : existing.pinned;
  const nextUnread =
    patch.unread !== undefined ? (patch.unread ? 1 : 0) : existing.unread;
  const nextArchived =
    patch.archived !== undefined ? (patch.archived ? 1 : 0) : existing.archived;
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE bookmarks
     SET url = ?, domain = ?, title = ?, note = ?, tags_json = ?, pinned = ?, unread = ?, archived = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    nextUrl,
    nextDomain,
    nextTitle,
    nextNote,
    nextTagsJson,
    nextPinned,
    nextUnread,
    nextArchived,
    now,
    id
  );

  const updated = db
    .prepare('SELECT * FROM bookmarks WHERE id = ?')
    .get(id) as unknown as BookmarkRow;
  return mapRow(updated);
}

export function deleteBookmark(id: string): boolean {
  const result = db.prepare('DELETE FROM bookmarks WHERE id = ?').run(id);
  return result.changes > 0;
}

// --- Security: Workspace Password & Extension Tokens ---

function hashPassword(password: string, saltHex?: string): string {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasswordHash(password: string, stored: string): boolean {
  const [salt, hashHex] = stored.split(':');
  if (!salt || !hashHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function getAuthConfig(): { locked: boolean; envLocked: boolean } {
  const envPass = (process.env.INDEX_PASSWORD || '').trim();
  if (envPass) {
    return { locked: true, envLocked: true };
  }
  const storedHash = getSetting('admin_password_hash');
  return { locked: Boolean(storedHash), envLocked: false };
}

export function claimWorkspacePassword(password: string): void {
  const { locked, envLocked } = getAuthConfig();
  if (envLocked) {
    throw new Error('Workspace password is managed by INDEX_PASSWORD.');
  }
  if (locked) {
    throw new Error('Workspace password is already configured.');
  }
  const trimmed = password.trim();
  if (trimmed.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }
  setSetting('admin_password_hash', hashPassword(trimmed));
}

export function verifyWorkspacePassword(password: string): boolean {
  const envPass = (process.env.INDEX_PASSWORD || '').trim();
  if (envPass) {
    const a = crypto.createHash('sha256').update(password).digest();
    const b = crypto.createHash('sha256').update(envPass).digest();
    return crypto.timingSafeEqual(a, b);
  }
  const storedHash = getSetting('admin_password_hash');
  if (!storedHash) {
    return true;
  }
  return verifyPasswordHash(password, storedHash);
}

export function clearClaimedWorkspacePassword(): void {
  const { envLocked } = getAuthConfig();
  if (envLocked) {
    throw new Error('Workspace password is managed by INDEX_PASSWORD.');
  }
  db.prepare('DELETE FROM settings WHERE key = ?').run('admin_password_hash');
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function listExtensionTokens(): ExtensionTokenRecord[] {
  const rows = db
    .prepare(
      'SELECT id, label, prefix, created_at FROM extension_tokens ORDER BY created_at DESC'
    )
    .all() as unknown as Array<{
    id: string;
    label: string;
    prefix: string;
    created_at: string;
  }>;
  return rows.map((row) => ({
    id: row.id,
    label: row.label,
    prefix: row.prefix,
    createdAt: row.created_at,
  }));
}

export function createExtensionToken(label: string): {
  record: ExtensionTokenRecord;
  token: string;
} {
  const cleanLabel = label.trim().slice(0, 60) || 'Browser Extension';
  const rawToken = `kl_${crypto.randomBytes(24).toString('hex')}`;
  const prefix = `${rawToken.slice(0, 10)}...`;
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  db.prepare(
    `INSERT INTO extension_tokens (id, label, prefix, token_hash, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(id, cleanLabel, prefix, sha256Hex(rawToken), createdAt);

  return {
    record: { id, label: cleanLabel, prefix, createdAt },
    token: rawToken,
  };
}

export function revokeExtensionToken(id: string): boolean {
  const result = db
    .prepare('DELETE FROM extension_tokens WHERE id = ?')
    .run(id);
  return result.changes > 0;
}

export function verifyExtensionToken(bearerToken: string): boolean {
  const envToken = (process.env.EXTENSION_TOKEN || '').trim();
  if (envToken) {
    const a = crypto.createHash('sha256').update(bearerToken).digest();
    const b = crypto.createHash('sha256').update(envToken).digest();
    if (crypto.timingSafeEqual(a, b)) {
      return true;
    }
  }

  const hash = sha256Hex(bearerToken);
  const row = db
    .prepare('SELECT id FROM extension_tokens WHERE token_hash = ?')
    .get(hash) as { id: string } | undefined;
  return Boolean(row);
}
