/**
 * Sincronización con el repositorio de datos privado a través de la API de
 * GitHub, con un token de solo lectura; y, con un token que además puede
 * escribir (en un solo dispositivo), la subida de los paquetes de los
 * elementos hechos a mano a paquetes/entrada/.
 *
 * El algoritmo descarga lo mínimo:
 *   1. Pide el último commit de la rama. Si es el mismo que la última vez, no
 *      hace nada más.
 *   2. Pide la lista completa de archivos (el árbol), donde cada archivo trae
 *      su huella (sha), que cambia si y solo si cambia su contenido.
 *   3. Descarga solo los archivos con una huella nueva y borra de la copia
 *      local los que ya no están.
 */

import { store } from './almacen.js';

// Carpetas del repositorio de datos que la app usa. El resto (paquetes,
// herramientas, documentación) no hace falta en el dispositivo.
const CARPETAS_USADAS = ['config/', 'contenido/', 'base/'];

// Descargas simultáneas como máximo, para no saturar la conexión.
const DESCARGAS_PARALELAS = 6;

export class GitHubError extends Error {
  constructor(tipo, mensaje, status) {
    super(mensaje);
    this.tipo = tipo; // 'token', 'repositorio', 'limite', 'red', 'escritura' u 'otro'
    this.status = status;
  }
}

export class GitHubRepo {
  /**
   * @param {object} opciones
   * @param {string} opciones.repo   "usuario/repositorio"
   * @param {string} opciones.token  token de acceso de solo lectura
   * @param {string} [opciones.rama] rama de la que leer
   * @param {string} [opciones.api]  dirección de la API (se cambia solo para pruebas)
   */
  constructor({ repo, token, rama = 'main', api = 'https://api.github.com' }) {
    this.repo = repo;
    this.token = token;
    this.rama = rama;
    this.api = api.replace(/\/$/, '');
  }

