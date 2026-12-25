type StoreRunner = <T>(
  mode: IDBTransactionMode,
  op: (store: IDBObjectStore) => IDBRequest<T>
) => Promise<T>;

export function idbStoreRunner(dbName: string, storeName: string): StoreRunner {
  const openDb = (): Promise<IDBDatabase> =>
    new Promise((resolve, reject) => {
      const req = indexedDB.open(dbName, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(storeName);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () =>
        reject(req.error ?? new Error('IndexedDB unavailable'));
    });

  return (mode, op) =>
    openDb().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(storeName, mode);
          const req = op(tx.objectStore(storeName));
          req.onsuccess = () => resolve(req.result);
          req.onerror = () =>
            reject(req.error ?? new Error('IndexedDB failed'));
          tx.oncomplete = () => db.close();
        })
    );
}
