import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { normalizeUrl } from './src/lib/bookmarkUtils.ts';
import {
  claimWorkspacePassword,
  clearClaimedWorkspacePassword,
  createExtensionToken,
  deleteBookmark,
  getAuthConfig,
  getBookmarkById,
  getBookmarkCount,
  listBookmarks,
  listExtensionTokens,
  revokeExtensionToken,
  updateBookmark,
  upsertBookmark,
  verifyExtensionToken,
  verifyWorkspacePassword,
} from './server/db.ts';
import {
  buildReaderDocument,
  fetchSafeRemoteResource,
  MAX_PDF_BYTES,
  MAX_TEXT_BYTES,
} from './server/reader.ts';
import { createZipArchive } from './server/zip.ts';
import {
  buildFirefoxZipBuffer,
  collectExtensionFiles,
  getSignedFirefoxStatus,
  resolveOrCreateInstanceAddonId,
  signFirefoxExtensionWithAmo,
} from './server/amo.ts';

const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7;

// Active in-memory session tokens (invalidated on logout or server restart)
const activeSessions = new Map<string, number>();

app.set('trust proxy', true);
app.use(express.json({ limit: '256kb' }));

app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');

  const origin = req.headers.origin;
  if (
    origin &&
    (origin.startsWith('chrome-extension://') ||
      origin.startsWith('moz-extension://'))
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization'
    );
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  return token || null;
}

function isValidWebSession(token: string | null): boolean {
  if (!token) return false;
  const expiresAt = activeSessions.get(token);
  if (!expiresAt) return false;
  if (Date.now() > expiresAt) {
    activeSessions.delete(token);
    return false;
  }
  return true;
}

function requireWebAccess(req: Request, res: Response, next: NextFunction): void {
  const { locked } = getAuthConfig();
  if (!locked) {
    next();
    return;
  }
  const token = extractBearerToken(req);
  if (isValidWebSession(token)) {
    next();
    return;
  }
  res.status(401).json({ error: 'Authentication required.' });
}

function requireBookmarkWriteAccess(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const token = extractBearerToken(req);
  if (token && verifyExtensionToken(token)) {
    (req as Request & { authSource?: 'extension' | 'web' }).authSource =
      'extension';
    next();
    return;
  }

  const { locked } = getAuthConfig();
  if (!locked || isValidWebSession(token)) {
    (req as Request & { authSource?: 'extension' | 'web' }).authSource = 'web';
    next();
    return;
  }

  res
    .status(401)
    .json({ error: 'Valid workspace session or extension token required.' });
}

// --- Health & Auth ---

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, count: getBookmarkCount() });
});

app.get('/api/auth/status', (req, res) => {
  const { locked, envLocked } = getAuthConfig();
  const token = extractBearerToken(req);
  const authenticated = !locked || isValidWebSession(token);
  res.json({ locked, envLocked, authenticated });
});

app.post('/api/auth/setup', (req, res) => {
  try {
    const password =
      typeof req.body?.password === 'string' ? req.body.password : '';
    claimWorkspacePassword(password);
    const sessionToken = crypto.randomBytes(32).toString('hex');
    activeSessions.set(sessionToken, Date.now() + SESSION_TTL_MS);
    res.status(201).json({ token: sessionToken, locked: true });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to configure password.';
    res.status(400).json({ error: message });
  }
});

app.post('/api/auth/login', (req, res) => {
  const password =
    typeof req.body?.password === 'string' ? req.body.password : '';
  if (!verifyWorkspacePassword(password)) {
    res.status(401).json({ error: 'Incorrect workspace password.' });
    return;
  }
  const sessionToken = crypto.randomBytes(32).toString('hex');
  activeSessions.set(sessionToken, Date.now() + SESSION_TTL_MS);
  res.json({ token: sessionToken });
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractBearerToken(req);
  if (token) {
    activeSessions.delete(token);
  }
  res.json({ ok: true });
});

app.delete('/api/auth/setup', requireWebAccess, (_req, res) => {
  try {
    clearClaimedWorkspacePassword();
    activeSessions.clear();
    res.json({ locked: false });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to clear password.';
    res.status(400).json({ error: message });
  }
});

// --- Bookmarks CRUD & Extension Ingestion ---

app.get('/api/bookmarks', requireWebAccess, (_req, res) => {
  res.json({ bookmarks: listBookmarks() });
});

app.post('/api/bookmarks', requireBookmarkWriteAccess, (req, res) => {
  try {
    const url = typeof req.body?.url === 'string' ? req.body.url : '';
    const title = typeof req.body?.title === 'string' ? req.body.title : '';
    const note = typeof req.body?.note === 'string' ? req.body.note : '';
    const tags =
      Array.isArray(req.body?.tags) || typeof req.body?.tags === 'string'
        ? req.body.tags
        : [];
    const pinned = Boolean(req.body?.pinned);
    const unread = Boolean(req.body?.unread);
    const authSource = (req as Request & { authSource?: 'extension' | 'web' })
      .authSource;
    const requestedSource =
      req.body?.source === 'extension' || authSource === 'extension'
        ? 'extension'
        : 'web';

    const result = upsertBookmark({
      url,
      title,
      note,
      tags,
      pinned,
      unread,
      source: requestedSource,
    });

    res.status(result.created ? 201 : 200).json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Invalid bookmark payload.';
    res.status(400).json({ error: message });
  }
});

