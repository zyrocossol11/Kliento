import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createZipArchive } from './zip.ts';

const AMO_API_BASE = 'https://addons.mozilla.org/api/v5';
const SIGNED_XPI_FILENAME = 'kliento-firefox-signed.xpi';
const SIGNED_META_FILENAME = 'kliento-firefox-signed.json';
const AMO_ID_FILENAME = 'kliento-amo-id.txt';

export interface SignedFirefoxInfo {
  signedAt: string;
  extensionId: string;
  version: string;
  filename: string;
  size: number;
}

export interface SignFirefoxOptions {
  issuer: string;
  secret: string;
  dataDir: string;
  extensionRoot?: string;
  extensionId?: string;
  version?: string;
  fetchImpl?: typeof fetch;
  pollIntervalMs?: number;
  timeoutMs?: number;
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function createAmoJwt(
  issuer: string,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000)
): string {
  const cleanIssuer = issuer.trim();
  const cleanSecret = secret.trim();
  if (!cleanIssuer || !cleanSecret) {
    throw new Error('AMO JWT issuer and secret are required.');
  }

  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: cleanIssuer,
      jti: crypto.randomUUID(),
      iat: nowSec,
      exp: nowSec + 120,
    })
  );

  const signingInput = `${header}.${payload}`;
  const signature = base64UrlEncode(
    crypto.createHmac('sha256', cleanSecret).update(signingInput).digest()
  );
  return `${signingInput}.${signature}`;
}

