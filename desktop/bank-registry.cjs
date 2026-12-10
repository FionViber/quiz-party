'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_FILE_BYTES = 64 * 1024 * 1024;
const MAX_TOTAL_BYTES = 64 * 1024 * 1024;
const MAX_QUESTIONS = 50000;
const MAX_REGISTERED_PATHS = 32;
const SCHEMA_VERSION = 3;

function canonicalPath(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim() || /^\\\\/.test(filePath)) throw new Error('Network paths are not allowed.');
  const resolved = path.resolve(filePath);
  try { return fs.realpathSync.native(resolved); } catch { return resolved; }
}

function entryId(filePath) {
  const canonical = canonicalPath(filePath);
  return `local-${crypto.createHash('sha256').update(process.platform === 'win32' ? canonical.toLowerCase() : canonical, 'utf8').digest('hex').slice(0, 32)}`;
}

function atomicWrite(filePath, value) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const temp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(temp, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(temp, filePath);
  } catch (error) {
    try { fs.rmSync(temp, { force: true }); } catch {}
    throw error;
  }
}

function registryError(code, message, details) { const error = new Error(message); error.code = code; error.details = details; return error; }

function validatePack(pack, bytes = 0, core = null) {
  if (!pack || typeof pack !== 'object' || Array.isArray(pack)) return { code: 'invalid-json', message: 'Bank must be a JSON object.' };
  if (pack.schemaVersion !== SCHEMA_VERSION) return { code: 'schema-version', message: `Expected schemaVersion ${SCHEMA_VERSION}.` };
  if (!Array.isArray(pack.questions)) return { code: 'questions', message: 'Bank questions must be an array.' };
  if (pack.questions.length > MAX_QUESTIONS) return { code: 'question-limit', message: `Bank exceeds ${MAX_QUESTIONS} questions.` };
  if (bytes > MAX_FILE_BYTES) return { code: 'file-size', message: `Bank exceeds ${MAX_FILE_BYTES} byte limit.` };
  if (core && typeof core.validatePack === 'function') {
    const errors = core.validatePack(pack);
    if (Array.isArray(errors) && errors.length) return { code: 'core-validation', message: `${errors.length} schema validation issue(s).` };
  }
  return null;
}

function readBank(filePath, core = null) {
  let canonical;
  try { canonical = canonicalPath(filePath); } catch (error) { return { id: 'invalid', name: path.basename(String(filePath)), path: String(filePath), status: 'invalid', error: { code: 'path', message: error.message } }; }
  let stat;
  try { stat = fs.statSync(canonical); } catch (error) {
    return { id: entryId(canonical), name: path.basename(canonical), path: canonical, status: 'missing', error: { code: 'missing', message: 'Bank file is missing.' } };
  }
  if (!stat.isFile()) return { id: entryId(canonical), name: path.basename(canonical), path: canonical, status: 'invalid', error: { code: 'not-file', message: 'Bank path is not a file.' } };
  if (stat.size > MAX_FILE_BYTES) return { id: entryId(canonical), name: path.basename(canonical), path: canonical, status: 'invalid', error: { code: 'file-size', message: `Bank exceeds ${MAX_FILE_BYTES} byte limit.` } };
  try {
    const bytes = fs.readFileSync(canonical);
    const raw = bytes.toString('utf8').replace(/^\uFEFF/, '');
    const pack = JSON.parse(raw);
    const error = validatePack(pack, bytes.length, core);
    if (error) return { id: entryId(canonical), name: path.basename(canonical), path: canonical, status: 'invalid', error };
    return { id: entryId(canonical), name: path.basename(canonical), path: canonical, status: 'loaded', pack, bytes: bytes.length };
  } catch (error) {
    return { id: entryId(canonical), name: path.basename(canonical), path: canonical, status: 'invalid', error: { code: 'invalid-json', message: 'Bank is not valid JSON.' } };
  }
}

class BankRegistry {
  constructor(options = {}) {
    this.profilePath = path.resolve(options.profilePath || path.join(process.cwd(), 'profile', 'bank-registry.json'));
    this.defaultPath = null;
    this.defaultBankBytes = Number(options.defaultBankBytes) || 0;
    this.defaultQuestionCount = Number(options.defaultQuestionCount) || 0;
    this.core = options.core || require(path.resolve(__dirname, '..', 'src', 'core.js'));
    this.registered = [];
    this.mode = 'merge';
    this.load();
  }

  load() {
    try {
      if (fs.statSync(this.profilePath).size > 64 * 1024) return;
      const saved = JSON.parse(fs.readFileSync(this.profilePath, 'utf8'));
      if (saved && (saved.mode === 'merge' || saved.mode === 'replace') && Array.isArray(saved.paths)) {
        if (saved.paths.length > MAX_REGISTERED_PATHS) return;
        this.mode = saved.mode;
        this.registered = [...new Set(saved.paths.map(canonicalPath))];
      }
    } catch {}
  }

