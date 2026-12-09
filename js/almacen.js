/**
 * Copia local de los datos en el navegador (IndexedDB).
 *
 * Guarda los archivos descargados del repositorio de datos, cada uno con la
 * huella (sha) que le da git, para que la sincronización sepa cuáles han
 * cambiado y la app funcione sin conexión. También guarda datos sueltos
 * (último commit, fecha de la última sincronización) en el almacén `meta`.
 */

const DB_NAME = 'mapa-historico';
const DB_VERSION = 1;

let dbPromise = null;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('archivos')) db.createObjectStore('archivos', { keyPath: 'ruta' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'clave' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return dbPromise;
}

/** Ejecuta una operación sobre un almacén y devuelve su resultado como promesa. */
async function run(storeName, mode, operation) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const result = operation(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(result?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const store = {
  /** Devuelve {ruta, sha, blob} o undefined. */
  getFile: ruta => run('archivos', 'readonly', s => s.get(ruta)),

  putFile: entry => run('archivos', 'readwrite', s => s.put(entry)),

  deleteFile: ruta => run('archivos', 'readwrite', s => s.delete(ruta)),

  /** Lista {ruta, sha} de todos los archivos guardados, sin su contenido. */
  async listFiles() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const list = [];
      const tx = db.transaction('archivos', 'readonly');
      tx.objectStore('archivos').openCursor().onsuccess = event => {
        const cursor = event.target.result;
        if (cursor) { list.push({ ruta: cursor.value.ruta, sha: cursor.value.sha }); cursor.continue(); }
      };
      tx.oncomplete = () => resolve(list);
      tx.onerror = () => reject(tx.error);
    });
  },

  async getMeta(clave) {
    const entry = await run('meta', 'readonly', s => s.get(clave));
    return entry?.valor;
  },

  setMeta: (clave, valor) => run('meta', 'readwrite', s => s.put({ clave, valor })),

  /** Borra la copia local entera (por ejemplo, al desconectar el repositorio). */
  async clear() {
    await run('archivos', 'readwrite', s => s.clear());
    await run('meta', 'readwrite', s => s.clear());
  },
};

/**
 * Pide al navegador que no borre estos datos cuando le falte espacio.
 * Chrome decide sin preguntar (lo concede, por ejemplo, a las apps instaladas);
 * Firefox muestra una pregunta al usuario. Si no se concede, no pasa nada grave:
 * los datos se vuelven a descargar.
 */
export async function requestPersistence() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch { /* el navegador no lo admite */ }
}