export function isValidGeckoId(id: string): boolean {
  const trimmed = id.trim();
  if (!trimmed) return false;
  const uuidRegex =
    /^\{[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\}$/;
  const emailRegex = /^[a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  return uuidRegex.test(trimmed) || emailRegex.test(trimmed);
}

export function generateUniqueAddonId(): string {
  return `kliento-${crypto.randomBytes(6).toString('hex')}@selfhosted.addons`;
}

export function resolveOrCreateInstanceAddonId(
  dataDir: string,
  explicitId?: string
): string {
  if (explicitId && explicitId.trim()) {
    const clean = explicitId.trim();
    if (!isValidGeckoId(clean)) {
      throw new Error(
        'Extension ID must be a valid email-style ID (e.g. name@domain.tld) or braced UUID.'
      );
    }
    return clean;
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const idFile = path.join(dataDir, AMO_ID_FILENAME);
  if (fs.existsSync(idFile)) {
    const existing = fs.readFileSync(idFile, 'utf8').trim();
    if (isValidGeckoId(existing)) {
      return existing;
    }
  }

  const generated = generateUniqueAddonId();
  fs.writeFileSync(idFile, `${generated}\n`, 'utf8');
  return generated;
}

export function prepareFirefoxManifestForAmo(
  rawManifest: Buffer | string,
  options: { extensionId?: string; version?: string } = {}
): { manifestBuffer: Buffer; extensionId: string; version: string } {
  const text =
    typeof rawManifest === 'string'
      ? rawManifest
      : rawManifest.toString('utf8');
  const parsed = JSON.parse(text) as Record<string, unknown>;

  const version =
    options.version?.trim() ||
    (typeof parsed.version === 'string' ? parsed.version : '1.0.0');
  parsed.version = version;

  const bss =
    parsed.browser_specific_settings &&
    typeof parsed.browser_specific_settings === 'object'
      ? (parsed.browser_specific_settings as Record<string, unknown>)
      : {};
  const gecko =
    bss.gecko && typeof bss.gecko === 'object'
      ? (bss.gecko as Record<string, unknown>)
      : {};

  const existingId = typeof gecko.id === 'string' ? gecko.id : '';
  const isSharedPlaceholder =
    !existingId ||
    existingId.endsWith('.local') ||
    existingId === 'kliento@selfhosted.addons';
  const extensionId =
    options.extensionId?.trim() ||
    (!isSharedPlaceholder ? existingId : generateUniqueAddonId());

  gecko.id = extensionId;
  gecko.strict_min_version = '140.0';
  gecko.data_collection_permissions = {
    required: ['none'],
  };

  const geckoAndroid =
    bss.gecko_android && typeof bss.gecko_android === 'object'
      ? (bss.gecko_android as Record<string, unknown>)
      : {};
  geckoAndroid.strict_min_version = '142.0';

  bss.gecko = gecko;
  bss.gecko_android = geckoAndroid;
  parsed.browser_specific_settings = bss;

  return {
    manifestBuffer: Buffer.from(JSON.stringify(parsed, null, 2) + '\n', 'utf8'),
    extensionId,
    version,
  };
}

export function collectExtensionFiles(
  baseDir: string,
  subDir = ''
): Array<{ name: string; data: Buffer }> {
  const currentDir = subDir ? path.join(baseDir, subDir) : baseDir;
  if (!fs.existsSync(currentDir)) return [];
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  const results: Array<{ name: string; data: Buffer }> = [];

  for (const entry of entries) {
    const relPath = subDir ? path.posix.join(subDir, entry.name) : entry.name;
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectExtensionFiles(baseDir, relPath));
    } else if (entry.isFile()) {
      results.push({ name: relPath, data: fs.readFileSync(fullPath) });
    }
  }
  return results;
}

export function buildFirefoxZipBuffer(
  options: {
    extensionRoot?: string;
    amoReady?: boolean;
    extensionId?: string;
    version?: string;
  } = {}
): { zipBuffer: Buffer; extensionId: string; version: string } {
  const extensionRoot =
    options.extensionRoot || path.resolve(process.cwd(), 'extension');
  const sharedDir = path.join(extensionRoot, 'shared');
  const manifestPath = path.join(extensionRoot, 'firefox', 'manifest.json');

  if (!fs.existsSync(sharedDir) || !fs.existsSync(manifestPath)) {
    throw new Error('Firefox extension source files not found.');
  }

  const rawManifest = fs.readFileSync(manifestPath);
  let manifestData: Buffer = rawManifest;
  let extensionId = 'kliento@selfhosted.local';
  let version = '1.0.0';

  if (options.amoReady) {
    const prepared = prepareFirefoxManifestForAmo(rawManifest, {
      extensionId: options.extensionId,
      version: options.version,
    });
    manifestData = prepared.manifestBuffer;
    extensionId = prepared.extensionId;
    version = prepared.version;
  } else {
    const parsed = JSON.parse(rawManifest.toString('utf8')) as {
      version?: string;
      browser_specific_settings?: { gecko?: { id?: string } };
    };
    version = parsed.version || version;
    extensionId = parsed.browser_specific_settings?.gecko?.id || extensionId;
  }

  const entries = [
    { name: 'manifest.json', data: manifestData },
    ...collectExtensionFiles(sharedDir),
  ];

  return {
    zipBuffer: createZipArchive(entries),
    extensionId,
    version,
  };
}

export function getSignedFirefoxStatus(dataDir: string): {
  signed: boolean;
  info: SignedFirefoxInfo | null;
  xpiPath: string;
} {
  const resolvedDir = path.resolve(dataDir);
  const xpiPath = path.join(resolvedDir, SIGNED_XPI_FILENAME);
  const metaPath = path.join(resolvedDir, SIGNED_META_FILENAME);

  if (!fs.existsSync(xpiPath)) {
    return { signed: false, info: null, xpiPath };
  }

  const stat = fs.statSync(xpiPath);
  let info: SignedFirefoxInfo | null = null;
  if (fs.existsSync(metaPath)) {
    try {
      info = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as SignedFirefoxInfo;
    } catch {
      info = null;
    }
  }

  if (!info) {
    info = {
      signedAt: stat.mtime.toISOString(),
      extensionId: 'unknown',
      version: '1.0.0',
      filename: SIGNED_XPI_FILENAME,
      size: stat.size,
    };
  }

  return { signed: true, info, xpiPath };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatAmoErrorBody(payload: unknown, status: number): string {
  if (!payload || typeof payload !== 'object') {
    return `Mozilla AMO API returned HTTP ${status}.`;
  }
  const obj = payload as Record<string, unknown>;
  if (typeof obj.detail === 'string' && obj.detail) {
    return obj.detail;
  }
  if (typeof obj.error === 'string' && obj.error) {
    return obj.error;
  }
  const parts: string[] = [];
  for (const [key, val] of Object.entries(obj)) {
    if (typeof val === 'string') {
      parts.push(`${key}: ${val}`);
    } else if (Array.isArray(val)) {
      parts.push(`${key}: ${val.map((v) => String(v)).join('; ')}`);
    }
  }
  return parts.length > 0
    ? parts.join(' | ')
    : `Mozilla AMO API returned HTTP ${status}.`;
}

export async function signFirefoxExtensionWithAmo(
  options: SignFirefoxOptions
): Promise<{ xpiBuffer: Buffer; info: SignedFirefoxInfo }> {
  const issuer = options.issuer.trim();
  const secret = options.secret.trim();
  if (!issuer || !secret) {
    throw new Error('AMO JWT Issuer and JWT Secret are required.');
  }

  const fetchImpl = options.fetchImpl || fetch;
  const pollIntervalMs = options.pollIntervalMs ?? 2000;
  const timeoutMs = options.timeoutMs ?? 90000;
  const deadline = Date.now() + timeoutMs;

  const dataDir = path.resolve(options.dataDir);
  const extensionId = resolveOrCreateInstanceAddonId(
    dataDir,
    options.extensionId
  );

  const { zipBuffer, version } = buildFirefoxZipBuffer({
    extensionRoot: options.extensionRoot,
    amoReady: true,
    extensionId,
    version: options.version,
  });

  // 1. Upload unsigned zip to AMO upload endpoint
  const form = new FormData();
  form.append(
    'upload',
    new Blob([new Uint8Array(zipBuffer)], { type: 'application/zip' }),
    'kliento-firefox.zip'
  );
  form.append('channel', 'unlisted');

  const uploadRes = await fetchImpl(`${AMO_API_BASE}/addons/upload/`, {
    method: 'POST',
    headers: {
      Authorization: `JWT ${createAmoJwt(issuer, secret)}`,
    },
    body: form,
  });

  const uploadJson = (await uploadRes.json().catch(() => ({}))) as {
    uuid?: string;
    detail?: string;
  };
  if (!uploadRes.ok || !uploadJson.uuid) {
    throw new Error(formatAmoErrorBody(uploadJson, uploadRes.status));
  }
  const uploadUuid = uploadJson.uuid;

  // 2. Poll upload validation status
  while (true) {
    if (Date.now() > deadline) {
      throw new Error('Timed out waiting for Mozilla AMO validation.');
    }

    const statusRes = await fetchImpl(
      `${AMO_API_BASE}/addons/upload/${encodeURIComponent(uploadUuid)}/`,
      {
        headers: {
          Authorization: `JWT ${createAmoJwt(issuer, secret)}`,
        },
      }
    );
    const statusJson = (await statusRes.json().catch(() => ({}))) as {
      processed?: boolean;
      valid?: boolean;
      validation?: {
        messages?: Array<{ type?: string; message?: string }>;
      };
    };

    if (!statusRes.ok) {
      throw new Error(formatAmoErrorBody(statusJson, statusRes.status));
    }

    if (statusJson.processed) {
      if (!statusJson.valid) {
        const errors = (statusJson.validation?.messages || [])
          .filter((m) => m.type === 'error')
          .map((m) => m.message)
          .filter(Boolean);
        throw new Error(
          errors.length > 0
            ? `AMO validation failed: ${errors.join('; ')}`
            : 'Mozilla AMO validation rejected the extension package.'
        );
      }
      break;
    }

    await sleep(pollIntervalMs);
  }

  // 3. Create or update unlisted add-on on AMO
  const submitRes = await fetchImpl(
    `${AMO_API_BASE}/addons/addon/${encodeURIComponent(extensionId)}/`,
    {
      method: 'PUT',
      headers: {
        Authorization: `JWT ${createAmoJwt(issuer, secret)}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        version: {
          upload: uploadUuid,
          channel: 'unlisted',
        },
      }),
    }
  );

  const submitJson = (await submitRes.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  if (!submitRes.ok) {
    throw new Error(formatAmoErrorBody(submitJson, submitRes.status));
  }

  // 4. Poll until Mozilla marks the unlisted file signed ("public" with download URL)
  let downloadUrl = '';
  const initialVersion = submitJson.latest_unlisted_version as
    | { file?: { status?: string; url?: string } }
    | undefined;
  if (
    initialVersion?.file?.status === 'public' &&
    typeof initialVersion.file.url === 'string'
  ) {
    downloadUrl = initialVersion.file.url;
  }

  while (!downloadUrl) {
    if (Date.now() > deadline) {
      throw new Error(
        'Mozilla AMO accepted the upload, but automated signing did not finish within 90 seconds. Check your AMO Developer Hub.'
      );
    }

    await sleep(pollIntervalMs);

    const addonRes = await fetchImpl(
      `${AMO_API_BASE}/addons/addon/${encodeURIComponent(extensionId)}/`,
      {
        headers: {
          Authorization: `JWT ${createAmoJwt(issuer, secret)}`,
        },
      }
    );
    const addonJson = (await addonRes.json().catch(() => ({}))) as {
      latest_unlisted_version?: {
        file?: { status?: string; url?: string };
      };
    };

    if (!addonRes.ok) {
      throw new Error(formatAmoErrorBody(addonJson, addonRes.status));
    }

    const file = addonJson.latest_unlisted_version?.file;
    if (file?.status === 'disabled') {
      throw new Error(
        'Mozilla AMO disabled or rejected this unlisted build during review.'
      );
    }
    if (file?.status === 'public' && typeof file.url === 'string' && file.url) {
      downloadUrl = file.url;
      break;
    }
  }

  // 5. Download the signed .xpi artifact
  const xpiRes = await fetchImpl(downloadUrl, {
    headers: {
      Authorization: `JWT ${createAmoJwt(issuer, secret)}`,
    },
  });
  if (!xpiRes.ok) {
    throw new Error(`Failed to download signed XPI from Mozilla (HTTP ${xpiRes.status}).`);
  }

  const xpiBuffer = Buffer.from(await xpiRes.arrayBuffer());
  if (
    xpiBuffer.length < 4 ||
    xpiBuffer.subarray(0, 2).toString('ascii') !== 'PK'
  ) {
    throw new Error('Downloaded XPI artifact is not a valid ZIP/XPI archive.');
  }

  // 6. Save signed XPI and metadata into DATA_DIR
  fs.mkdirSync(dataDir, { recursive: true });
  const xpiPath = path.join(dataDir, SIGNED_XPI_FILENAME);
  const metaPath = path.join(dataDir, SIGNED_META_FILENAME);

  const info: SignedFirefoxInfo = {
    signedAt: new Date().toISOString(),
    extensionId,
    version,
    filename: SIGNED_XPI_FILENAME,
    size: xpiBuffer.length,
  };

  fs.writeFileSync(xpiPath, xpiBuffer);
  fs.writeFileSync(metaPath, JSON.stringify(info, null, 2) + '\n', 'utf8');

  return { xpiBuffer, info };
}
