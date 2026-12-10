import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildOfflinePage } from './offline-page.mjs';
import { encryptEnvelope, decryptEnvelope, generateSigningKey } from './admin-crypto.mjs';

function arg(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : null;
}

const sourceRoot = resolve(arg('--source') || process.cwd());
const adminScriptPath = resolve(arg('--admin-script') || join(sourceRoot, 'online/admin.js'));
const outputDir = resolve(arg('--output') || join(sourceRoot, 'dist'));
const publicKeyPath = resolve(arg('--public-key') || join(outputDir, 'admin-public-jwk.json'));
if (!arg('--source') || !arg('--admin-script') || !arg('--output')) {
  throw new Error(
    'Usage: build-admin.mjs --source ROOT --admin-script FILE --output DIR --public-key FILE'
  );
}

const password = readFileSync(0, 'utf8').replace(/\r?\n$/, '');
if (!password) throw new Error('Administrator password must be provided through stdin');
mkdirSync(outputDir, { recursive: true });
const page = buildOfflinePage(sourceRoot);
{
  const previousPath = join(outputDir, 'admin.enc.json');
  const previousScript = join(outputDir, 'admin.enc.js');
  let keys;
  if (
    (existsSync(previousPath) || existsSync(previousScript)) &&
    !process.argv.includes('--rotate-credential')
  ) {
    let previousEnvelope;
    if (existsSync(previousPath)) previousEnvelope = JSON.parse(readFileSync(previousPath, 'utf8'));
    else {
      const script = readFileSync(previousScript, 'utf8').trim();
      const prefix = 'window.QuizEncryptedAdmin=';
      if (!script.startsWith(prefix) || !script.endsWith(';'))
        throw new Error('Invalid previous administrator script');
      previousEnvelope = JSON.parse(script.slice(prefix.length, -1));
    }
    const previous = await decryptEnvelope(previousEnvelope, password);
    const privateKeyJwk = previous.adminPrivateKeyJwk;
    if (!privateKeyJwk?.d) throw new Error('Previous administrator credential is missing');
    const { d: _private, ...publicParts } = privateKeyJwk;
    keys = { privateKeyJwk, publicKeyJwk: { ...publicParts, key_ops: ['verify'] } };
  } else keys = await generateSigningKey();
  const envelope = await encryptEnvelope(
    {
      offlineHtml: page,
      adminScript: readFileSync(adminScriptPath, 'utf8'),
      adminPrivateKeyJwk: keys.privateKeyJwk
    },
    password
  );
  writeFileSync(join(outputDir, 'admin.enc.json'), JSON.stringify(envelope) + '\n', 'utf8');
  writeFileSync(
    join(outputDir, 'admin.enc.js'),
    `window.QuizEncryptedAdmin=${JSON.stringify(envelope)};\n`,
    'utf8'
  );
  writeFileSync(publicKeyPath, JSON.stringify(keys.publicKeyJwk) + '\n', 'utf8');
}
