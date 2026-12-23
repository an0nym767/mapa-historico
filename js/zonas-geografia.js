/**
 * Zonas de geografía (desde la 0.17): regiones donde, en unos años, la costa,
 * los ríos o los lagos de la capa base se cambian por los de los datos (un
 * rasgo de base/propio/geografia.geojson con tipo = zona, ver docs/esquema.md
 * del repositorio de datos). La capa base es tosca (Natural Earth a escala
 * 1:50 millones, la topografía de 2′ para la prehistoria) y, dentro de una
 * zona, lo que se ve es lo que trae el skill de Claude, más detallado o de
 * otra época: el mar y la costa, los ríos (con su anchura) y los lagos, como
 * geografía de detalle con sus años.
 *
 * Mientras se ve una zona que sustituye:
 * - la costa: el mar de esa época (el de hoy o el de la prehistoria, que pone
 *   costas.js) y el de las costas locales se quedan sin lo que cae dentro, y
 *   también su línea de costa; dentro, la tierra se pinta debajo de todo (la
 *   capa 'tierra-zonas'), y el mar y la costa de la zona son los suyos;
 * - los ríos: los de la capa base pierden lo que cae dentro (y sus nombres).
 *   Los que quedan se dibujan en curva, como siempre (curvas.js): primero se
 *   corta y después se curva, para que lleguen al borde donde los datos dicen,
 *   que es donde empiezan los de la zona;
 * - los lagos: igual.
 *
 * Restar las zonas al mar del mundo es caro (zonas.js): se hace en otro hilo
 * (zonas-hilo.js), una vez por cada mar y cada juego de zonas (se guardan los
 * últimos), y manda lo último (ultimo.js), como las costas al mover el
 * deslizador. Sin zonas, las fuentes son las de siempre, sin pasar por aquí.
 */

import { Ultimo } from './ultimo.js';
import { enCurva } from './curvas.js';
import { prepararZonas, restarColeccion } from './zonas.js';

const VACIO = { type: 'FeatureCollection', features: [] };
const GUARDADOS = 12; // capas ya recortadas que se guardan (para ir y volver por los años sin rehacerlas)
export const CLASES_ZONA = ['costa', 'rios', 'lagos'];

export class ZonasGeografia {
  /**
   * @param map  el mapa de MapLibre (con las fuentes 'oceano', 'costa', 'rios', 'lagos', 'costas-locales' y 'zonas-geografia')
   * @param {string} base  URL de la app
   * @param {Promise} hilos  se cumple cuando los hilos de MapLibre saben poner los ríos en curva (maplibre-hilo.mjs)
   * @param {(rios, lagos) => void} alCambiarAguas  los ríos y los lagos que se ven ahora (GeoJSON, o null si son los de siempre), para sus nombres
   */
  constructor(map, base, hilos, alCambiarAguas) {
    this.map = map;
    this.base = base;
    this.hilos = hilos;
    this.alCambiarAguas = alCambiarAguas;
    this.zonas = [];
    this.activas = [];
    this.claveActivas = '';
    this.anio = 0;
    this.urls = typeof Blob !== 'undefined'; // pasar lo recortado a MapLibre como blobs (hasta que no pueda leerlos)
    const url = ruta => new URL(ruta, base).href;
    this.originales = { rios: url('base/aguas/rios.geojson'), lagos: url('base/aguas/lagos.geojson'), 'costas-locales': url('base/aguas/costas.geojson') };
    this.mar = { clave: 'hoy', oceano: url('base/fisica/oceano.geojson'), costa: url('base/fisica/costa.geojson') };
    // Fuente → clave de lo que tiene puesto. Al empezar, lo que trae el estilo del mapa (sin zonas): no se vuelve a poner.
    // Los ríos no vienen en el estilo: se ponen aquí, en curva.
    this.puesto = { oceano: 'oceano#hoy#', costa: 'costa#hoy#', 'costas-locales': 'costas-locales#base#', lagos: 'lagos#base#',
                    'zonas-geografia': '', aguas: 'null#null' };
    this.recortadas = new Map();  // clave → {texto, url} (las últimas)
    this.trabajo = new Ultimo(() => this.aplicar(), 'costa');
    this.hilo = undefined;
    this.esperando = new Map();
    this.siguiente = 1;
  }

  /** Las zonas de los datos: [{id, desde, hasta, sustituye: Set, geometria}] (modelo.zonasGeografia). */
  setZonas(zonas) {
    this.zonas = zonas || [];
    this.claveActivas = null;
    this.actualizar(this.anio);
  }

  /** El año del deslizador: si cambian las zonas que se ven, se rehace lo que sustituyen. */
  actualizar(t) {
    this.anio = t;
    const activas = this.zonas.filter(z => z.desde <= t && t < z.hasta);
    const clave = activas.map(z => z.id).join('|');
    if (clave === this.claveActivas) return;
    this.claveActivas = clave;
    this.activas = activas;
    this.trabajo.pedir();
  }

  /** El mar y la costa de la época (de costas.js: la dirección de un GeoJSON o el GeoJSON mismo); `clave` dice cuál es. */
  ponerMar(clave, oceano, costa) {
    this.mar = { clave, oceano, costa };
    this.trabajo.pedir();
  }

  /** MapLibre no ha podido leer un blob: desde ahora, el GeoJSON tal cual. */
  sinUrls() {
    if (!this.urls) return;
    this.urls = false;
    this.reponer();
  }

  /** Todo otra vez en el mapa (ver Mapa.reponer). */
  reponer() {
    this.puesto = {};
    this.trabajo.pedir();
  }

