/**
 * Las fronteras, armadas en otro hilo (fronteras-hilo.js).
 *
 * Para cada época, fronteras.js recorre todas las formas del mundo y arma el
 * GeoJSON de las fronteras: entre 1,5 y 12 MB, y de 30 a 250 ms (y más en un
 * equipo lento). Pasárselo a MapLibre desde el hilo principal costaba casi lo
 * mismo otra vez (MapLibre copia los datos para su propio hilo). Así, el
 * deslizador iba a tirones cada vez que cambiaba una frontera. Ahora el
 * GeoJSON se arma en otro hilo, que lo deja en blobs, y aquí solo se le pasa
 * a MapLibre su dirección: lo lee su hilo, sin pasar por este. Ese hilo pinta
 * también las teselas de la trama de lo que no era un estado (trama.js).
 *
 * Si el navegador no puede (sin hilos, o MapLibre no puede leer esos blobs),
 * el otro hilo devuelve el GeoJSON tal cual; y si tampoco hay hilo, se arma
 * aquí, como antes. Con ?fronteras=principal en la dirección (o
 * window.fronterasEnPrincipal, que ponen las pruebas que miran las fronteras
 * por dentro), siempre aquí.
 */

import { Aviso } from './fallos.js';
import { Fronteras } from './fronteras.js';
import { indiceDeBase, sitioDeBase } from './indice-nombres.js';

export class ClienteFronteras {
  /** @param {string} base  URL de la app (donde está base/fronteras/) */
  constructor(base) {
    this.base = base;
    this.hilo = null;
    this.local = null;       // Fronteras en este hilo (si no hay otro)
    this.cortes = null;      // años en que cambia algo (para saber la época sin preguntar al hilo)
    this.cambios = null;     // y dónde (una lista de cambios, ver encuadre.js)
    this.avisos = [];
    this.urls = true;        // pedir el GeoJSON como blobs (hasta que MapLibre no pueda leerlos)
    this.esperando = new Map();
    this.siguienteId = 1;
  }

  async cargar() {
    // ?fronteras=principal en la dirección (para depurar) o window.fronterasEnPrincipal (lo ponen las pruebas).
    const enPrincipal = new URLSearchParams(location.search).get('fronteras') === 'principal' || globalThis.fronterasEnPrincipal === true;
    if (!enPrincipal && typeof Worker !== 'undefined') {
      try {
        this.hilo = new Worker(new URL('./fronteras-hilo.js', import.meta.url), { type: 'module' });
        this.hilo.onmessage = ({ data }) => this.recibir(data);
        this.hilo.onerror = evento => this.fallar(evento.message || 'error en el hilo de las fronteras');
        const listo = await this.pedir({ tipo: 'cargar', base: this.base });
        this.copiar(listo);
        return;
      } catch (error) {
        console.warn('Fronteras: sin otro hilo, se arman en el principal', error);
        this.hilo?.terminate();
        this.hilo = null;
      }
    }
    this.local = new Fronteras(this.base);
    await this.local.cargar();
    this.copiar(this.local);
  }

  copiar({ cortes, cambios, avisos }) { Object.assign(this, { cortes, cambios, avisos: avisos.map(({ clave, datos }) => new Aviso(clave, datos)) }); }

  pedir(mensaje) {
    const id = this.siguienteId++;
    return new Promise((resolve, reject) => {
      this.esperando.set(id, { resolve, reject });
      this.hilo.postMessage({ ...mensaje, id });
    });
  }

  recibir(datos) {
    const espera = this.esperando.get(datos.id);
    if (!espera) return;
    this.esperando.delete(datos.id);
    if (datos.tipo === 'error') espera.reject(new Error(datos.mensaje));
    else espera.resolve(datos);
  }

  fallar(mensaje) {
    for (const { reject } of this.esperando.values()) reject(new Error(mensaje));
    this.esperando.clear();
  }

