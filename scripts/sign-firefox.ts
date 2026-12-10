import 'dotenv/config';
import path from 'node:path';
import { signFirefoxExtensionWithAmo } from '../server/amo.ts';

async function main() {
  const issuer = (process.env.AMO_JWT_ISSUER || '').trim();
  const secret = (process.env.AMO_JWT_SECRET || '').trim();
  const extensionId = (process.env.AMO_EXTENSION_ID || '').trim() || undefined;
  const dataDir = path.resolve(process.env.DATA_DIR || './data');

  if (!issuer || !secret) {
    console.error(
      'Missing AMO_JWT_ISSUER or AMO_JWT_SECRET. Create API keys at https://addons.mozilla.org/developers/addon/api/key/ and set them in .env or environment variables.'
    );
    process.exit(1);
  }

  console.log('Submitting Kliento Firefox extension to Mozilla AMO (unlisted channel)...');
  const { info } = await signFirefoxExtensionWithAmo({
    issuer,
    secret,
    dataDir,
    extensionId,
  });

  console.log(`Signed XPI ready: ${path.join(dataDir, info.filename)}`);
  console.log(`Extension ID: ${info.extensionId} (version ${info.version})`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
