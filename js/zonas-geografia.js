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
 *   Primero se cortan y después se ponen en curva, para que lleguen al borde
 *   donde los datos dicen, que es donde empiezan los de la zona;
 * - los lagos: igual.
 *
 * Una `tierra` de los datos (una isla que el mar se comió) es también una zona,
 * que solo sustituye la costa: el mar pierde ese sitio en sus años.
 *
 * Restar las zonas al mar del mundo es caro: se hace en otro hilo (aguas.js),
 * una vez por cada mar y cada juego de zonas (se guardan los últimos), y manda
 * lo último (ultimo.js), como las costas al mover el deslizador. Mientras se
 * mueve, una zona que no se ve (encuadre.js) se queda como estaba y, si cambia el
 * mar, sin recortar; al parar, como toca. Lo que ninguna zona corta va tal cual,
 * menos los ríos, que siempre pasan por ese hilo: los pone en curva y los afina.
 * Con lo que se ve, rios.js pone las desembocaduras y los nombres.
 */

import { hiloDeAguas } from './aguas.js';
import { direccionDelMar } from './cortar-mar.js';
import { cajaDeGeometria } from './encuadre.js';
import { Ultimo } from './ultimo.js';

const VACIO = { type: 'FeatureCollection', features: [] };
const GUARDADOS = 12; // capas ya recortadas que se guardan (para ir y volver por los años sin rehacerlas)
export const CLASES_ZONA = ['costa', 'rios', 'lagos'];

export class ZonasGeografia {
  /**
   * @param map  el mapa de MapLibre (con las fuentes 'oceano', 'costa', 'rios', 'lagos', 'costas-locales' y 'zonas-geografia')
   * @param {string} base  URL de la app
   * @param encuadre  lo que se ve del mapa (encuadre.js)
   * @param {Promise} hilos  se cumple cuando los hilos de MapLibre saben leer blobs (maplibre-hilo.mjs)
   * @param {(capas) => void} alPoner  lo que se ve ahora de la capa base, cuando ya está en el mapa: primero {rios, lagos}
   *   y después, con el mar, {rios, lagos, oceano, locales} (cada una como las pide aguas.js)
   * @param {() => Promise} marListo  se cumple cuando el mar de la época (ponerMar) es el del año en que se está
   */
  constructor(map, base, encuadre, hilos, { alPoner, marListo }) {
    Object.assign(this, { map, base, encuadre, hilos, alPoner, marListo });
    this.zonas = [];
    this.versiones = new Map(); // id de una zona → {forma, n}: cuántas veces ha cambiado
    this.activas = [];
    this.claveActivas = '';
    this.anio = 0;
    this.deprisa = false;
    this.urls = typeof Blob !== 'undefined'; // pasar lo recortado a MapLibre como blobs (hasta que no pueda leerlos)
    const url = ruta => new URL(ruta, base).href;
    this.originales = { rios: url('base/aguas/rios.geojson'), lagos: url('base/aguas/lagos.geojson'), 'costas-locales': url('base/aguas/costas.geojson') };
    this.mar = { clave: 'hoy', oceano: url('base/fisica/oceano.geojson'), costa: url('base/fisica/costa.geojson') };
    // Fuente → clave de lo que tiene puesto. Al empezar, lo que trae el estilo del mapa (sin zonas): no se vuelve a poner.
    // Los ríos no vienen en el estilo.
    this.puesto = { oceano: 'oceano#hoy#', costa: 'costa#hoy#', 'costas-locales': 'costas-locales#base#', lagos: 'lagos#base#',
                    'zonas-geografia': '' };
    this.recortadas = new Map();  // clave → {blob, url} (las últimas)
    this.trabajo = new Ultimo(() => this.aplicar(), 'costa');
    // Lo que el otro hilo va a necesitar siempre, mientras llegan los datos.
    hiloDeAguas().encolar({ hacer: 'preparar' }).catch(error => console.warn('Ríos y costas: no se pudieron leer', error));
  }

  /** Las zonas de los datos: [{id, desde, hasta, sustituye: Set, geometria}] (modelo.zonasGeografia). */
  setZonas(zonas) {
    // La clave de cada una cambia si cambia su forma (al corregirla, con la misma id): lo ya recortado no vale.
    this.zonas = (zonas || []).map(zona => {
      const forma = JSON.stringify(zona.geometria), antes = this.versiones.get(zona.id);
      const version = antes?.forma === forma ? antes : { forma, n: (antes?.n || 0) + 1 };
      this.versiones.set(zona.id, version);
      return { ...zona, clave: `${zona.id}@${version.n}`, caja: cajaDeGeometria(zona.geometria) };
    });
    this.claveActivas = null;
    this.actualizar(this.anio);
  }

  /**
   * El año del deslizador: si cambian las zonas, se rehace lo que sustituyen.
   * `deprisa`: se está moviendo, y las que no se ven pueden esperar.
   */
  actualizar(t, deprisa = false) {
    Object.assign(this, { anio: t, deprisa });
    this.mirar();
  }

