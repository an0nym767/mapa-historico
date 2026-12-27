/**
 * Las costas de la prehistoria (base/costas/, ver herramientas/importar_costas.py
 * y base/costas/FUENTES.md). Hasta hace unos 7000 años el mar estuvo más bajo
 * (unos 120 m en el último máximo glacial) y las plataformas continentales
 * estaban al aire. Antes del año `hasta`, el mar y la costa son los de la época
 * más cercana; después, los de hoy (base/fisica/).
 *
 * Cada costa (costa-<n>.json) es el mar de esa época en piezas: tramos de los
 * anillos del mar de hoy ([anillo, primer vértice, ±cuántos], con el signo
 * según el sentido) y tramos nuevos ([-1, x, y, dx, dy, …], en milésimas de
 * grado y en diferencias). Los polígonos se arman en otro hilo
 * (costas-armar.js) con el mar de hoy, que ya está en la app, y aquí se cambian
 * los datos de las fuentes 'oceano' (el mar de encima, que recorta los colores
 * por la costa) y 'costa'. Mientras se ve
 * una costa antigua, el fondo del mapa es del color de la tierra: así lo que
 * estaba al aire se ve como tierra sin más capas. Cada costa se descarga la
 * primera vez que hace falta.
 *
 * Después, en los años de una costa local de tierra (el promontorio del brazo
 * canópico del Nilo, hoy bajo el mar), el mar es el de hoy sin ella: una costa
 * más («locales» del índice), con el fondo del color de la tierra. Así esa
 * tierra se ve como la de alrededor, con los colores de debajo.
 *
 * Al mover el deslizador por la prehistoria, manda lo último (ver ultimo.js):
 * no se descargan ni se arman las costas de las épocas por las que solo se
 * pasa. Cada costa armada es un blob que MapLibre lee en su hilo
 * (maplibre-hilo.mjs): por el principal no pasa nada de eso. Y mientras se mueve
 * van sin los detalles que no llegan a un píxel, que son dos de cada tres
 * puntos, y no se cambia de costa por una local que no se ve (encuadre.js); al
 * parar, la de verdad.
 */

import { direccionDelMar } from './cortar-mar.js';
import { atender } from './costas-armar.js';
import { cajaDeGeometria } from './encuadre.js';
import { Hilo } from './hilo.js';
import { Ultimo } from './ultimo.js';

const GUARDADAS = 6; // costas armadas que se guardan (para ir y volver sin rehacerlas)
const PIXELES = 0.6; // al mover el deslizador, los detalles de la costa que no se ponen
const ZOOM_ENTERA = 6; // desde este zoom, siempre entera

export class Costas {
  /**
   * @param map  el mapa de MapLibre (con las fuentes 'oceano' y 'costa' y el fondo 'mar')
   * @param base URL de la app
   * @param colores {mar, tierra}: los del fondo con las costas de hoy y con las antiguas
   * @param encuadre  lo que se ve del mapa
   */
  constructor(map, base, colores, encuadre) {
    Object.assign(this, { map, base, colores, encuadre });
    this.cajasLocales = new Map(); // id de una costa local → su caja (setLocales)
    this.indice = null;
    this.armadas = new Map(); // número y tolerancia de una costa → {mar, costa}
    this.actual = -1;         // la época que se ve (-1: la de hoy)
    this.puesta = '';         // y cuál de las armadas
    this.tosca = false;       // si le faltan detalles
    this.pedido = null;       // el último año pedido
    this.deprisa = false;     // y si vale sin detalles
    this.urls = typeof Blob !== 'undefined'; // pasar las costas a MapLibre como blobs (hasta que no pueda leerlos)
    this.ultimo = new Ultimo(() => this.ponerPedido(), 'costa');
    this.salida = null;       // (clave, mar, costa) => void: quien pone el mar y la costa en el mapa, si no son estas
  }

  cargarIndice() {
    this.cargando = fetch(new URL('base/costas/indice.json', this.base)).then(async r => {
      if (!r.ok) throw new Error(`base/costas/indice.json: ${r.status}`);
      this.indice = await r.json();
    });
    return this.cargando;
  }

