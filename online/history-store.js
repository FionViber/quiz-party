/* Shared atomic IndexedDB history storage. Consumers inject their own strict
 * normalizer so online and offline records retain their existing schemas. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NeoHistoryStorage = factory();
})(typeof self === 'object' ? self : globalThis, function () {
  'use strict';
  const DEFAULT_DB = 'quizparty.history.v6';
  const DEFAULT_ERROR = 'HISTORY_STORAGE_FAILED';
  function failure(code, cause) { return Object.assign(new Error('History storage failed'), {code, cause}); }
  function create({indexedDB, databaseName=DEFAULT_DB, normalize, errorCode=DEFAULT_ERROR, openTimeoutMs}={}) {
    if (typeof normalize !== 'function') throw new TypeError('A history normalizer is required');
    const idb = indexedDB || globalThis.indexedDB;
    let openPromise = null;
    function open() {
      if (openPromise) return openPromise;
      openPromise = new Promise((resolve, reject) => {
        let settled=false, request, timer;
        const fail = cause => { if (settled) return; settled=true; if(timer) clearTimeout(timer); reject(failure(errorCode,cause)); };
        try { if(!idb?.open) throw new Error('IndexedDB unavailable'); request=idb.open(databaseName,1); }
        catch(error){ fail(error); return; }
        const closeLate = () => { try { request?.result?.close?.(); } catch {} };
        if (Number.isFinite(openTimeoutMs) && openTimeoutMs>0) timer=setTimeout(()=>{closeLate();fail(new Error('IndexedDB open timed out'));},openTimeoutMs);
        request.onupgradeneeded=()=>{try{const db=request.result;if(!db.objectStoreNames.contains('records'))db.createObjectStore('records',{keyPath:'id'});if(!db.objectStoreNames.contains('meta'))db.createObjectStore('meta');}catch(error){try{request.transaction.abort();}catch{} fail(error);}};
        request.onerror=()=>fail(request.error);
        request.onblocked=()=>fail(new Error('Database blocked'));
        request.onsuccess=()=>{if(settled){closeLate();return;}settled=true;if(timer)clearTimeout(timer);resolve(request.result);};
      }).finally(()=>{openPromise=null;});
      return openPromise;
    }
    async function operation(mode, work) {
      const db=await open();
      try { return await new Promise((resolve,reject)=>{let tx,result,settled=false;const fail=error=>{if(settled)return;settled=true;try{tx?.abort();}catch{}reject(failure(errorCode,error));};const guard=fn=>(...args)=>{try{fn(...args);}catch(error){fail(error);}};try{tx=db.transaction(['records','meta'],mode);tx.oncomplete=()=>{if(!settled){settled=true;resolve(result);}};tx.onerror=()=>fail(tx.error);tx.onabort=()=>fail(tx.error);work(tx.objectStore('records'),tx.objectStore('meta'),value=>{result=value;},guard);}catch(error){fail(error);}});}
      finally { db.close(); }
    }
    function validate(records,strict){try{return normalize(records,{strict});}catch(error){throw failure(errorCode,error);}}
    async function read(){const values=await operation('readonly',(records,_meta,set,guard)=>{const req=records.getAll();req.onsuccess=guard(()=>set(req.result||[]));});return normalize(values,{strict:false});}
    async function merge(records){const clean=validate(records,true);await operation('readwrite',(store)=>{for(const record of clean)store.put(record);});return read();}
    async function addMissing(records){const clean=validate(records,true);await operation('readwrite',(store,_meta,_set,guard)=>{for(const record of clean){const req=store.get(record.id);req.onsuccess=guard(()=>{if(req.result===undefined)store.put(record);});}});return read();}
    async function migrate(records){const clean=validate(records,false);await operation('readwrite',(store,meta,_set,guard)=>{const req=meta.get('migrated');req.onsuccess=guard(()=>{if(req.result===true)return;for(const record of clean){const existing=store.get(record.id);existing.onsuccess=guard(()=>{if(existing.result===undefined)store.put(record);});}meta.put(true,'migrated');});});return read();}
    return Object.freeze({read,merge,migrate,addMissing,dbName:databaseName,errorCode});
  }
  return {create,DEFAULT_DB,DEFAULT_ERROR};
});

(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('../src/history-storage.js'), require('./history.js'), root);
  else root.QuizHistoryStore = factory(root.NeoHistoryStorage, root.QuizHistory, root).store;
})(typeof window === 'object' ? window : globalThis, function (Storage, History, root) {
  'use strict';
  const namespace = root.QuizConfig?.storageNamespace || '';
  const DB_NAME = 'quizparty.history.v6' + (namespace ? '.' + namespace : '');
  const ERROR_CODE = 'HISTORY_STORAGE_FAILED';
  function create(indexedDB = root.indexedDB) {
    if (!Storage?.create) throw Object.assign(new Error('History storage factory unavailable'), { code: ERROR_CODE });
    return Storage.create({
      indexedDB,
      databaseName: DB_NAME,
      normalize: (records, options) => History.normalize(records, options),
      errorCode: ERROR_CODE
    });
  }
  if (typeof module === 'object' && module.exports) return { create, DB_NAME, ERROR_CODE };
  return { store: create(), create, DB_NAME, ERROR_CODE };
});
