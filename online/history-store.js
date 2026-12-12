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