  /** Se cumple cuando el mar del último año pedido está puesto (o no se ha podido). */
  async listo() {
    await this.cargando?.catch(() => {});
    await this.ultimo.marcha;
  }

  /**
   * La época que corresponde al año t (la más cercana), o -1 si valen las
   * costas de hoy. Las costas locales de tierra van detrás de las épocas de la
   * prehistoria: la i-ésima es la época pasos.length + i.
   */
  pasoEn(t) {
    const pasos = this.indice?.pasos;
    if (!pasos?.length) return -1;
    if (t >= this.indice.hasta) {
      const i = (this.indice.locales || []).findIndex(x => x.desde <= t && t < x.hasta);
      return i < 0 ? -1 : pasos.length + i;
    }
    let k = 0;
    while (k + 1 < pasos.length && pasos[k + 1].anio <= t) k++;
    if (k + 1 < pasos.length && t - pasos[k].anio > (pasos[k + 1].anio - pasos[k].anio) / 2) k++;
    return k;
  }

  /**
   * Los mares de las épocas de la prehistoria que se ven en algún momento
   * entre `antes` y `despues` (años astronómicos), para exportar una zona:
   * [{anio, desde, hasta, nivel, fuente, mar}], donde [desde, hasta) son los
   * años en que se ve cada uno (hasta la mitad del camino a la época vecina),
   * `nivel` el del mar respecto al de hoy (m; null en las de ICE-6G, que dan la
   * topografía de cada sitio y no un nivel) y `mar`, su GeoJSON.
   */
  async maresEntre(antes, despues) {
    if (!this.indice) await this.cargarIndice();
    const pasos = this.indice.pasos || [];
    const salida = [];
    for (let k = 0; k < pasos.length; k++) {
      const desde = k === 0 ? -Infinity : (pasos[k - 1].anio + pasos[k].anio) / 2;
      const hasta = k === pasos.length - 1 ? this.indice.hasta : (pasos[k].anio + pasos[k + 1].anio) / 2;
      if (hasta <= antes || desde >= despues) continue;
      const { mar } = await this.pedir(pasos[k].forma, true);
      salida.push({ anio: pasos[k].anio, desde, hasta, nivel: pasos[k].nivel ?? null, fuente: pasos[k].f, mar });
    }
    return salida;
  }

  /** El año (astronómico) de la época cuyas costas se ven, o null si son las de hoy (o las de hoy con una costa local). */
  anioVisible() {
    return this.actual >= 0 && this.actual < this.indice.pasos.length ? this.indice.pasos[this.actual].anio : null;
  }

  /** El número de la costa (costa-<n>.json) de la época k. */
  formaDe(k) {
    const pasos = this.indice.pasos;
    return k < pasos.length ? pasos[k].forma : this.indice.locales[k - pasos.length].forma;
  }

  /** Las ids de las costas locales de tierra que van como costa propia (no se pintan encima). */
  localesComoCosta() {
    return [...new Set((this.indice?.locales || []).flatMap(x => x.ids))];
  }

  /** Dónde están las costas locales (los rasgos de base/aguas/costas.geojson). */
  setLocales(rasgos) {
    for (const { properties: { id }, geometry } of rasgos) this.cajasLocales.set(id, cajaDeGeometria(geometry));
  }

  /**
   * Pone el mar y la costa del año t (astronómico), cuando le toque (ver
   * ultimo.js); `deprisa`, si luego se va a pedir otra vez entera (ver tandas.js).
   */
  actualizar(t, deprisa = false) {
    Object.assign(this, { pedido: t, deprisa });
    if (this.indice && (this.ultimo.enMarcha || !this.vale(this.pasoEn(t)))) this.ultimo.pedir();
  }

