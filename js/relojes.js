/**
 * Los relojes del mapa: qué hay que rehacer cuando se mueve el deslizador.
 *
 * Lo que se ve en cada año lo deciden los filtros de las capas (tiempo.js), y
 * MapLibre los aplica al preparar las teselas de cada fuente en sus hilos: si
 * un filtro lee el año del deslizador, con cada cambio de año hay que preparar
 * otra vez todas las teselas de esa fuente, aunque en ella no cambie nada.
 * Hasta la 0.17.3 se rehacían así unas dieciséis fuentes en cada paso.
 *
 * Aquí cada fuente tiene su reloj: el año que leen sus filtros. Solo avanza
 * hasta el del deslizador cuando, entre los dos, algo de esa fuente empieza o
 * acaba; entre tanto se ve exactamente lo mismo, y no se toca.
 *
 * Los elementos y sus áreas, además, se encienden y se apagan poco a poco. Su
 * opacidad va en el estado de cada rasgo (feature-state), que MapLibre cambia
 * sin rehacer las teselas, y solo la de los que cambian.
 */

const PASOS = 50; // de cuántos escalones es la opacidad de un rasgo: no se distinguen, y al mover el deslizador cambian menos

/** Cuántas fechas de la lista (ordenada) han llegado ya en el año t. */
function llegadas(fechas, t) {
  let [a, b] = [0, fechas.length];
  while (a < b) { const m = (a + b) >> 1; if (fechas[m] <= t) a = m + 1; else b = m; }
  return a;
}

export class Relojes {
  /**
   * @param map  el mapa de MapLibre, con el estado de estadoInicial() (tiempo.js)
   * @param {number} anio  el del deslizador
   * @param {string[]} sinFechas  los relojes de las fuentes que se ven desde el principio y cuyas fechas aún no se saben:
   *   hasta que se digan (conFechas), avanzan con cada año
   */
  constructor(map, anio, sinFechas = []) {
    Object.assign(this, { map, anio, margen: 0 });
    this.fechas = new Map(sinFechas.map(reloj => [reloj, { fechas: null, hechas: NaN }])); // reloj → {fechas, cuántas han llegado}
    this.rasgos = new Map();  // fuente → {reloj, lista: [{id, ve, opacidad, visible(t, margen), cuanto(t, margen)}]}
  }

  /** El reloj de una fuente cuyos rasgos se ven o no según sus fechas (`fechas`: las de todos). */
  conFechas(reloj, fechas) {
    this.fechas.set(reloj, { fechas: Float64Array.from(new Set(fechas.filter(Number.isFinite))).sort(), hechas: -1 });
    this.mirarFechas(reloj);
  }

  /**
   * Los rasgos de una fuente que se encienden y se apagan poco a poco: su opacidad y, si se da, el reloj de sus filtros.
   * @param {string} fuente  sus rasgos llevan una id (o la fuente, `promoteId`)
   * @param {{id, visible: (t, margen) => boolean, cuanto: (t, margen) => number}[]} rasgos  `visible`, lo mismo que el
   *   filtro de sus capas; `cuanto`, su opacidad (de 0 a 1)
   */
  conRasgos(fuente, rasgos, reloj = null) {
    const antes = new Map((this.rasgos.get(fuente)?.lista || []).map(r => [r.id, r.opacidad]));
    const lista = [...new Map(rasgos.map(r => [r.id, r])).values()].map(r => ({ ...r, ve: null, opacidad: antes.get(r.id) || 0 }));
    for (const { id } of lista) antes.delete(id);
    for (const [id, opacidad] of antes) if (opacidad) this.map.removeFeatureState({ source: fuente, id }); // los que ya no están
    this.rasgos.set(fuente, { reloj, lista });
    this.mirarRasgos(fuente);
  }

  /** El año del deslizador, y su margen (en años; ver tiempo.js). */
  actualizar(anio, margen) {
    Object.assign(this, { anio, margen });
    for (const reloj of this.fechas.keys()) this.mirarFechas(reloj);
    for (const fuente of this.rasgos.keys()) this.mirarRasgos(fuente);
  }

  /** Todo otra vez en el mapa: MapLibre lo ha rehecho (al volver a la app en el móvil, ver Mapa.reponer). */
  reponer() {
    for (const reloj of this.fechas.values()) reloj.hechas = -1;
    for (const { lista } of this.rasgos.values()) for (const r of lista) Object.assign(r, { ve: null, opacidad: 0 });
    this.actualizar(this.anio, this.margen);
  }

  avanzar(reloj, valor) { this.map.setGlobalStateProperty(`reloj-${reloj}`, valor); }

  mirarFechas(nombre) {
    const reloj = this.fechas.get(nombre);
    const hechas = reloj.fechas ? llegadas(reloj.fechas, this.anio) : NaN;
    if (hechas === reloj.hechas) return;
    reloj.hechas = hechas;
    this.avanzar(nombre, this.anio);
  }

  mirarRasgos(fuente) {
    const { reloj, lista } = this.rasgos.get(fuente), { anio, margen } = this;
    let cambia = false;
    for (const r of lista) {
      const ve = r.visible(anio, margen);
      if (ve !== r.ve) { r.ve = ve; cambia = true; }
      const opacidad = ve ? Math.round(r.cuanto(anio, margen) * PASOS) / PASOS : 0;
      if (opacidad === r.opacidad) continue;
      r.opacidad = opacidad;
      if (opacidad) this.map.setFeatureState({ source: fuente, id: r.id }, { opacidad });
      else this.map.removeFeatureState({ source: fuente, id: r.id });
    }
    if (cambia && reloj) this.avanzar(reloj, [anio, margen]);
  }
}

/** Las fechas de unos rasgos de GeoJSON (`desde` y `hasta`), para conFechas. */
export const fechasDe = rasgos => rasgos.flatMap(({ properties: { desde, hasta } }) => [desde, hasta]);
