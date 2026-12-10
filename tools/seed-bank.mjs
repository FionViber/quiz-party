import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import Core from '../src/core.js';
import Categories from '../src/category-filter.js';
import Archive from '../src/archive.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sql = (value) => (value == null ? 'NULL' : "'" + String(value).replaceAll("'", "''") + "'");

export function buildSeed(source) {
  const issues = Core.validatePack(source);
  if (issues.length) throw new Error('Invalid bank: ' + JSON.stringify(issues.slice(0, 3)));
  const pack = Core.normalizePack(source), groups = Categories.listGroups(pack);
  const manifestHash = crypto.createHash('sha256').update(JSON.stringify(pack)).digest('hex');
  const meta = {
    packIdentity: { id: pack.id, version: pack.version, schemaVersion: pack.schemaVersion, fingerprint: Archive.fingerprint(pack) },
    categories: groups.map((g) => ({ id: g.id, labels: g.labels, name: g.labels, count: g.count })),
    seedManifest: manifestHash
  };
  const lines = ['DELETE FROM questions;'];
  for (const q of pack.questions) {
    const group = Categories.groupForQuestion(pack, q);
    lines.push('INSERT INTO questions(id,category_group,difficulty,formats,open_points,tag,content) VALUES(' +
      [q.id, group.id, q.difficulty, JSON.stringify(Core.forms(q)), q.openPoints, JSON.stringify(group.labels), JSON.stringify(q)].map(sql).join(',') + ');');
  }
  // Catalog is the publication marker and is written only after every row.
  const catalogSql = 'INSERT OR REPLACE INTO metadata(key,value) VALUES(' + sql('catalog') + ',' + sql(JSON.stringify(meta)) + ');';
  const sqlTemplate = lines.concat(catalogSql).join('\n') + '\n';
  const sqlSha256 = crypto.createHash('sha256').update(sqlTemplate).digest('hex');
  return { sql: sqlTemplate, catalog: meta, manifestHash, sqlSha256, questions: pack.questions.length, categories: groups.length, fingerprint: meta.packIdentity.fingerprint };
}

export function writeSeedArtifacts(artifact, outputDir = path.join(root, 'private')) {
  fs.mkdirSync(outputDir, { recursive: true });
  const suffix = `${process.pid}-${Date.now()}`;
  const files = [
    [path.join(outputDir, `.bank.sql.${suffix}.tmp`), path.join(outputDir, 'bank.sql'), artifact.sql],
    [path.join(outputDir, `.catalog.json.${suffix}.tmp`), path.join(outputDir, 'catalog.json'), JSON.stringify(artifact.catalog)],
    [path.join(outputDir, `.seed-manifest.json.${suffix}.tmp`), path.join(outputDir, 'seed-manifest.json'), JSON.stringify({ manifestHash: artifact.manifestHash, sqlSha256: artifact.sqlSha256, questions: artifact.questions, categories: artifact.categories, fingerprint: artifact.fingerprint })]
  ];
  for (const [tmp, target, content] of files) {
    fs.writeFileSync(tmp, content, 'utf8');
    try { fs.renameSync(tmp, target); }
    catch (e) {
      if (e.code === 'EEXIST' || e.code === 'EPERM') {
        if (fs.readFileSync(target, 'utf8') === content) { fs.rmSync(tmp, { force: true }); continue; }
        fs.rmSync(tmp, { force: true });
        throw new Error(`Refusing non-atomic replacement of ${target}`);
      }
      fs.rmSync(tmp, { force: true });
      throw e;
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const source = JSON.parse(fs.readFileSync(path.join(root, 'data/packs/builtin-bank.json'), 'utf8'));
  const artifact = buildSeed(source);
  writeSeedArtifacts(artifact);
  console.log(JSON.stringify({ questions: artifact.questions, categories: artifact.categories, fingerprint: artifact.fingerprint, manifestHash: artifact.manifestHash }));
}