  save() { atomicWrite(this.profilePath, { schemaVersion: 1, mode: this.mode, paths: this.registered }); }

  _evaluate(entries, mode = this.mode, strict = false) {
    let budget = mode === 'merge' ? this.defaultBankBytes : 0;
    let questionCount = mode === 'merge' ? this.defaultQuestionCount : 0;
    const output = [];
    for (const entry of entries) {
      if (entry.status !== 'loaded') { output.push(entry); continue; }
      const nextBudget = budget + (entry.bytes || 0) + 512 * (entry.pack.questions.length + (entry.pack.categories || []).length);
      const nextQuestions = questionCount + entry.pack.questions.length;
      if (nextBudget > MAX_TOTAL_BYTES || nextQuestions > MAX_QUESTIONS) {
        if (strict) return { error: { code: 'library-limit', message: `Banks exceed ${MAX_TOTAL_BYTES} bytes or ${MAX_QUESTIONS} questions.` } };
        output.push({ ...entry, status: 'invalid', error: { code: 'library-limit', message: `Bank skipped because accepted banks exceed ${MAX_TOTAL_BYTES} bytes or ${MAX_QUESTIONS} questions.` }, pack: undefined });
      } else {
        budget = nextBudget; questionCount = nextQuestions; output.push(entry);
      }
    }
    return { entries: output, budget, questionCount };
  }

  _library() {
    const unique = [...new Set(this.registered)];
    if (unique.length > MAX_REGISTERED_PATHS) return { mode: this.mode, entries: [], error: { code: 'path-limit', message: `At most ${MAX_REGISTERED_PATHS} banks may be registered.` } };
    return { mode: this.mode, entries: this._evaluate(unique.map(filePath => readBank(filePath, this.core))).entries };
  }

  library() { return this._library(); }

  select(mode, paths) {
    if (mode !== 'merge' && mode !== 'replace') throw new TypeError('mode must be merge or replace');
    let selected;
    try { selected = [...new Set((paths || []).map(canonicalPath))]; } catch (error) { return { cancelled: false, library: this.library(), rejected: [{ status: 'invalid', error: { code: 'path', message: error.message } }] }; }
    const union = mode === 'replace' ? selected : [...new Set([...this.registered, ...selected])];
    if (union.length > MAX_REGISTERED_PATHS) return { cancelled: false, library: this.library(), rejected: [{ status: 'invalid', error: { code: 'path-limit', message: `At most ${MAX_REGISTERED_PATHS} banks may be registered.` } }] };
    let inputBytes = mode === 'merge' ? this.defaultBankBytes : 0;
    for (const filePath of selected) {
      try { inputBytes += fs.statSync(filePath).size; } catch {}
      if (inputBytes > MAX_TOTAL_BYTES) return { cancelled: false, library: this.library(), rejected: [{ status: 'invalid', error: { code: 'library-limit', message: `Selected banks exceed ${MAX_TOTAL_BYTES} bytes.` } }] };
    }
    const checked = selected.map(filePath => readBank(filePath, this.core));
    const usable = checked.filter(entry => entry.status === 'loaded');
    if (usable.length !== checked.length) return { cancelled: false, library: this.library(), rejected: checked };
    const evaluated = this._evaluate(union.map(filePath => readBank(filePath, this.core)), mode, true);
    if (evaluated.error) return { cancelled: false, library: this.library(), rejected: [{ status: 'invalid', error: evaluated.error }] };
    const oldMode = this.mode;
    const oldPaths = this.registered;
    this.mode = mode;
    this.registered = mode === 'replace' ? selected : [...new Set([...this.registered, ...selected])];
    try { this.save(); } catch {
      this.mode = oldMode;
      this.registered = oldPaths;
      throw registryError('persistence-failed', 'Unable to save bank registry.', checked.map(({ name, error }) => ({ name, ...(error || {}) })));
    }
    return { cancelled: false, library: this.library(), rejected: [] };
  }

  remove(id) {
    const oldPaths = this.registered;
    this.registered = this.registered.filter(filePath => entryId(filePath) !== id);
    try { this.save(); } catch { this.registered = oldPaths; throw registryError('persistence-failed', 'Unable to save bank registry.'); }
    return this.library();
  }
  reset() {
    const oldMode = this.mode; const oldPaths = this.registered;
    this.mode = 'merge'; this.registered = [];
    try { this.save(); } catch { this.mode = oldMode; this.registered = oldPaths; throw registryError('persistence-failed', 'Unable to save bank registry.'); }
    return this.library();
  }
}

module.exports = { BankRegistry, atomicWrite, canonicalPath, entryId, readBank, validatePack, MAX_FILE_BYTES, MAX_TOTAL_BYTES, MAX_QUESTIONS, MAX_REGISTERED_PATHS };
