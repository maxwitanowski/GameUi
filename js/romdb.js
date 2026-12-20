// Game files for the Retro section. They sit in IndexedDB on this device and are never uploaded.
const open = () =>
  new Promise((resolve, reject) => {
    const req = indexedDB.open('console-retro', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('roms');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

async function run(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('roms', mode);
    const req = fn(tx.objectStore('roms'));
    tx.oncomplete = () => {
      db.close();
      resolve(req.result);
    };
    tx.onerror = tx.onabort = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export const putRom = (id, file) => run('readwrite', (s) => s.put(file, id));
export const getRom = (id) => run('readonly', (s) => s.get(id));
export const deleteRom = (id) => run('readwrite', (s) => s.delete(id));
