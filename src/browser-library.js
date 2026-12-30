/* Browser question-bank registry. Remember readable handles and keep a local copy for other browsers. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.NeoBrowserLibrary = factory(root);
})(typeof self === 'object' ? self : globalThis, function (root) {
  'use strict';
  const MAX_FILE_BYTES = 64 * 1024 * 1024;
  const MAX_TOTAL_BYTES = 64 * 1024 * 1024;
  const MAX_QUESTIONS = 50000;
  const MAX_ENTRIES = 32;
  const DB_VERSION = 1;
  const STORE = 'registry';
  const keyOf = value => String(value || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  const error = (code, message, details) => Object.assign(new Error(message || code), { code, details });
  const bytes = value => new TextEncoder().encode(JSON.stringify(value)).byteLength;
  const fingerprint = (pack, archive) => archive?.fingerprint ? archive.fingerprint(pack) : JSON.stringify(pack);

  function validate(pack, core, size) {
    if (!pack || typeof pack !== 'object' || Array.isArray(pack)) return { code: 'invalid-json', message: 'Bank must be an object.' };
    if (pack.schemaVersion !== 3) return { code: 'schema-version', message: 'Expected schemaVersion 3.' };
    if (!Array.isArray(pack.questions)) return { code: 'questions', message: 'Questions must be an array.' };
    if (pack.questions.length > MAX_QUESTIONS) return { code: 'question-limit', message: 'Question limit exceeded.' };
    if (size > MAX_FILE_BYTES) return { code: 'file-size', message: 'File size limit exceeded.' };
    const failures = core?.validatePack?.(pack) || [];
    return failures.length ? { code: 'core-validation', message: 'Bank schema validation failed.', details: failures } : null;
  }

  // Close every connection, including delayed opens after a timeout.
  async function access(idb, name, value) {
    const writing = value !== undefined;
    return new Promise((resolve, reject) => {
      let db, tx, done = false;
      function finish(cause, result) {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        db?.close();
        if (cause) reject(error(writing ? 'persistence-failed' : 'library-storage-failed', '', cause));
        else resolve(result);
      }
      const timer = typeof setTimeout === 'function' && setTimeout(() => {
        try { tx?.abort(); } catch {}
        finish(new Error('Storage timeout'));
      }, 6000);
      try {
        const request = idb.open(name, DB_VERSION);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
        };
        request.onblocked = request.onerror = () => finish(new Error('Storage unavailable'));
        request.onsuccess = () => {
          db = request.result;
          if (done) return db.close();
          try {
            tx = db.transaction(STORE, writing ? 'readwrite' : 'readonly');
            const store = tx.objectStore(STORE);
            tx.onabort = tx.onerror = () => finish(tx.error || new Error('Storage failed'));
            if (writing) {
              tx.oncomplete = () => finish(null);
              store.put(value, STORE);
            } else {
              const read = store.get(STORE);
              read.onsuccess = () => finish(null, read.result);
              read.onerror = () => finish(read.error);
            }
          } catch (e) { finish(e); }
        };
      } catch (e) { finish(e); }
    });
  }

  function create(options = {}) {
    const host = options.root || root;
    const dbName = 'quizparty.browser-banks.v1.' + String(options.namespace || 'default');
    const {core, archive, defaultPack} = options;
    let defaultSize;
    const storage = value => access(options.indexedDB || host.indexedDB, dbName, value);
    const exclusive = fn => host.navigator?.locks ? host.navigator.locks.request(dbName, fn) : fn();
    const invalid = (item, code) => ({
      id: item.id, name: item.name, status: code === 'missing' ? 'missing' : 'invalid', error: {code}
    });
    async function readState() {
      const value = await storage();
      if (!value) return {mode:'merge', entries:[]};
      if (!['merge','replace'].includes(value.mode) || !Array.isArray(value.entries) || value.entries.length > MAX_ENTRIES)
        throw error('library-storage-failed');
      return value;
    }
    async function save(state) {
      try { await storage(state); }
      catch (e) {
        if (e.details?.name !== 'DataCloneError') throw e;
        // Some browsers allow file picking but not storing file handles.
        await storage({mode:state.mode, entries:state.entries.map(({handle, ...entry}) => entry)});
      }
    }
    async function readFile(source, old) {
      const handle = typeof source?.getFile === 'function' ? source : null;
      const item = {id:old?.id, name:source?.name || old?.name || 'bank.json'};
      try {
        const file = handle ? await handle.getFile() : source;
        if (!file || typeof file.text !== 'function') return invalid(item, 'not-file');
        if (file.size > MAX_FILE_BYTES) return invalid(item, 'file-size');
        const text = await file.text();
        const size = file.size ?? new TextEncoder().encode(text).byteLength;
        const pack = JSON.parse(text.replace(/^\uFEFF/, ''));
        const failure = validate(pack, core, size);
        if (failure) return invalid(item, failure.code);
        const fp = fingerprint(pack, archive);
        return {...item, id:item.id || 'browser-' + keyOf(fp), name:file.name || item.name,
          status:'loaded', pack, bytes:size, fingerprint:fp, handle};
      } catch (e) {
        return invalid(item, e.name === 'NotFoundError' ? 'missing' : e.name === 'SyntaxError' ? 'invalid-json' : 'not-file');
      }
    }
    async function refresh(entry) {
      if (entry.handle?.queryPermission) {
        try {
          if (await entry.handle.queryPermission({mode:'read'}) === 'granted') return readFile(entry.handle, entry);
        } catch {} // Permission was revoked. Use the last imported copy without prompting.
      }
      const failure = validate(entry.pack, core, entry.bytes);
      return failure ? invalid(entry, failure.code) : entry;
    }
    async function evaluate(state, reload = true) {
      let size = state.mode === 'merge' && defaultPack && state.entries.length ? (defaultSize ??= bytes(defaultPack)) : 0;
      let count = state.mode === 'merge' ? defaultPack?.questions.length || 0 : 0;
      const entries = [];
      for (const saved of state.entries) {
        const item = reload ? await refresh(saved) : saved;
        const {handle, ...entry} = item;
        if (entry.status === 'loaded') {
          const extra = entry.bytes + 512 * (entry.pack.questions.length + (entry.pack.categories || []).length);
          if (size + extra > MAX_TOTAL_BYTES || count + entry.pack.questions.length > MAX_QUESTIONS) {
            entries.push(invalid(entry, 'library-limit'));
            continue;
          }
          size += extra;
          count += entry.pack.questions.length;
        }
        entries.push(entry);
      }
      return {mode:state.mode, entries};
    }
    async function getLibrary() { return evaluate(await readState()); }
    async function pickFiles() {
      if (typeof host.showOpenFilePicker === 'function') {
        try {
          return await host.showOpenFilePicker({multiple:true, types:[
            {description:'JSON', accept:{'application/json':['.json']}}
          ]});
        } catch (e) {
          if (e.name === 'AbortError') return null;
          if (e.name !== 'SecurityError' && e.name !== 'NotSupportedError') throw e;
        }
      }
      return new Promise(resolve => {
        const input = host.document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json';
        input.multiple = true;
        const finish = value => { input.remove(); resolve(value); };
        input.addEventListener('change', () => finish(Array.from(input.files || [])), {once:true});
        input.addEventListener('cancel', () => finish(null), {once:true});
        input.click();
      });
    }
    async function selectBanks(mode, languageOrFiles) {
      if (!['merge','replace'].includes(mode)) throw new TypeError('Invalid bank mode');
      const files = Array.isArray(languageOrFiles) ? languageOrFiles : await pickFiles();
      if (!files?.length) return {cancelled:true, rejected:[]};
      const reject = item => ({cancelled:false, rejected:[item]});
      if (files.length > MAX_ENTRIES) return reject(invalid({}, 'path-limit'));
      const incoming = [];
      let bytesRead = 0;
      for (const source of files) {
        const item = await readFile(source);
        if (item.status !== 'loaded') return reject(item);
        bytesRead += item.bytes;
        if (bytesRead > MAX_TOTAL_BYTES) return reject(invalid(item, 'library-limit'));
        incoming.push(item);
      }
      return exclusive(async () => {
        const entries = [], unavailable = new Map();
        if (mode === 'merge') {
          for (const saved of (await readState()).entries) {
            const updated = await refresh(saved);
            if (updated.status !== 'loaded') unavailable.set(saved.id, updated);
            entries.push(updated.status === 'loaded' ? updated : saved);
          }
        }
        for (const item of incoming) {
          let same = -1;
          if (item.handle?.isSameEntry) {
            for (const [i, old] of entries.entries()) {
              if (old.handle && await item.handle.isSameEntry(old.handle)) { same = i; break; }
            }
          }
          if (same < 0) same = entries.findIndex(e => e.fingerprint === item.fingerprint);
          if (same >= 0) {
            unavailable.delete(entries[same].id);
            entries[same] = {...item, id:entries[same].id};
          } else {
            const id = item.id;
            for (let n = 2; entries.some(e => e.id === item.id); n++) item.id = id + '-' + n;
            entries.push(item);
          }
        }
        if (entries.length > MAX_ENTRIES) return reject(invalid({}, 'path-limit'));
        const next = {mode, entries};
        const library = await evaluate({mode, entries:entries.map(e => unavailable.get(e.id) || e)}, false);
        const failed = library.entries.find(x => x.error?.code === 'library-limit');
        if (failed) return reject(failed);
        await save(next);
        return {cancelled:false, library, rejected:[]};
      });
    }
    function removeBank(id) {
      return exclusive(async () => {
        const state = await readState();
        state.entries = state.entries.filter(entry => entry.id !== id);
        await save(state);
        return evaluate(state);
      });
    }
    function resetBanks() {
      return exclusive(async () => {
        const empty = {mode:'merge', entries:[]};
        await save(empty);
        return empty;
      });
    }
    return Object.freeze({getLibrary, selectBanks, removeBank, resetBanks, dbName});
  }
  return {create, MAX_FILE_BYTES, MAX_TOTAL_BYTES, MAX_QUESTIONS, MAX_ENTRIES};
});