  /**
   * Si para la época k vale lo que hay en el mapa: es ella, entera. Mientras se
   * mueve el deslizador, también sin detalles, u otra que solo se distingue de
   * ella en unas costas locales que no se ven.
   */
  vale(k) {
    if (!this.deprisa) return k === this.actual && !this.tosca;
    if (k === this.actual) return true;
    const { pasos, locales = [] } = this.indice, esLocal = e => e === -1 || e >= pasos.length;
    if (!esLocal(k) || !esLocal(this.actual)) return false; // las de la prehistoria cambian por todas partes
    const ids = [k, this.actual].filter(e => e >= 0).flatMap(e => locales[e - pasos.length].ids);
    return ids.every(id => this.cajasLocales.has(id) && !this.encuadre.toca(this.cajasLocales.get(id)));
  }

  async ponerPedido() {
    const k = this.pasoEn(this.pedido);
    if (this.vale(k)) return;
    if (k < 0) {
      this.poner(-1, null);
      return;
    }
    const zoom = this.map.getZoom(), tolerancia = this.deprisa && zoom < ZOOM_ENTERA ? Number((PIXELES * 360 / (512 * 2 ** zoom)).toPrecision(1)) : 0;
    const armada = await this.armar(this.formaDe(k), tolerancia);
    // Si entre tanto se ha pedido otra época, la pone la vuelta siguiente (y una sin detalles, que cuesta poco, se ve mientras).
    if (tolerancia || this.pasoEn(this.pedido) === k) this.poner(k, armada, tolerancia);
  }

  /** MapLibre no ha podido leer un blob: desde ahora, el GeoJSON tal cual (y se vuelve a poner la costa). */
  sinUrls() {
    if (!this.urls) return;
    this.urls = false;
    this.armadas.clear();
    this.actual = -2;
    this.ultimo.pedir();
  }

  /** El mar y la costa número n: {clave, mar, costa}, las direcciones de sus blobs (o el GeoJSON, si MapLibre no puede leerlos). Se guardan las últimas. */
  async armar(n, tolerancia) {
    const clave = `${n}|${tolerancia}`, { urls } = this;
    if (this.armadas.has(clave)) return this.armadas.get(clave);
    const { mar, costa } = await this.pedir(n, !urls, tolerancia);
    const armada = urls ? { clave, mar: URL.createObjectURL(mar), costa: URL.createObjectURL(costa), urls } : { clave, mar, costa };
    this.armadas.set(clave, armada);
    for (const [vieja, otra] of this.armadas) {
      if (this.armadas.size <= GUARDADAS) break;
      if (vieja === this.puesta || vieja === clave) continue; // la que se ve no se suelta: MapLibre puede estar leyéndola
      if (otra.urls) [otra.mar, otra.costa].forEach(url => URL.revokeObjectURL(url));
      this.armadas.delete(vieja);
    }
    return armada;
  }

  /** Lo mismo, del hilo que las arma: como blobs o como GeoJSON. */
  pedir(n, geojson, tolerancia = 0) {
    this.hilo ??= new Hilo(new URL('./costas-hilo.js', import.meta.url), atender, 'Costas');
    return this.hilo.encolar({ n, base: new URL('.', this.base).href, geojson, tolerancia });
  }

  poner(k, armada, tolerancia = 0) {
    const [mar, costa] = k < 0
      ? [new URL('base/fisica/oceano.geojson', this.base).href, new URL('base/fisica/costa.geojson', this.base).href]
      : [armada.mar, armada.costa];
    // Con zonas de geografía (zonas-geografia.js), el mar y la costa pasan antes por ellas, que los ponen.
    if (this.salida) this.salida(k < 0 ? 'hoy' : `epoca-${armada.clave}${armada.urls ? '' : '-sin-blobs'}`, mar, costa);
    else {
      this.map.getSource('oceano')?.setData(direccionDelMar(mar));
      this.map.getSource('costa')?.setData(costa);
    }
    // Con las costas de hoy, el fondo es el mar (y la tierra, una capa); con las antiguas, el fondo es la tierra y el
    // mar de entonces la tapa: lo que estaba al aire queda del color de la tierra.
    if (this.map.getLayer('mar')) this.map.setPaintProperty('mar', 'background-color', k < 0 ? this.colores.mar : this.colores.tierra);
    Object.assign(this, { actual: k, puesta: armada?.clave || '', tosca: tolerancia > 0 });
  }
}
