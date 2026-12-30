/* Offline desktop question-bank composition.  Deliberately dependency-light so
 * the same implementation can run in the renderer and in node tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NeoBankLibrary = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const LANGUAGES = ['en', 'zh-Hans', 'zh-Hant'];
  const ID = /^[A-Za-z0-9._-]{1,120}$/;
  const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  const ordered = value => Array.isArray(value) ? '[' + value.map(ordered).join(',') + ']' : object(value) ? '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + ordered(value[k])).join(',') + '}' : JSON.stringify(value);
  function hash(text) { let a = 2166136261, b = 0x811c9dc7; for (let i = 0; i < text.length; i++) { const n = text.charCodeAt(i); a = Math.imul(a ^ n, 16777619); b = Math.imul(b ^ n, 2246822519); } return (a >>> 0).toString(16).padStart(8, '0') + '-' + (b >>> 0).toString(16).padStart(8, '0'); }
  function fingerprint(pack, Archive) { return Archive?.fingerprint ? Archive.fingerprint(pack) : hash(ordered(pack)); }
  function namespaced(entryId, original, kind) {
    const raw = String(original || 'item');
    const prefix = 'local-' + hash(String(entryId) + ':' + kind + ':' + raw) + '-';
    const readable = raw.replace(/[^A-Za-z0-9._-]/g, '-');
    return (prefix + readable).slice(0, 120);
  }
  function sanitizeProvenance(value) {
    if (Array.isArray(value)) return value.map(sanitizeProvenance);
    if (!object(value)) return value;
    const out = {};
    Object.keys(value).forEach(key => {
      if (/^(?:path|filePath|absolutePath|sourcePath|localPath)$/i.test(key)) return;
      out[key] = sanitizeProvenance(value[key]);
    });
    return out;
  }
  function localPack(entry, Archive) {
    const source = clone(entry.pack), categoryMap = new Map();
    source.id = namespaced(entry.id, source.id, 'pack');
    source.categories = (source.categories || []).map(category => {
      const id = namespaced(entry.id, category.id, 'category'); categoryMap.set(category.id, id);
      return {...category, id};
    });
    source.questions = (source.questions || []).map(question => {
      const q = {...question, id: namespaced(entry.id, question.id, 'question'), originalId: question.originalId || question.id, categoryId: categoryMap.get(question.categoryId) || namespaced(entry.id, question.categoryId, 'category')};
      if (q.provenance) q.provenance = sanitizeProvenance(q.provenance);
      return q;
    });
    return source;
  }
  function title() { return {en: 'Default + Local question bank', 'zh-Hans': '默认 + 本地题库', 'zh-Hant': '預設 + 本地題庫'}; }
  function localTitle() { return {en: 'Local question bank', 'zh-Hans': '本地题库', 'zh-Hant': '本地題庫'}; }
  function compose(builtins, library, Core, Archive) {
    const sources = Array.isArray(builtins) ? builtins.filter(Boolean) : [];
    const defaultPack = sources[0] || null;
    const mode = library?.mode === 'replace' ? 'replace' : 'merge';
    const entries = Array.isArray(library?.entries) ? library.entries : [];
    let base = mode === 'merge' ? defaultPack : null;
    const seen = new Set(), loaded = [];
    const issues = [];
    for (const entry of entries) {
      if (!entry || typeof entry.id !== 'string' || !ID.test(entry.id)) { issues.push({id: entry?.id, code: 'entryId'}); continue; }
      if (entry.status !== 'loaded' || !entry.pack) { if (entry?.error) issues.push({id: entry.id, ...entry.error}); continue; }
      const pack = entry.pack;
      if (Array.isArray(pack.questions) && pack.questions.length > 50000) { issues.push({id: entry.id, code: 'questionLimit'}); continue; }
      if (pack.schemaVersion !== 3 || (Core?.validatePack && Core.validatePack(pack).length)) { issues.push({id: entry.id, code: 'invalid'}); continue; }
      if (base && !seen.size) seen.add(fingerprint(base, Archive));
      const fp = fingerprint(pack, Archive); if (seen.has(fp)) continue; seen.add(fp);
      loaded.push({entry, pack});
    }
    if (!base && !loaded.length) {
      base = defaultPack;
      if (base) issues.push({code: 'replaceEmptyFallback'});
    }
    if (!loaded.length && defaultPack) return {pack: clone(defaultPack), loadedCount: 0, issues};
    const categories = [], questions = [], sourcePacks = [];
    if (base) { categories.push(...clone(base.categories || [])); questions.push(...clone(base.questions || [])); sourcePacks.push(base); }
    for (const item of loaded) {
      const transformed = localPack(item.entry, Archive);
      categories.push(...transformed.categories);
      questions.push(...transformed.questions);
      sourcePacks.push(transformed);
    }
    if (questions.length > 50000) {
      issues.push({code: 'questionLimit', message: 'Merged question limit is 50,000.'});
      return defaultPack ? {pack: clone(defaultPack), loadedCount: 0, issues} : {pack: null, loadedCount: 0, issues};
    }
    const estimatedBytes = (value => { try { return typeof TextEncoder === 'function' ? new TextEncoder().encode(JSON.stringify(value)).length : JSON.stringify(value).length * 2; } catch (_) { return Number.MAX_SAFE_INTEGER; } })(sourcePacks) + questions.length * 256 + categories.length * 128 + 4096;
    if (estimatedBytes > 64 * 1024 * 1024) {
      issues.push({code: 'desktopSizeLimit', message: 'The active desktop bank exceeds 64 MiB.'});
      return defaultPack ? {pack: clone(defaultPack), loadedCount: 0, issues} : {pack: null, loadedCount: 0, issues};
    }
    const categoryIds = new Set(), questionIds = new Set();
    for (const category of categories) { if (!ID.test(category.id) || categoryIds.has(category.id)) issues.push({code: 'categoryCollision', id: category.id}); categoryIds.add(category.id); }
    for (const question of questions) { if (!ID.test(question.id) || questionIds.has(question.id) || !categoryIds.has(question.categoryId)) issues.push({code: 'questionCollision', id: question.id}); questionIds.add(question.id); }
    if (issues.some(issue => /Collision|entryId/.test(issue.code || ''))) return defaultPack ? {pack: clone(defaultPack), loadedCount: 0, issues} : {pack: null, loadedCount: 0, issues};
    if (!sourcePacks.length) return {pack: null, loadedCount: 0, issues: issues.concat({code: 'noBank'} )};
    const isLocalOnly = !base;
    const pack = clone(sourcePacks[0]);
    pack.id = defaultPack ? defaultPack.id : 'local-bank';
    pack.title = base && loaded.length ? title() : (isLocalOnly ? localTitle() : clone(base.title));
    pack.categories = categories;
    pack.questions = questions;
    pack.version = 'desktop-' + hash(sourcePacks.map(p => fingerprint(p, Archive)).join('|'));
    pack.description = base && loaded.length ? {en: 'Default and local question banks.', 'zh-Hans': '默认题库与本地题库。', 'zh-Hant': '預設題庫與本地題庫。'} : clone(pack.description);
    if (Core?.validatePack) {
      const validation = Core.validatePack(pack);
      if (validation.length) return defaultPack ? {pack: clone(defaultPack), loadedCount: 0, issues: issues.concat(validation.map(error => ({code: 'invalidComposite', error})))} : {pack: null, loadedCount: 0, issues: issues.concat(validation.map(error => ({code: 'invalidComposite', error})))};
    }
    return {pack, loadedCount: loaded.reduce((n, x) => n + (x.pack.questions || []).length, 0), issues};
  }
  return {compose, namespaced, fingerprint};
});