  /** Pone en cada fuente lo que toca con el mar y las zonas de ahora (lo que ya está puesto, no se toca). */
  async aplicar() {
    await this.hilos;
    const { activas, mar } = this;
    const de = clase => activas.filter(z => z.sustituye.has(clase));
    const [costa, rios, lagos] = CLASES_ZONA.map(de);
    const ids = zonas => zonas.map(z => z.id).join('|');
    const pedidos = [
      ['oceano', mar.clave, mar.oceano, costa],
      ['costa', mar.clave, mar.costa, costa],
      ['costas-locales', 'base', this.originales['costas-locales'], costa],
      ['rios', 'base', this.originales.rios, rios],
      ['lagos', 'base', this.originales.lagos, lagos],
    ];
    const aguas = {};
    const nuevas = [];
    for (const [fuente, origen, datos, zonas] of pedidos) {
      const clave = `${fuente}#${origen}#${ids(zonas)}`;
      if (fuente === 'rios' || fuente === 'lagos') aguas[fuente] = zonas.length ? clave : null;
      if (this.puesto[fuente] === clave) continue;
      const enteros = fuente === 'rios' ? 'curvas://base/aguas/rios.geojson' : datos;
      nuevas.push([fuente, clave, zonas.length ? await this.recortada(clave, datos, zonas, fuente === 'rios') : enteros]);
      if (this.mar !== mar || this.activas !== activas) return; // ya toca otra cosa: la vuelta siguiente lo pone todo
    }
    // Todas a la vez, cuando están listas: a medias se vería el mar recortado sin su tierra.
    for (const [fuente, clave, nuevo] of nuevas) {
      this.map.getSource(fuente)?.setData(nuevo);
      this.puesto[fuente] = clave;
    }
    // Dentro de las zonas que cambian la costa, la tierra va debajo de todo: lo que era mar en la capa base ya no lo es.
    const claveTierra = ids(costa);
    if (this.puesto['zonas-geografia'] !== claveTierra) {
      this.map.getSource('zonas-geografia')?.setData(costa.length
        ? { type: 'FeatureCollection', features: costa.map(z => ({ type: 'Feature', properties: { id: z.id }, geometry: z.geometria })) }
        : VACIO);
      this.puesto['zonas-geografia'] = claveTierra;
    }
    // Los nombres de los ríos y los lagos, con lo que se ve.
    const claveAguas = `${aguas.rios}#${aguas.lagos}`;
    if (this.puesto.aguas !== claveAguas) {
      this.puesto.aguas = claveAguas;
      const leer = clave => (clave ? JSON.parse(this.recortadas.get(clave).texto) : null);
      this.alCambiarAguas?.(leer(aguas.rios), leer(aguas.lagos));
    }
  }

  /** Una capa sin lo que cae dentro de las zonas (del hilo, o de los guardados): su blob o su GeoJSON. Con `curvas`, después en curva. */
  async recortada(clave, datos, zonas, curvas) {
    let hecha = this.recortadas.get(clave);
    if (!hecha) {
      const texto = await this.recortar(datos, zonas.map(z => z.geometria), curvas);
      hecha = { texto, url: this.urls ? URL.createObjectURL(new Blob([texto], { type: 'application/json' })) : null };
      this.recortadas.set(clave, hecha);
      // Las más viejas se sueltan, salvo las que están puestas (MapLibre puede estar leyéndolas).
      for (const [vieja, otra] of this.recortadas) {
        if (this.recortadas.size <= GUARDADOS) break;
        if (Object.values(this.puesto).includes(vieja)) continue;
        if (otra.url) URL.revokeObjectURL(otra.url);
        this.recortadas.delete(vieja);
      }
    } else {
      this.recortadas.delete(clave);
      this.recortadas.set(clave, hecha); // la más reciente, al final
    }
    return this.urls && hecha.url ? hecha.url : JSON.parse(hecha.texto);
  }

  /** El texto del GeoJSON de `datos` (una dirección o un GeoJSON) sin las zonas: en el otro hilo o, si no hay, aquí. */
  async recortar(datos, geometrias, curvas) {
    if (this.hilo === undefined) {
      try {
        this.hilo = new Worker(new URL('./zonas-hilo.js', import.meta.url), { type: 'module' });
        this.hilo.onmessage = ({ data }) => {
          const espera = this.esperando.get(data.id);
          this.esperando.delete(data.id);
          if (data.error) espera?.reject(new Error(data.error));
          else espera?.resolve(data.capas.capa);
        };
        this.hilo.onerror = evento => {
          console.warn('Zonas de geografía: el otro hilo ha fallado; se recorta en el principal', evento.message);
          for (const { reject } of this.esperando.values()) reject(new Error('hilo'));
          this.esperando.clear();
          this.hilo = null;
        };
      } catch (error) {
        console.warn('Zonas de geografía: sin otro hilo', error);
        this.hilo = null;
      }
    }
    if (this.hilo) {
      try {
        const id = this.siguiente++;
        return await new Promise((resolve, reject) => {
          this.esperando.set(id, { resolve, reject });
          this.hilo.postMessage({ id, zonas: geometrias, capas: { capa: datos }, curvas });
        });
      } catch (error) {
        if (this.hilo) throw error; // un error de las cuentas, no del hilo
      }
    }
    const geojson = typeof datos === 'string' ? await fetch(datos).then(r => r.json()) : datos;
    const resto = restarColeccion(geojson, prepararZonas(geometrias));
    return JSON.stringify(curvas ? enCurva(resto) : resto);
  }
}
