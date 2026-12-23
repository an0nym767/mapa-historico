/**
 * El relieve detallado de tus regiones (desde la 0.17). El relieve de la app
 * (base/relieve/) llega al zoom 4, con unos 4 km de detalle: para todo el
 * mundo, más pesaría demasiado. Una región puede traer el suyo, hecho por el
 * skill de Claude con un recorte de GEBCO: una fila de base/propio/relieve.csv
 * (su caja y su zoom) y un .zip con sus teselas (base/propio/relieve/<id>.zip,
 * con z/x/y.webp desde el zoom 5, codificadas como las de la app).
 *
 * MapLibre sigue teniendo una sola fuente de alturas: si hay regiones, sus
 * teselas las sirve este módulo con un protocolo propio («relieve-propio»).
 * Hasta el zoom 4, las de la app; más cerca, donde hay una región, la mezcla:
 * las alturas de la app ampliadas más el detalle de la región, que entra poco
 * a poco desde su borde (así no se nota dónde empieza). Donde no hay región,
 * la tesela falla y MapLibre amplía la del zoom 4, como siempre. Las cuentas
 * las hace otro hilo (relieve-alturas.js).
 */

import { Hilo } from './hilo.js';
import { atender, mercX, mercY, toca, ZOOM_APP } from './relieve-alturas.js';

const PROTOCOLO = 'relieve-propio';

export class RelievePropio {
  /**
   * @param maplibregl  la biblioteca (para su protocolo)
   * @param map  el mapa, con la fuente y la capa «relieve»
   * @param {string} base  URL de la app
   */
  constructor(maplibregl, map, base) {
    this.map = map;
    this.base = base;
    this.regiones = [];
    this.version = 0;
    maplibregl.addProtocol(PROTOCOLO, async ({ url }, { signal }) => {
      const [version, z, x, y] = url.split('/').slice(-4).map(Number);
      if (z <= ZOOM_APP) {
        const r = await fetch(`${this.base}base/relieve/${z}/${x}/${y}.webp`, { signal });
        if (!r.ok) throw new Error(`relieve ${z}/${x}/${y}: ${r.status}`);
        return { data: await r.arrayBuffer() };
      }
      // MapLibre amplía la tesela del zoom 4.
      if (version !== this.version || !this.regiones.some(r => toca(r.merc, z, x, y))) throw new Error('sin detalle');
      return { data: (await this.pedir({ tesela: [z, x, y] }, signal)).imagen };
    });
  }

  /**
   * Las regiones de los datos: [{id, zoom, caja: [oeste, sur, este, norte]}]
   * (modelo.relieve) y la fuente de donde se leen sus archivos.
   */
  poner(regiones, fuente) {
    if (!this.regiones.length && !regiones.length) return;
    if (this.puesto?.regiones === regiones && this.puesto.fuente === fuente) return; // los mismos datos (al ocultar un elemento)
    this.puesto = { regiones, fuente };
    this.regiones = regiones.map(({ id, zoom, caja }) => ({ id, zoom, caja, merc: [mercX(caja[0]), mercY(caja[3]), mercX(caja[2]), mercY(caja[1])] }));
    this.mandadas = null;
    // La fuente de alturas, de nuevo, con el zoom hasta el que hay detalle (no se puede cambiar en una ya puesta).
    const estilo = this.map.getStyle(), orden = this.map.getLayersOrder();
    const capa = estilo.layers.find(l => l.id === 'relieve');
    const siguiente = orden[orden.indexOf('relieve') + 1];
    this.original ??= estilo.sources.relieve;
    this.map.removeLayer('relieve');
    this.map.removeSource('relieve');
    this.map.addSource('relieve', this.regiones.length
      ? { ...this.original, tiles: [`${PROTOCOLO}://${++this.version}/{z}/{x}/{y}`], maxzoom: Math.max(...this.regiones.map(r => r.zoom)) }
      : this.original);
    this.map.addLayer(capa, siguiente);
  }

  /** Un trabajo para el otro hilo. Los archivos de las regiones se le dan al pedir el primero. */
  async pedir(mensaje, senal) {
    this.hilo ??= new Hilo(new URL('./relieve-hilo.js', import.meta.url), atender, 'relieve-propio.js', { pinta: true });
    const { regiones, puesto } = this;
    this.mandadas ??= Promise.all(regiones.map(async r => ({ ...r, blob: await puesto.fuente.blob(`base/propio/relieve/${r.id}.zip`) })))
      .then(conBlob => { if (regiones === this.regiones) this.hilo.mandar({ base: this.base, regiones: conBlob }); })
      .catch(error => { this.mandadas = null; throw error; }); // otra vez la próxima
    await this.mandadas;
    return this.hilo.encolar(mensaje, senal);
  }

  /** Las alturas de una caja en una rejilla, para la zona exportada (ver relieve-alturas.js). */
  rejilla(caja) { return this.pedir({ rejilla: caja }); }

  /** La altura (m) de un punto según una región que lo cubra, o null. */
  async alturaEn(lon, lat) {
    if (!this.regiones.some(({ caja }) => lon >= caja[0] && lon <= caja[2] && lat >= caja[1] && lat <= caja[3])) return null;
    return (await this.pedir({ altura: [lon, lat] })).altura;
  }
}
