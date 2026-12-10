import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildFirefoxZipBuffer,
  createAmoJwt,
  getSignedFirefoxStatus,
  isValidGeckoId,
  prepareFirefoxManifestForAmo,
  signFirefoxExtensionWithAmo,
} from './amo.ts';
import { createZipArchive } from './zip.ts';

test('createAmoJwt creates valid HS256 JWT with expected claims', () => {
  const token = createAmoJwt('user:12345:67', 'super-secret-key', 1700000000);
  const parts = token.split('.');
  assert.equal(parts.length, 3);

  const header = JSON.parse(
    Buffer.from(parts[0], 'base64url').toString('utf8')
  );
  const payload = JSON.parse(
    Buffer.from(parts[1], 'base64url').toString('utf8')
  );

  assert.equal(header.alg, 'HS256');
  assert.equal(header.typ, 'JWT');
  assert.equal(payload.iss, 'user:12345:67');
  assert.equal(payload.iat, 1700000000);
  assert.equal(payload.exp, 1700000120);
  assert.ok(typeof payload.jti === 'string' && payload.jti.length > 0);

  const expectedSig = crypto
    .createHmac('sha256', 'super-secret-key')
    .update(`${parts[0]}.${parts[1]}`)
    .digest('base64url');
  assert.equal(parts[2], expectedSig);
});

test('prepareFirefoxManifestForAmo injects data_collection_permissions, 140.0 min version, and unique ID', () => {
  const raw = JSON.stringify({
    manifest_version: 3,
    name: 'Kliento',
    version: '1.0.0',
    browser_specific_settings: {
      gecko: {
        id: 'kliento@selfhosted.addons',
        strict_min_version: '140.0',
      },
    },
  });

  const { manifestBuffer, extensionId, version } =
    prepareFirefoxManifestForAmo(raw);
  assert.equal(version, '1.0.0');
  assert.notEqual(extensionId, 'kliento@selfhosted.addons');
  assert.equal(isValidGeckoId(extensionId), true);

  const prepared = JSON.parse(manifestBuffer.toString('utf8'));
  assert.equal(prepared.browser_specific_settings.gecko.strict_min_version, '140.0');
  assert.deepEqual(
    prepared.browser_specific_settings.gecko.data_collection_permissions,
    { required: ['none'] }
  );
});

test('buildFirefoxZipBuffer builds valid ZIP for both standard and AMO-ready bundles', () => {
  const std = buildFirefoxZipBuffer({ amoReady: false });
  assert.equal(std.zipBuffer.subarray(0, 2).toString('ascii'), 'PK');
  assert.equal(std.extensionId, 'kliento@selfhosted.addons');

  const amo = buildFirefoxZipBuffer({
    amoReady: true,
    extensionId: 'kliento-test@example.org',
  });
  assert.equal(amo.zipBuffer.subarray(0, 2).toString('ascii'), 'PK');
  assert.equal(amo.extensionId, 'kliento-test@example.org');
});

test('signFirefoxExtensionWithAmo uploads, polls, submits, downloads signed XPI, and persists metadata', async () => {
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kliento-amo-'));
  try {
    const fakeSignedXpi = createZipArchive([
      { name: 'META-INF/mozilla.rsa', data: Buffer.from('signed') },
      { name: 'manifest.json', data: Buffer.from('{}') },
    ]);

    const calls: string[] = [];
    let uploadPolls = 0;
    let addonPolls = 0;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method || 'GET';
      calls.push(`${method} ${url}`);

      if (url.endsWith('/api/v5/addons/upload/') && method === 'POST') {
        return new Response(JSON.stringify({ uuid: 'upload-uuid-123' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.includes('/api/v5/addons/upload/upload-uuid-123/')) {
        uploadPolls += 1;
        return new Response(
          JSON.stringify({
            processed: uploadPolls >= 2,
            valid: uploadPolls >= 2,
            validation: { messages: [] },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (
        url.includes('/api/v5/addons/addon/') &&
        method === 'PUT'
      ) {
        return new Response(
          JSON.stringify({
            latest_unlisted_version: {
              file: { status: 'unreviewed', url: '' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (
        url.includes('/api/v5/addons/addon/') &&
        method === 'GET'
      ) {
        addonPolls += 1;
        return new Response(
          JSON.stringify({
            latest_unlisted_version: {
              file: {
                status: addonPolls >= 2 ? 'public' : 'unreviewed',
                url:
                  addonPolls >= 2
                    ? 'https://addons.mozilla.org/firefox/downloads/file/999/kliento.xpi'
                    : '',
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/kliento.xpi')) {
        return new Response(new Uint8Array(fakeSignedXpi), {
          status: 200,
          headers: { 'Content-Type': 'application/x-xpinstall' },
        });
      }

      return new Response('Not Found', { status: 404 });
    };

    const result = await signFirefoxExtensionWithAmo({
      issuer: 'user:123:45',
      secret: 'secret-abc',
      dataDir: tmpDataDir,
      extensionId: 'kliento-unit@example.org',
      fetchImpl: mockFetch,
      pollIntervalMs: 1,
      timeoutMs: 5000,
    });

    assert.equal(result.info.extensionId, 'kliento-unit@example.org');
    assert.equal(result.info.version, '1.0.0');
    assert.equal(result.xpiBuffer.equals(fakeSignedXpi), true);

    const status = getSignedFirefoxStatus(tmpDataDir);
    assert.equal(status.signed, true);
    assert.equal(status.info?.extensionId, 'kliento-unit@example.org');
    assert.equal(fs.existsSync(status.xpiPath), true);
    assert.ok(calls.some((c) => c.startsWith('PUT ')));
  } finally {
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  }
});
