// Liten wrapper runt IndexedDB. All data ligger lokalt i webbläsaren.
const DB_NAME = 'ekonomi';
const DB_VERSION = 1;
export const STORES = ['transactions', 'categories', 'loans', 'costs', 'investments', 'settings'];

let dbPromise;
function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const s of STORES) {
          if (!db.objectStoreNames.contains(s)) {
            const store = db.createObjectStore(s, { keyPath: 'id' });
            if (s === 'transactions') store.createIndex('date', 'date');
          }
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx(store, mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    Promise.resolve(fn(s)).then(r => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

export const db = {
  all: store => tx(store, 'readonly', s => reqP(s.getAll())),
  get: (store, id) => tx(store, 'readonly', s => reqP(s.get(id))),
  put: (store, obj) => { if (!obj.id) obj.id = uid(); return tx(store, 'readwrite', s => { s.put(obj); return obj; }); },
  del: (store, id) => tx(store, 'readwrite', s => { s.delete(id); }),
  clear: store => tx(store, 'readwrite', s => { s.clear(); }),
  bulkPut: (store, list) => tx(store, 'readwrite', s => { list.forEach(o => s.put(o)); }),
};

// Inställningar sparas som en post per nyckel i 'settings'.
export async function getSetting(key, fallback) {
  const r = await db.get('settings', key);
  return r ? r.value : fallback;
}
export const setSetting = (key, value) => db.put('settings', { id: key, value });

export async function exportAll() {
  const out = { app: 'ekonomi-pwa', version: DB_VERSION, exported: new Date().toISOString() };
  for (const s of STORES) out[s] = await db.all(s);
  return out;
}
export async function importAll(data, { replace = true } = {}) {
  if (!data || data.app !== 'ekonomi-pwa') throw new Error('Filen ser inte ut som en säkerhetskopia från appen.');
  for (const s of STORES) {
    if (!Array.isArray(data[s])) continue;
    if (replace) await db.clear(s);
    await db.bulkPut(s, data[s]);
  }
}