app.patch('/api/bookmarks/:id', requireWebAccess, (req, res) => {
  try {
    const id = String(req.params.id || '');
    const patch: {
      url?: string;
      title?: string;
      note?: string;
      tags?: string[] | string;
      pinned?: boolean;
      unread?: boolean;
      archived?: boolean;
    } = {};

    if (typeof req.body?.url === 'string') patch.url = req.body.url;
    if (typeof req.body?.title === 'string') patch.title = req.body.title;
    if (typeof req.body?.note === 'string') patch.note = req.body.note;
    if (Array.isArray(req.body?.tags) || typeof req.body?.tags === 'string') {
      patch.tags = req.body.tags;
    }
    if (typeof req.body?.pinned === 'boolean') patch.pinned = req.body.pinned;
    if (typeof req.body?.unread === 'boolean') patch.unread = req.body.unread;
    if (typeof req.body?.archived === 'boolean') {
      patch.archived = req.body.archived;
    }

    const updated = updateBookmark(id, patch);
    if (!updated) {
      res.status(404).json({ error: 'Bookmark not found.' });
      return;
    }
    res.json({ bookmark: updated });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to update bookmark.';
    res.status(400).json({ error: message });
  }
});

app.delete('/api/bookmarks/:id', requireWebAccess, (req, res) => {
  const id = String(req.params.id || '');
  const deleted = deleteBookmark(id);
  if (!deleted) {
    res.status(404).json({ error: 'Bookmark not found.' });
    return;
  }
  res.json({ ok: true });
});

// SSRF-hardened title lookup helper for the Add Bookmark modal
app.post('/api/bookmarks/fetch-meta', requireWebAccess, async (req, res) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
  const normalized = normalizeUrl(rawUrl);
  if (!normalized) {
    res.status(400).json({ error: 'Invalid URL.' });
    return;
  }

  try {
    const { contentType, buffer } = await fetchSafeRemoteResource(
      normalized,
      Math.min(MAX_TEXT_BYTES, 128 * 1024)
    );
    if (!contentType.includes('text/html')) {
      res.json({ title: '' });
      return;
    }

    const text = buffer.toString('utf8').slice(0, 65536);
    const titleMatch = text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const rawTitle = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';
    const decodedTitle = rawTitle
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .slice(0, 200);

    res.json({ title: decodedTitle });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('cannot be fetched') || message.includes('private')) {
      res.status(400).json({ error: message });
      return;
    }
    res.json({ title: '' });
  }
});

// --- Minimal Built-In Reader & PDF Proxy ---

app.get('/api/reader', requireWebAccess, async (req, res) => {
  const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
  const rawQueryUrl =
    typeof req.query.url === 'string' ? req.query.url.trim() : '';

  let targetUrl = '';
  let fallbackTitle = '';
  let pdfProxyUrl = '';

  if (id) {
    const bookmark = getBookmarkById(id);
    if (!bookmark) {
      res.status(404).json({ error: 'Bookmark not found.' });
      return;
    }
    targetUrl = bookmark.url;
    fallbackTitle = bookmark.title;
    pdfProxyUrl = `/api/reader/pdf?id=${encodeURIComponent(id)}`;
  } else if (rawQueryUrl) {
    const normalized = normalizeUrl(rawQueryUrl);
    if (!normalized) {
      res.status(400).json({ error: 'Please provide a valid http:// or https:// URL.' });
      return;
    }
    targetUrl = normalized;
    pdfProxyUrl = `/api/reader/pdf?url=${encodeURIComponent(normalized)}`;
  } else {
    res.status(400).json({ error: 'Bookmark id or url is required.' });
    return;
  }

  try {
    const doc = await buildReaderDocument(targetUrl, fallbackTitle, pdfProxyUrl);
    res.json({ document: doc });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to load readable content.';
    res.status(422).json({ error: message });
  }
});

