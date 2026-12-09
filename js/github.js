/**
 * Sincronización con el repositorio de datos privado a través de la API de
 * GitHub, con un token de solo lectura.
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
    this.tipo = tipo; // 'token', 'repositorio', 'limite', 'red' u 'otro'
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

  async request(path, { raw = false } = {}) {
    let response;
    try {
      response = await fetch(`${this.api}/repos/${this.repo}${path}`, {
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
        },
        cache: 'no-store',
      });
    } catch (error) {
      throw new GitHubError('red', error.message);
    }
    if (response.ok) return raw ? response.blob() : response.json();
    if (response.status === 401) throw new GitHubError('token', 'Token no válido o caducado', 401);
    if (response.status === 404) throw new GitHubError('repositorio', 'Repositorio no encontrado o sin acceso', 404);
    if (response.status === 403 || response.status === 429) {
      const sinCuota = response.headers.get('x-ratelimit-remaining') === '0';
      throw new GitHubError(sinCuota ? 'limite' : 'token', 'Acceso denegado', response.status);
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