  /** Número de la época del año t (cambia cuando cambia algo de las fronteras). */
  epoca(t) {
    const cortes = this.cortes;
    let a = 0, b = cortes.length;
    while (a < b) {
      const m = (a + b) >> 1;
      if (cortes[m] <= t) a = m + 1; else b = m;
    }
    return a;
  }

  /**
   * Las correcciones propias y las manchas que sustituyen formas (ver
   * Fronteras.ponerPropias); devuelve el GeoJSON de sus formas y de sus
   * nombres, y los nombres de lo que sustituye cada mancha.
   */
  async ponerPropias(features, sustituciones = []) {
    if (this.local) {
      await this.local.ponerPropias(features, sustituciones);
      this.copiar(this.local);
      return { propias: this.local.geojsonPropias(), nombresPropios: this.local.geojsonNombresPropios(), nombresSustituidas: this.local.nombresSustituidas };
    }
    const r = await this.pedir({ tipo: 'propias', features, sustituciones });
    this.copiar(r); // las sustituciones añaden años en que cambia el mapa
    return r;
  }

  /**
   * El GeoJSON del año t para las fuentes de MapLibre: {formas, lineas,
   * nombres}, cada uno como objeto o como la dirección de un blob (las dos
   * cosas valen para setData); y `trama`, la versión de la de ese año (0, si no
   * hay nada que pintar), para pedir sus teselas.
   */
  async mapa(t, idiomas) {
    if (this.local) return this.local.mapa(t, idiomas);
    const { datos, trama } = await this.pedir({ tipo: 'mapa', t, idiomas, urls: this.urls });
    return { ...datos, trama };
  }

  /**
   * Una tesela de la trama (ver Fronteras.tesela), como ImageBitmap. De una en
   * una, para que las que dejan de hacer falta mientras esperan (`senal`) no
   * lleguen a pintarse y el siguiente año no tenga que esperarlas.
   */
  tesela(cual, senal) {
    this.teselas = (this.teselas || Promise.resolve()).catch(() => {}).then(async () => {
      senal?.throwIfAborted();
      return this.local ? this.local.tesela(cual) : (await this.pedir({ tipo: 'tesela', ...cual })).tesela;
    });
    return this.teselas;
  }

  /** Las formas de la capa base de una caja en [desde, hasta), recortadas (para «Exportar esta zona para Claude»). */
  async zona(caja, desde, hasta) {
    if (this.local) return this.local.zona(caja, desde, hasta);
    return (await this.pedir({ tipo: 'zona', caja, desde, hasta })).formas;
  }

  /** El estado que se ve en un punto [lon, lat] en el año t (ver Fronteras.estadoEn), o null. */
  async estadoEn(punto, t) {
    if (this.local) return this.local.estadoEn(punto, t);
    return (await this.pedir({ tipo: 'estado', punto, t })).estado;
  }

  /** Qué había en un punto [lon, lat] en el año t si no era un estado (ver Fronteras.sinEstadoEn); si lo había, null. */
  async sinEstadoEn(punto, t) {
    if (this.local) return this.local.sinEstadoEn(punto, t);
    return (await this.pedir({ tipo: 'sin-estado', punto, t })).lugar;
  }

  /** Los nombres de las formas de cada patrón de `sustituye`. */
  async nombresDePatrones(patrones) {
    if (this.local) return this.local.nombresDePatrones(patrones);
    return (await this.pedir({ tipo: 'nombres', patrones })).nombres;
  }

  /** Todo lo que tiene nombre en la capa base, para el buscador (ver indice-nombres.js). */
  async indice() {
    if (this.local) return indiceDeBase(this.local);
    return (await this.pedir({ tipo: 'indice' })).indice;
  }

  /** Dónde está algo de ese índice en el año t o, si no existe, en el más cercano en que se ve bien: {anio, geometria, punto, tam}, lo que haya. */
  async sitio(clave, t) {
    if (this.local) return sitioDeBase(this.local, clave, t);
    return (await this.pedir({ tipo: 'sitio', clave, t })).sitio;
  }

  /** MapLibre no ha podido leer un blob: desde ahora, el GeoJSON tal cual. */
  sinUrls() {
    this.urls = false;
  }
}
