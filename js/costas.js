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
 * grado y en diferencias). Aquí se arman los polígonos con el mar de hoy, que
 * ya está en la app, y se cambian los datos de las fuentes 'oceano' (el mar
 * de encima, que recorta los colores por la costa) y 'costa'. Mientras se ve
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
 * pasa. Cada costa armada se guarda también como blob, para que MapLibre la
 * lea en su hilo (pasarle el GeoJSON desde aquí lo copiaría cada vez).
 */

import { Ultimo } from './ultimo.js';

const VACIO = { type: 'FeatureCollection', features: [] };
const ESCALA = 1000;
const GUARDADAS = 4; // costas armadas que se guardan (para ir y volver sin rehacerlas)

export class Costas {
  /**
   * @param map  el mapa de MapLibre (con las fuentes 'oceano' y 'costa' y el fondo 'mar')
   * @param base URL de la app
   * @param colores {mar, tierra}: los del fondo con las costas de hoy y con las antiguas
   */
  constructor(map, base, colores) {
    this.map = map;
    this.base = base;
    this.colores = colores;
    this.indice = null;
    this.anillos = null;     // los anillos del mar de hoy, como los lee el importador
    this.armadas = new Map(); // número de costa → {mar, costa} (GeoJSON)
    this.actual = -1;         // la época que se ve (-1: la de hoy)
    this.pedido = null;       // el último año pedido
    this.urls = typeof Blob !== 'undefined'; // pasar las costas a MapLibre como blobs (hasta que no pueda leerlos)
    this.ultimo = new Ultimo(() => this.ponerPedido(), 'costa');
    this.salida = null;       // (clave, mar, costa) => void: quien pone el mar y la costa en el mapa, si no son estas
  }

