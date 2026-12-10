import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildSeed, writeSeedArtifacts } from './seed-bank.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wrangler = process.env.QUIZ_PARTY_WRANGLER || path.join(root, 'node_modules/wrangler/bin/wrangler.js');
const source = JSON.parse(fs.readFileSync(path.join(root, 'data/packs/builtin-bank.json'), 'utf8'));

function arg(name, args) { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; }
const args = process.argv.slice(2);
if (args.includes('--remote') && args.includes('--local')) throw new Error('Choose exactly one of --local or --remote');
const mode = args.includes('--remote') ? 'remote' : args.includes('--local') ? 'local' : null;
const database = arg('--database', args);
const config = arg('--config', args) || path.join(root, 'worker', mode === 'remote' ? 'wrangler.production.jsonc' : 'wrangler.jsonc');
if (!mode || !database || !fs.existsSync(wrangler) || !fs.existsSync(config))
  throw new Error('Usage: node tools/publish-bank.mjs --local|--remote --database <name>');
const configuration = JSON.parse(fs.readFileSync(config, 'utf8'));
const binding = configuration.d1_databases?.find(item => item.database_name === database || item.binding === database);
if (!binding || (mode === 'remote' && (!binding.database_id || binding.database_id === 'local')))
  throw new Error('The target database is not a configured binding for this publication scope');
const artifact = buildSeed(source);
const stamp = new Date().toISOString().replaceAll(':', '').replaceAll('.', '');
const backupDir = path.join(root, 'private', 'bank-backups', stamp);
fs.mkdirSync(backupDir, { recursive: true });

function run(command, extra = []) {
  const r = spawnSync(process.execPath, [wrangler, 'd1', command, database, `--${mode}`, '--config', config, ...extra], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: process.env });
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || 'wrangler failed').slice(-8000));
  return r.stdout;
}

// Back up both tables before the single whole-file import. Never retry a
// mutation: an ambiguous network result must be diagnosed, not replayed.
run('export', ['--table', 'questions', '--table', 'metadata', '--output', path.join(backupDir, 'bank.sql'), '--skip-confirmation']);
const publicationDir = path.join(root, 'private', 'bank-publications', artifact.manifestHash + '-' + artifact.sqlSha256.slice(0, 12));
writeSeedArtifacts(artifact, publicationDir);
const sqlPath = path.join(publicationDir, 'bank.sql');
const actualSqlSha256 = crypto.createHash('sha256').update(fs.readFileSync(sqlPath)).digest('hex');
if (actualSqlSha256 !== artifact.sqlSha256) throw new Error('Seed artifact changed before publication');
run('execute', ['--file', sqlPath, '--yes']);

const query = 'SELECT (SELECT COUNT(*) FROM questions) AS question_count, (SELECT value FROM metadata WHERE key=\'catalog\') AS catalog_value;';
const raw = run('execute', ['--command', query, '--json']);
let parsed;
try { parsed = JSON.parse(raw); } catch { throw new Error('Unable to parse verification JSON: ' + raw.slice(-2000)); }
const rows = Array.isArray(parsed) ? parsed.flatMap((x) => x.results || []) : (parsed.results || []);
const row = rows.find((x) => Object.hasOwn(x, 'question_count'));
if (!row) throw new Error('Bank verification returned no question_count row');
let catalog;
try { catalog = JSON.parse(row.catalog_value); } catch { throw new Error('Bank verification returned invalid catalog JSON'); }
if (Number(row.question_count) !== artifact.questions || catalog.packIdentity?.fingerprint !== artifact.fingerprint || catalog.seedManifest !== artifact.manifestHash)
  throw new Error('Bank verification mismatch: exact count, fingerprint, or manifest hash differs');
const receipt = { mode, database, config, questions: artifact.questions, fingerprint: artifact.fingerprint, manifestHash: artifact.manifestHash, sqlSha256: artifact.sqlSha256, backupDir, verifiedAt: new Date().toISOString() };
fs.writeFileSync(path.join(root, 'private', 'bank-publish-receipt.json'), JSON.stringify(receipt, null, 2), 'utf8');
console.log(JSON.stringify(receipt));
