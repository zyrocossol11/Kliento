import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { createZipArchive } from './zip';

test('createZipArchive produces a valid PKZIP buffer with local and central headers', () => {
  const payload = Buffer.from('{"manifest_version":3}', 'utf8');
  const archive = createZipArchive([
    { name: 'manifest.json', data: payload },
    { name: 'icons/icon-16.png', data: Buffer.from([1, 2, 3, 4]) },
  ]);

  // Local file header signature PK\x03\x04
  assert.equal(archive.readUInt32LE(0), 0x04034b50);
  // End of central directory signature PK\x05\x06 at tail (no zip comment)
  assert.equal(archive.readUInt32LE(archive.length - 22), 0x06054b50);
  assert.equal(archive.readUInt16LE(archive.length - 14), 2); // total entries

  // Verify first entry compressed bytes inflate back to original payload
  const nameLen = archive.readUInt16LE(26);
  const compSize = archive.readUInt32LE(18);
  const compData = archive.subarray(30 + nameLen, 30 + nameLen + compSize);
  assert.equal(zlib.inflateRawSync(compData).toString('utf8'), '{"manifest_version":3}');
});
