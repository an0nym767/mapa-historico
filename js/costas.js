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
 */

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
    this.pedido = null;       // el último año pedido (las cargas que llegan tarde miran si sigue siendo ese)
  }

  async cargarIndice() {
    const r = await fetch(new URL('base/costas/indice.json', this.base));
    if (!r.ok) throw new Error(`base/costas/indice.json: ${r.status}`);
    this.indice = await r.json();
  }

  /** La época que corresponde al año t (la más cercana), o -1 si valen las costas de hoy. */
  pasoEn(t) {
    const pasos = this.indice?.pasos;
    if (!pasos?.length || t >= this.indice.hasta) return -1;
    let k = 0;
    while (k + 1 < pasos.length && pasos[k + 1].anio <= t) k++;
    if (k + 1 < pasos.length && t - pasos[k].anio > (pasos[k + 1].anio - pasos[k].anio) / 2) k++;
    return k;
  }

  /** El año (astronómico) de la época cuyas costas se ven, o null si son las de hoy. */
  anioVisible() {
    return this.actual >= 0 ? this.indice.pasos[this.actual].anio : null;
  }

  /** Pone el mar y la costa del año t (astronómico). */
  async actualizar(t) {
    this.pedido = t;
    const k = this.pasoEn(t);
    if (k === this.actual) return;
    if (k < 0) {
      this.poner(-1, null);
      return;
    }
    const armada = await this.armar(this.indice.pasos[k].forma);
    if (this.pasoEn(this.pedido) === k) this.poner(k, armada); // si entre tanto se ha pedido otro año, lo pone su llamada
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
    this.armadas.set(n, armada);
    if (this.armadas.size > GUARDADAS) this.armadas.delete(this.armadas.keys().next().value);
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
    const fuente = id => this.map.getSource(id);
    if (k < 0) {
      fuente('oceano')?.setData(new URL('base/fisica/oceano.geojson', this.base).href);
      fuente('costa')?.setData(new URL('base/fisica/costa.geojson', this.base).href);
    } else {
      fuente('oceano')?.setData(armada.mar);
      fuente('costa')?.setData(armada.costa);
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
