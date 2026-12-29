/**
 * Fuentes de datos: de dónde lee la app los archivos con la estructura del
 * repositorio de datos (config/, contenido/, base/).
 *
 * Hay tres modos:
 *   - ejemplo: los datos de ejemplo que vienen con la app (carpeta ejemplo/).
 *   - github:  el repositorio privado, sincronizado en una copia local.
 *   - local:   una carpeta servida por HTTP, para probar datos sin GitHub
 *              (se activa con ?datos=RUTA en la dirección de la app).
 *
 * Todas las fuentes ofrecen lo mismo: text(ruta) y blob(ruta), que devuelven
 * null si el archivo no existe.
 */

import { store } from './almacen.js';
import { Fallo } from './fallos.js';
import { GitHubRepo, syncRepo } from './github.js';

const TIPOS_IMAGEN = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml' };

/**
 * Tipo de un archivo según su extensión. GitHub entrega los archivos sin tipo,
 * y el navegador no dibuja una imagen SVG que no lo lleve.
 */
export function tipoPorExtension(ruta) {
  return TIPOS_IMAGEN[ruta.split('.').pop().toLowerCase()] || 'application/octet-stream';
}

/** Archivos servidos por HTTP a partir de una dirección base. */
export class HttpSource {
  constructor(base) {
    this.base = new URL(base.endsWith('/') ? base : base + '/', location.href);
  }

  url(ruta) {
    return new URL(ruta, this.base).href;
  }

  async fetch(ruta) {
    const response = await fetch(this.url(ruta));
    if (response.status === 404) return null;
    if (!response.ok) throw new Fallo('dato.leer', { archivo: ruta, estado: response.status });
    return response;
  }

  async text(ruta) {
    const response = await this.fetch(ruta);
    return response ? response.text() : null;
  }

  async blob(ruta) {
    const response = await this.fetch(ruta);
    return response ? response.blob() : null;
  }
}

/** Archivos de la copia local del repositorio de datos (IndexedDB). */
export class CacheSource {
  async text(ruta) {
    const archivo = await store.getFile(ruta);
    return archivo ? archivo.blob.text() : null;
  }

  async blob(ruta) {
    const archivo = await store.getFile(ruta);
    if (!archivo) return null;
    const tipo = tipoPorExtension(ruta);
    return archivo.blob.type === tipo ? archivo.blob : new Blob([archivo.blob], { type: tipo });
  }
}

/** Ajustes de conexión guardados en este dispositivo. */
const CLAVE_AJUSTES = 'mapa-historico.conexion';

export function leerConexion() {
  try {
    return JSON.parse(localStorage.getItem(CLAVE_AJUSTES)) || { modo: 'ejemplo' };
  } catch {
    return { modo: 'ejemplo' };
  }
}

export function guardarConexion(conexion) {
  localStorage.setItem(CLAVE_AJUSTES, JSON.stringify(conexion));
}

/** Crea el cliente de GitHub con la conexión guardada. */
export function repoDesdeConexion(conexion) {
  const api = new URLSearchParams(location.search).get('api') || undefined; // solo para pruebas
  return new GitHubRepo({ repo: conexion.repo, token: conexion.token, api });
}

/**
 * Decide de dónde leer los datos al arrancar.
 *
 * Con GitHub, si ya hay copia local se usa enseguida y la sincronización se
 * deja para después (la hace app.js en segundo plano), para que la app abra
 * rápido aunque la conexión sea lenta. Solo la primera vez, sin copia local,
 * hay que esperar a la descarga.
 *
 * @returns {Promise<{fuente, modo, pendienteSincronizar?: boolean, error?: Error}>}
 */
export async function abrirFuenteDatos(onProgress) {
  const datosLocales = new URLSearchParams(location.search).get('datos');
  if (datosLocales) return { fuente: new HttpSource(datosLocales), modo: 'local' };

  const conexion = leerConexion();
  if (conexion.modo !== 'github' || !conexion.repo || !conexion.token) {
    return { fuente: new HttpSource('ejemplo/'), modo: 'ejemplo' };
  }

  const tieneCopia = (await store.getMeta('repo')) === conexion.repo && (await store.getMeta('commit'));
  if (tieneCopia) return { fuente: new CacheSource(), modo: 'github', pendienteSincronizar: true };

  try {
    await syncRepo(repoDesdeConexion(conexion), onProgress);
    return { fuente: new CacheSource(), modo: 'github' };
  } catch (error) {
    // Sin copia local y sin poder descargarla: se muestran los ejemplos y se avisa.
    return { fuente: new HttpSource('ejemplo/'), modo: 'ejemplo', error };
  }
}