app.get('/api/reader/pdf', requireWebAccess, async (req, res) => {
  const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
  const rawQueryUrl =
    typeof req.query.url === 'string' ? req.query.url.trim() : '';

  let targetUrl = '';
  if (id) {
    const bookmark = getBookmarkById(id);
    if (!bookmark) {
      res.status(404).json({ error: 'Bookmark not found.' });
      return;
    }
    targetUrl = bookmark.url;
  } else if (rawQueryUrl) {
    const normalized = normalizeUrl(rawQueryUrl);
    if (!normalized) {
      res.status(400).json({ error: 'Invalid PDF URL.' });
      return;
    }
    targetUrl = normalized;
  } else {
    res.status(400).json({ error: 'Bookmark id or url is required.' });
    return;
  }

  try {
    const { buffer, contentType } = await fetchSafeRemoteResource(
      targetUrl,
      MAX_PDF_BYTES
    );
    const isPdf =
      contentType.includes('application/pdf') ||
      (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-');
    if (!isPdf) {
      res.status(415).json({ error: 'Target resource is not a PDF document.' });
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(buffer);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to load PDF document.';
    res.status(422).json({ error: message });
  }
});

// --- Extension API Token Management ---

app.get('/api/tokens', requireWebAccess, (_req, res) => {
  res.json({
    tokens: listExtensionTokens(),
    hasEnvToken: Boolean((process.env.EXTENSION_TOKEN || '').trim()),
  });
});

app.post('/api/tokens', requireWebAccess, (req, res) => {
  const label =
    typeof req.body?.label === 'string' ? req.body.label : 'Browser Extension';
  const created = createExtensionToken(label);
  res.status(201).json(created);
});

app.delete('/api/tokens/:id', requireWebAccess, (req, res) => {
  const id = String(req.params.id || '');
  const removed = revokeExtensionToken(id);
  if (!removed) {
    res.status(404).json({ error: 'Token not found.' });
    return;
  }
  res.json({ ok: true });
});

// --- Browser Extension ZIP & Signed XPI Packager ---

app.get('/api/extension/firefox/signed', requireWebAccess, (_req, res) => {
  const status = getSignedFirefoxStatus(DATA_DIR);
  const hasEnvCredentials = Boolean(
    (process.env.AMO_JWT_ISSUER || '').trim() &&
      (process.env.AMO_JWT_SECRET || '').trim()
  );
  res.json({
    signed: status.signed,
    info: status.info,
    hasEnvCredentials,
  });
});

app.post('/api/extension/firefox/sign', requireWebAccess, async (req, res) => {
  try {
    const bodyIssuer =
      typeof req.body?.issuer === 'string' ? req.body.issuer.trim() : '';
    const bodySecret =
      typeof req.body?.secret === 'string' ? req.body.secret.trim() : '';
    const bodyExtensionId =
      typeof req.body?.extensionId === 'string'
        ? req.body.extensionId.trim()
        : '';

    const issuer = bodyIssuer || (process.env.AMO_JWT_ISSUER || '').trim();
    const secret = bodySecret || (process.env.AMO_JWT_SECRET || '').trim();
    const extensionId =
      bodyExtensionId || (process.env.AMO_EXTENSION_ID || '').trim() || undefined;

    if (!issuer || !secret) {
      res.status(400).json({
        error:
          'Mozilla AMO JWT Issuer and JWT Secret are required (from addons.mozilla.org/developers/addon/api/key/).',
      });
      return;
    }

    const result = await signFirefoxExtensionWithAmo({
      issuer,
      secret,
      dataDir: DATA_DIR,
      extensionId,
    });

    res.json({ signed: true, info: result.info });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Unable to sign Firefox extension via Mozilla AMO.';
    res.status(422).json({ error: message });
  }
});

app.get('/api/extension/download', (req, res) => {
  const browserParam = String(req.query.browser || 'chrome');

  if (browserParam === 'firefox-signed') {
    const status = getSignedFirefoxStatus(DATA_DIR);
    if (!status.signed || !fs.existsSync(status.xpiPath)) {
      res.status(404).json({
        error:
          'No signed Firefox .xpi is available yet. Sign it via Mozilla AMO first.',
      });
      return;
    }
    res.setHeader('Content-Type', 'application/x-xpinstall');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="kliento-firefox-signed.xpi"'
    );
    res.send(fs.readFileSync(status.xpiPath));
    return;
  }

  if (browserParam === 'firefox-amo') {
    try {
      const extensionId = resolveOrCreateInstanceAddonId(
        DATA_DIR,
        (process.env.AMO_EXTENSION_ID || '').trim() || undefined
      );
      const { zipBuffer } = buildFirefoxZipBuffer({
        amoReady: true,
        extensionId,
      });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="kliento-firefox-amo-upload.zip"'
      );
      res.send(zipBuffer);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to build AMO package.';
      res.status(500).json({ error: message });
    }
    return;
  }

  if (browserParam === 'firefox') {
    try {
      const extensionId = resolveOrCreateInstanceAddonId(
        DATA_DIR,
        (process.env.AMO_EXTENSION_ID || '').trim() || undefined
      );
      const { zipBuffer } = buildFirefoxZipBuffer({
        amoReady: true,
        extensionId,
      });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="kliento-firefox-extension.zip"'
      );
      res.send(zipBuffer);
    } catch {
      res.status(404).json({ error: 'Extension source files not found.' });
    }
    return;
  }

  const extensionRoot = path.resolve(process.cwd(), 'extension');
  const sharedDir = path.join(extensionRoot, 'shared');
  const manifestPath = path.join(extensionRoot, 'chrome', 'manifest.json');

  if (!fs.existsSync(sharedDir) || !fs.existsSync(manifestPath)) {
    res.status(404).json({ error: 'Extension source files not found.' });
    return;
  }

  const zipEntries = [
    { name: 'manifest.json', data: fs.readFileSync(manifestPath) },
    ...collectExtensionFiles(sharedDir),
  ];

  const zipBuffer = createZipArchive(zipEntries);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader(
    'Content-Disposition',
    'attachment; filename="kliento-chrome-extension.zip"'
  );
  res.send(zipBuffer);
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kliento listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
