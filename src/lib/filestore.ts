/** Original uploaded files kept in IndexedDB (much larger than localStorage), keyed by doc id. */
const DB = "studley-files", STORE = "files";

function open(): Promise<IDBDatabase> {
  return new Promise((ok, bad) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => bad(r.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  return new Promise((ok, bad) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => ok(req.result as T);
    req.onerror = () => bad(req.error);
  });
}

export const putFile = (id: string, f: Blob) => tx<void>("readwrite", (s) => s.put(f, id));
export const getFile = (id: string) => tx<Blob | undefined>("readonly", (s) => s.get(id));
export const delFile = (id: string) => tx<void>("readwrite", (s) => s.delete(id));