  async cargarIndice() {
    const r = await fetch(new URL('base/costas/indice.json', this.base));
    if (!r.ok) throw new Error(`base/costas/indice.json: ${r.status}`);
    this.indice = await r.json();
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
      const armada = await this.armar(pasos[k].forma);
      salida.push({ anio: pasos[k].anio, desde, hasta, nivel: pasos[k].nivel ?? null, fuente: pasos[k].f, mar: armada.mar });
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

  /** Pone el mar y la costa del año t (astronómico), cuando le toque (ver ultimo.js). */
  actualizar(t) {
    this.pedido = t;
    if (this.indice) this.ultimo.pedir();
  }

  async ponerPedido() {
    const k = this.pasoEn(this.pedido);
    if (k === this.actual) return;
    if (k < 0) {
      this.poner(-1, null);
      return;
    }
    const armada = await this.armar(this.formaDe(k));
    if (this.pasoEn(this.pedido) === k) this.poner(k, armada); // si entre tanto se ha pedido otra época, la pone la vuelta siguiente
  }

  /** MapLibre no ha podido leer un blob: desde ahora, el GeoJSON tal cual (y se vuelve a poner la costa). */
  sinUrls() {
    if (!this.urls) return;
    this.urls = false;
    const k = this.actual;
    this.actual = -2;
    if (k >= 0) this.poner(k, this.armadas.get(this.formaDe(k)));
  }

  /** Los anillos del mar de hoy, en el mismo orden que el importador (rasgo, polígono, anillo), sin el punto repetido. */
  async cargarAnillos() {
    if (this.anillos) return;
    const r = await fetch(new URL('base/fisica/oceano.geojson', this.base));
    if (!r.ok) throw new Error(`base/fisica/oceano.geojson: ${r.status}`);
    const anillos = [];
    for (const f of (await r.json()).features) {
      const g = f.geometry;
      for (const p of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
        for (const anillo of p) anillos.push(anillo.slice(0, -1));
      }
    }
    this.anillos = anillos;
  }

  async armar(n) {
    if (this.armadas.has(n)) return this.armadas.get(n);
    const [, datos] = await Promise.all([this.cargarAnillos(), fetch(new URL(`base/costas/costa-${n}.json`, this.base)).then(r => {
      if (!r.ok) throw new Error(`base/costas/costa-${n}.json: ${r.status}`);
      return r.json();
    })]);
    const poligonos = datos.mar.map(p => p.map(piezas => this.anillo(piezas)));
    const armada = {
      mar: { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: poligonos } }] },
      costa: { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: lineasDeCosta(poligonos) } }] },
    };
    if (this.urls) {
      armada.urlMar = URL.createObjectURL(new Blob([JSON.stringify(armada.mar)], { type: 'application/json' }));
      armada.urlCosta = URL.createObjectURL(new Blob([JSON.stringify(armada.costa)], { type: 'application/json' }));
    }
    this.armadas.set(n, armada);
    if (this.armadas.size > GUARDADAS) {
      const [vieja, otra] = this.armadas.entries().next().value;
      // La que se ve no se suelta (MapLibre puede estar leyéndola).
      if (this.actual < 0 || this.formaDe(this.actual) !== vieja) {
        if (otra.urlMar) URL.revokeObjectURL(otra.urlMar);
        if (otra.urlCosta) URL.revokeObjectURL(otra.urlCosta);
        this.armadas.delete(vieja);
      }
    }
    return armada;
  }

  /** Un anillo a partir de sus piezas (cerrado, como pide GeoJSON). */
  anillo(piezas) {
    const puntos = [];
    for (const pieza of piezas) {
      if (pieza[0] >= 0) {
        const [r, i, n] = pieza;
        const anillo = this.anillos[r], m = anillo.length, paso = n > 0 ? 1 : -1;
        for (let k = 0; k < Math.abs(n); k++) puntos.push(anillo[((i + paso * k) % m + m) % m]);
      } else {
        let x = 0, y = 0;
        for (let k = 1; k < pieza.length; k += 2) {
          x += pieza[k];
          y += pieza[k + 1];
          puntos.push([x / ESCALA, y / ESCALA]);
        }
      }
    }
    if (puntos.length) puntos.push(puntos[0]);
    return puntos;
  }

  poner(k, armada) {
    const [mar, costa] = k < 0
      ? [new URL('base/fisica/oceano.geojson', this.base).href, new URL('base/fisica/costa.geojson', this.base).href]
      : [this.urls && armada.urlMar ? armada.urlMar : armada.mar, this.urls && armada.urlCosta ? armada.urlCosta : armada.costa];
    // Con zonas de geografía (zonas-geografia.js), el mar y la costa pasan antes por ellas, que los ponen.
    if (this.salida) this.salida(k < 0 ? 'hoy' : `epoca-${k}${this.urls ? '' : '-sin-blobs'}`, mar, costa);
    else {
      this.map.getSource('oceano')?.setData(mar);
      this.map.getSource('costa')?.setData(costa);
    }
    // Con las costas de hoy, el fondo es el mar (y la tierra, una capa); con las antiguas, el fondo es la tierra y el
    // mar de entonces la tapa: lo que estaba al aire queda del color de la tierra.
    if (this.map.getLayer('mar')) this.map.setPaintProperty('mar', 'background-color', k < 0 ? this.colores.mar : this.colores.tierra);
    this.actual = k;
  }
}

/** La costa de un mar: el borde de sus polígonos, sin los tramos que van por el borde del mundo (el antimeridiano y los polos). */
function lineasDeCosta(poligonos) {
  const borde = ([x, y]) => Math.abs(x) >= 179.9999 || Math.abs(y) >= 89.9999;
  const lineas = [];
  for (const poligono of poligonos) {
    for (const anillo of poligono) {
      let linea = [];
      for (let k = 0; k < anillo.length; k++) {
        const p = anillo[k];
        if (linea.length && borde(p) && borde(linea[linea.length - 1])) {
          if (linea.length > 1) lineas.push(linea);
          linea = [p];
        } else linea.push(p);
      }
      if (linea.length > 1) lineas.push(linea);
    }
  }
  return lineas;
}
