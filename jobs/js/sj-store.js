/* Spawn Jobs - offline store. Stores: kv (session, person, pin_check, day, last_sync, ...),
   queue (waiting field events), photos (Blob by client_id).
   Backend is injectable: SJStore.memory() for tests, IndexedDB 'spawn-jobs' v1 in the browser.
   The PIN is never written here. */
(function (root) {
  'use strict';
  var STORES = ['kv', 'queue', 'photos'];

  function memoryBackend() {
    var d = {};
    STORES.forEach(function (s) { d[s] = new Map(); });
    return {
      get: function (s, k) { return Promise.resolve(d[s].has(k) ? d[s].get(k) : undefined); },
      put: function (s, k, v) { d[s].set(k, v); return Promise.resolve(); },
      del: function (s, k) { d[s].delete(k); return Promise.resolve(); },
      all: function (s) { return Promise.resolve(Array.from(d[s].values())); }
    };
  }

  function idbBackend() {
    var dbp = new Promise(function (resolve, reject) {
      var rq = root.indexedDB.open('spawn-jobs', 1);
      rq.onupgradeneeded = function () {
        STORES.forEach(function (s) { rq.result.createObjectStore(s); }); // out-of-line keys
      };
      rq.onsuccess = function () { resolve(rq.result); };
      rq.onerror = function () { reject(rq.error); };
    });
    function run(store, mode, fn) {
      return dbp.then(function (db) {
        return new Promise(function (resolve, reject) {
          var tx = db.transaction(store, mode);
          var rq = fn(tx.objectStore(store));
          tx.oncomplete = function () { resolve(rq ? rq.result : undefined); };
          tx.onerror = tx.onabort = function () { reject(tx.error); };
        });
      });
    }
    return {
      get: function (s, k) { return run(s, 'readonly', function (o) { return o.get(k); }); },
      put: function (s, k, v) { return run(s, 'readwrite', function (o) { return o.put(v, k); }); },
      del: function (s, k) { return run(s, 'readwrite', function (o) { return o.delete(k); }); },
      all: function (s) { return run(s, 'readonly', function (o) { return o.getAll(); }); }
    };
  }

  function wrap(b) {
    return { get: b.get, put: b.put, del: b.del, all: b.all };
  }

  var api = {
    memory: function () { return wrap(memoryBackend()); },
    // open(backend?) -> Promise<store>; no backend = IndexedDB, falling back to memory if unavailable.
    open: function (backend) {
      if (backend) return Promise.resolve(wrap(backend));
      if (root.indexedDB) {
        var b = idbBackend();
        return b.get('kv', '__probe').then(function () { return wrap(b); });
      }
      return Promise.resolve(wrap(memoryBackend()));
    }
  };
  root.SJStore = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