  mirar(otroMar = false) {
    const { anio, encuadre, deprisa, activas: antes } = this;
    const activas = this.zonas.filter(z => (deprisa && !encuadre.toca(z.caja) ? !otroMar && antes.some(a => a.clave === z.clave) : z.desde <= anio && anio < z.hasta));
    const clave = activas.map(z => z.clave).join('|');
    if (clave === this.claveActivas) return;
    this.claveActivas = clave;
    this.activas = activas;
    this.trabajo.pedir();
  }

  /** El mar y la costa de la época (de costas.js: la dirección de un GeoJSON o el GeoJSON mismo); `clave` dice cuál es. */
  ponerMar(clave, oceano, costa) {
    this.mar = { clave, oceano, costa };
    this.mirar(true);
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
    const { activas, mar } = this, haCambiado = () => this.mar !== mar || this.activas !== activas;
    const [costa, rios, lagos] = CLASES_ZONA.map(clase => activas.filter(z => z.sustituye.has(clase)));
    const claves = zonas => zonas.map(z => z.clave).join('|');
    const capa = (fuente, origen, datos, zonas) => ({ fuente, clave: `${fuente}#${origen}#${claves(zonas)}`, datos, zonas: zonas.map(z => z.geometria) });
    const capas = {
      oceano: capa('oceano', mar.clave, mar.oceano, costa),
      costa: capa('costa', mar.clave, mar.costa, costa),
      locales: capa('costas-locales', 'base', this.originales['costas-locales'], costa),
      rios: capa('rios', 'base', this.originales.rios, rios),
      lagos: capa('lagos', 'base', this.originales.lagos, lagos),
    };
    // Los ríos y los lagos, en cuanto están; el mar, que tarda más, a la vez que su costa y la tierra de las zonas: a
    // medias se vería recortado y sin nada debajo.
    if (!await this.ponerJuntas([capas.rios], haCambiado) || !await this.ponerJuntas([capas.lagos], haCambiado)) return;
    this.alPoner?.({ rios: capas.rios, lagos: capas.lagos });
    if (costa.length) await this.marListo?.(); // si el de la época está al llegar, recortar el de antes sería perder el tiempo
    if (haCambiado() || !await this.ponerJuntas([capas.oceano, capas.costa, capas.locales], haCambiado)) return;
    // Dentro de las zonas que cambian la costa, la tierra va debajo de todo: lo que era mar en la capa base ya no lo es.
    const claveTierra = claves(costa);
    if (this.puesto['zonas-geografia'] !== claveTierra) {
      this.map.getSource('zonas-geografia')?.setData(costa.length
        ? { type: 'FeatureCollection', features: costa.map(z => ({ type: 'Feature', properties: { id: z.id }, geometry: z.geometria })) }
        : VACIO);
      this.puesto['zonas-geografia'] = claveTierra;
    }
    this.alPoner?.({ rios: capas.rios, lagos: capas.lagos, oceano: capas.oceano, locales: capas.locales });
  }

  /** Prepara unas capas y, cuando están todas, las pone. Devuelve false si entre tanto toca otra cosa (la vuelta siguiente lo pone todo). */
  async ponerJuntas(capas, haCambiado) {
    const nuevas = [];
    for (const { fuente, ...pedida } of capas) {
      if (this.puesto[fuente] === pedida.clave) continue;
      try {
        const entera = fuente === 'oceano' ? direccionDelMar(pedida.datos) : pedida.datos;
        nuevas.push([fuente, pedida.clave, fuente === 'rios' || pedida.zonas.length ? await this.recortada(fuente, pedida) : entera]);
      } catch (error) {
        console.warn(`Zonas de geografía: no se pudo preparar «${fuente}»; se queda como estaba`, error); // y las demás, como toca
      }
      if (haCambiado()) return false;
    }
    for (const [fuente, clave, nuevo] of nuevas) {
      this.map.getSource(fuente)?.setData(nuevo);
      this.puesto[fuente] = clave;
    }
    return true;
  }

  /** Una capa sin lo que cae dentro de las zonas (del hilo, o de las guardadas): la dirección de su blob o su GeoJSON. */
  async recortada(fuente, { clave, datos, zonas }) {
    let hecha = this.recortadas.get(clave);
    if (hecha) {
      this.recortadas.delete(clave);
      this.recortadas.set(clave, hecha); // la más reciente, al final
    } else {
      hecha = await hiloDeAguas().encolar({ hacer: fuente === 'rios' ? 'rios' : 'capa', clave, datos, zonas });
      this.recortadas.set(clave, hecha);
      // Las más viejas se sueltan, salvo las que están puestas (MapLibre puede estar leyéndolas).
      for (const [vieja, otra] of this.recortadas) {
        if (this.recortadas.size <= GUARDADOS) break;
        if (Object.values(this.puesto).includes(vieja) || vieja === clave) continue;
        if (otra.url) URL.revokeObjectURL(otra.url);
        this.recortadas.delete(vieja);
      }
    }
    if (!this.urls) return JSON.parse(await hecha.blob.text());
    return (hecha.url ??= URL.createObjectURL(hecha.blob));
  }
}
