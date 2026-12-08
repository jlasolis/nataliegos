// Guarda la clave privada (CryptoKey) en IndexedDB de este dispositivo, por usuario.
const DB = 'nataliegos-keys';
const STORE = 'keys';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const req = fn(db.transaction(STORE, mode).objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export const saveKey = (uid: string, key: CryptoKey) => run('readwrite', (s) => s.put(key, uid));
export const loadKey = (uid: string) => run<CryptoKey | undefined>('readonly', (s) => s.get(uid));
export const deleteKey = (uid: string) => run('readwrite', (s) => s.delete(uid));