  async request(path, { raw = false, method = 'GET', body = null } = {}) {
    let response;
    try {
      response = await fetch(`${this.api}/repos/${this.repo}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
      });
    } catch (error) {
      throw new GitHubError('red', error.message);
    }
    if (response.ok) return raw ? response.blob() : response.json();
    if (response.status === 401) throw new GitHubError('token', 'Token no válido o caducado', 401);
    const escribiendo = method !== 'GET';
    if (response.status === 404) {
      // Al escribir, GitHub contesta 404 (y no 403) si el token no tiene ese permiso en un repositorio privado.
      throw new GitHubError(escribiendo ? 'escritura' : 'repositorio', 'Repositorio no encontrado o sin acceso', 404);
    }
    if (response.status === 403 || response.status === 429) {
      const sinCuota = response.headers.get('x-ratelimit-remaining') === '0';
      throw new GitHubError(sinCuota ? 'limite' : escribiendo ? 'escritura' : 'token', 'Acceso denegado', response.status);
    }
    throw new GitHubError('otro', `Error ${response.status}`, response.status);
  }

  /** Comprueba que el token da acceso al repositorio. */
  verify() {
    return this.request('');
  }

  /** Devuelve el último commit de la rama: {sha, arbol}. */
  async latestCommit() {
    const commit = await this.request(`/commits/${encodeURIComponent(this.rama)}`);
    return { sha: commit.sha, arbol: commit.commit.tree.sha, fecha: commit.commit.committer?.date };
  }

  /** Lista todos los archivos (blobs) del árbol, con su ruta, huella y tamaño. */
  async listBlobs(arbolSha) {
    const tree = await this.request(`/git/trees/${arbolSha}?recursive=1`);
    if (tree.truncated) throw new GitHubError('otro', 'El repositorio tiene demasiados archivos para listarlos de una vez');
    return tree.tree.filter(e => e.type === 'blob').map(e => ({ ruta: e.path, sha: e.sha, size: e.size }));
  }

  /** Descarga el contenido de un archivo a partir de su huella. */
  downloadBlob(sha) {
    return this.request(`/git/blobs/${sha}`, { raw: true });
  }

  /**
   * El texto de un archivo de la rama, o null si no existe (para saber si la
   * GitHub Action ya dejó el informe de un paquete).
   */
  async leerArchivo(ruta) {
    try {
      const blob = await this.request(`/contents/${rutaUrl(ruta)}?ref=${encodeURIComponent(this.rama)}`, { raw: true });
      return blob.text();
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  }

  /** Los nombres de los archivos de una carpeta de la rama ([] si no existe). */
  async listarCarpeta(ruta) {
    try {
      const lista = await this.request(`/contents/${rutaUrl(ruta)}?ref=${encodeURIComponent(this.rama)}`);
      return Array.isArray(lista) ? lista.map(e => e.name) : [];
    } catch (error) {
      if (error.status === 404) return [];
      throw error;
    }
  }

  /**
   * Sube un archivo nuevo a la rama, con un commit (lo mismo que «Add file» →
   * «Upload files» en github.com). Hace falta un token que pueda escribir
   * («Contents: Read and write»); si no, lanza un GitHubError de tipo «escritura».
   * @param {string} ruta     dentro del repositorio
   * @param {Blob} blob
   * @param {string} mensaje  el mensaje del commit
   */
  async subirArchivo(ruta, blob, mensaje) {
    return this.request(`/contents/${rutaUrl(ruta)}`, {
      method: 'PUT',
      body: { message: mensaje, content: await enBase64(blob), branch: this.rama },
    });
  }

  /**
   * Si este token puede escribir en el repositorio, sin escribir nada: true,
   * false o null (no se ha podido saber). Pide subir un archivo sin contenido,
   * que GitHub rechaza siempre: con permiso de escritura, porque falta el
   * contenido (422); sin él, antes de mirar nada más, porque el token no puede
   * (403, o 404 en un repositorio privado). La API no tiene otra forma de
   * preguntar qué permisos tiene un token de grano fino.
   */
  async puedeEscribir() {
    try {
      await this.request(`/contents/${rutaUrl('paquetes/entrada/.comprobar-escritura')}`, { method: 'PUT', body: {} });
      return true; // no debería pasar (sin contenido no se crea nada), pero si pasa, es que puede
    } catch (error) {
      if (error.status === 422 || error.status === 400) return true;
      if (error.tipo === 'escritura') return false;
      return null;
    }
  }
}

/** Una ruta del repositorio para la URL de la API: cada parte codificada, con las barras. */
const rutaUrl = ruta => ruta.split('/').map(encodeURIComponent).join('/');

/** El contenido de un Blob en base64 (lo que pide la API de GitHub para subir un archivo). */
async function enBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binario = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binario);
}

/** Ejecuta las tareas con un número limitado de ellas en marcha a la vez. */
async function inPool(items, limit, task) {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await task(item);
    }
  });
  await Promise.all(workers);
}

/**
 * Sincroniza la copia local con el repositorio.
 * @param {GitHubRepo} repo
 * @param {(estado: {fase: string, hechos?: number, total?: number}) => void} [onProgress]
 * @returns {Promise<{cambios: boolean, commit: string, descargados: number, borrados: number}>}
 */
export async function syncRepo(repo, onProgress = () => {}) {
  onProgress({ fase: 'comprobando' });
  const commit = await repo.latestCommit();
  const commitLocal = await store.getMeta('commit');
  const repoLocal = await store.getMeta('repo');

  if (commitLocal === commit.sha && repoLocal === repo.repo) {
    await store.setMeta('ultimaComprobacion', new Date().toISOString());
    return { cambios: false, commit: commit.sha, descargados: 0, borrados: 0 };
  }

  // Si la copia local es de otro repositorio, se empieza de cero.
  if (repoLocal && repoLocal !== repo.repo) await store.clear();

  const remotos = (await repo.listBlobs(commit.arbol)).filter(b => CARPETAS_USADAS.some(c => b.ruta.startsWith(c)));
  const locales = new Map((await store.listFiles()).map(f => [f.ruta, f.sha]));
  const pendientes = remotos.filter(b => locales.get(b.ruta) !== b.sha);

  let hechos = 0;
  onProgress({ fase: 'descargando', hechos, total: pendientes.length });
  await inPool(pendientes, DESCARGAS_PARALELAS, async blob => {
    const contenido = await repo.downloadBlob(blob.sha);
    await store.putFile({ ruta: blob.ruta, sha: blob.sha, blob: contenido });
    onProgress({ fase: 'descargando', hechos: ++hechos, total: pendientes.length });
  });

  const rutasRemotas = new Set(remotos.map(b => b.ruta));
  const sobrantes = [...locales.keys()].filter(ruta => !rutasRemotas.has(ruta));
  for (const ruta of sobrantes) await store.deleteFile(ruta);

  // El commit se anota al final: si la descarga se corta a medias, la próxima
  // vez se retoma porque el commit local sigue siendo el antiguo.
  await store.setMeta('repo', repo.repo);
  await store.setMeta('commit', commit.sha);
  await store.setMeta('fechaCommit', commit.fecha);
  await store.setMeta('ultimaComprobacion', new Date().toISOString());
  return { cambios: true, commit: commit.sha, descargados: pendientes.length, borrados: sobrantes.length };
}
