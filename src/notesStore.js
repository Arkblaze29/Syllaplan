// Course notes text, page by page, kept in this browser (IndexedDB: a textbook's text is too
// big for localStorage). Records: { file, page, text }, keyed by [file, page].

const DB = 'syllaplan';
const STORE = 'notes';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: ['file', 'page'] });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Run `fn(store)` in one transaction; resolves with the request's result when it completes. */
async function run(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Saving notes was aborted.'));
    });
  } finally {
    db.close();
  }
}

export const savePages = (pages) =>
  run('readwrite', (store) => {
    for (const p of pages) store.put(p);
  });

export const loadPages = async () =>
  ((await run('readonly', (store) => store.getAll())) ?? []).sort((a, b) =>
    a.file === b.file ? a.page - b.page : a.file < b.file ? -1 : 1,
  );

export const removeFile = (name) =>
  run('readwrite', (store) => store.delete(IDBKeyRange.bound([name, -Infinity], [name, Infinity])));

export const clearNotes = () => run('readwrite', (store) => store.clear());
