/**
 * Qué parte del mundo se ve, para no rehacer nada por lo que cambia en otra.
 *
 * Al mover el deslizador empiezan y acaban cosas por todo el mundo: un lago en
 * Asia, un estado en América. Si no caen en la pantalla no hay nada que cambiar
 * en ella. El encuadre es lo que se ve y la mitad más por cada lado, para que al
 * mover un poco el mapa ya esté bien; cuando la vista se sale de él, se hace uno
 * nuevo y se avisa a quien se haya apuntado, para que ponga al día lo que entra.
 *
 * Para saber si hay algo que cambiar, cada fuente tiene la lista de cuándo y dónde
 * empieza o acaba algo en ella (listaDeCambios): entre el año que se ve y el del
 * deslizador, ¿cae alguno en el encuadre?
 */

const TODO = 300;    // si se ven más grados que estos de largo, es que se ve el mundo entero
const MUNDO = [[-Infinity, -Infinity, Infinity, Infinity]];

/** La caja [oeste, sur, este, norte] de una geometría de GeoJSON. */
export function cajaDeGeometria({ coordinates = [] } = {}) {
  let [oeste, sur, este, norte] = [Infinity, Infinity, -Infinity, -Infinity];
  const recorrer = c => {
    if (typeof c[0] !== 'number') { for (const x of c) recorrer(x); return; }
    if (c[0] < oeste) oeste = c[0];
    if (c[0] > este) este = c[0];
    if (c[1] < sur) sur = c[1];
    if (c[1] > norte) norte = c[1];
  };
  recorrer(coordinates);
  return [oeste, sur, este, norte];
}

const FILA = 5; // lo que ocupa cada cambio en una lista: su año y su caja

/** Una lista de cambios, [año, oeste, sur, este, norte, año, …] por orden de años (plana: se pasa de un hilo a otro), de sus filas. */
export const listaDeCambios = filas => Float64Array.from(filas.sort((a, b) => a[0] - b[0]).flat());

const cajas = new WeakMap(); // geometría → su caja: las de los ríos y las costas se piden muchas veces

/** La lista de cambios de unos rasgos de GeoJSON (sus propiedades `desde` y `hasta`). */
export function cambiosDe(rasgos) {
  return listaDeCambios(rasgos.flatMap(({ properties: { desde, hasta }, geometry }) => {
    const anios = [desde, hasta].filter(Number.isFinite);
    if (anios.length && !cajas.has(geometry)) cajas.set(geometry, cajaDeGeometria(geometry));
    return anios.map(anio => [anio, ...cajas.get(geometry)]);
  }));
}

/** Cuántos cambios de la lista han llegado ya en el año t. */
function llegados(cambios, t) {
  let [a, b] = [0, cambios.length / FILA];
  while (a < b) { const m = (a + b) >> 1; if (cambios[m * FILA] <= t) a = m + 1; else b = m; }
  return a;
}

/** Si entre los años t0 y t1 empieza o acaba algo de la lista en lo que se ve. */
export function cambiaAlgo(cambios, t0, t1, encuadre) {
  const [a, b] = [llegados(cambios, Math.min(t0, t1)), llegados(cambios, Math.max(t0, t1))];
  for (let i = a; i < b; i++) if (encuadre.toca(cambios, i * FILA + 1)) return true;
  return false;
}

export class Encuadre {
  /**
   * @param map  el mapa de MapLibre
   * @param {number} margen  cuánto más allá de la pantalla por cada lado, en pantallas
   */
  constructor(map, margen = 0.5) {
    Object.assign(this, { map, margen });
    this.cajas = MUNDO; // las que se ven: una, o dos si la vista cruza el antimeridiano
    this.oyentes = new Set();
    map.on('move', () => this.mirar());
  }

  /** Llama a `oyente()` cada vez que el encuadre es otro. */
  alCambiar(oyente) { this.oyentes.add(oyente); }

  /** Lo que se ve ahora: [oeste, sur, este, norte], con el este sin dar la vuelta (puede pasar de 180); null si es el mundo entero. */
  vista() {
    const b = this.map.getBounds(), [oeste, sur, este, norte] = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    return [oeste, sur, este, norte].every(Number.isFinite) && este - oeste < TODO ? [oeste, sur, este, norte] : null;
  }

  mirar() {
    const v = this.vista();
    if (v ? this.amplia && v[0] >= this.amplia[0] && v[1] >= this.amplia[1] && v[2] <= this.amplia[2] && v[3] <= this.amplia[3] : this.cajas === MUNDO) return;
    if (!v) {
      this.amplia = null;
      this.cajas = MUNDO;
    } else {
      const [dx, dy] = [(v[2] - v[0]) * this.margen, (v[3] - v[1]) * this.margen], a = this.amplia = [v[0] - dx, v[1] - dy, v[2] + dx, v[3] + dy];
      if (a[2] - a[0] >= 360) this.cajas = [[-Infinity, a[1], Infinity, a[3]]];
      else {
        const vuelta = 360 * Math.floor((a[0] + 180) / 360), [oeste, este] = [a[0] - vuelta, a[2] - vuelta]; // el oeste, entre −180 y 180
        this.cajas = este <= 180 ? [[oeste, a[1], este, a[3]]] : [[oeste, a[1], 180, a[3]], [-180, a[1], este - 360, a[3]]];
      }
    }
    for (const oyente of this.oyentes) oyente();
  }

  /** Si la caja que hay en `lista` desde `i` (oeste, sur, este, norte) cae en él, aunque sea en parte. */
  toca(lista, i = 0) {
    return this.cajas.some(c => lista[i] <= c[2] && lista[i + 2] >= c[0] && lista[i + 1] <= c[3] && lista[i + 3] >= c[1]);
  }
}
