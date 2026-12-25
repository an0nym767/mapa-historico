/**
 * Los relojes del mapa: qué hay que rehacer cuando se mueve el deslizador.
 *
 * Lo que se ve en cada año lo deciden los filtros de las capas (tiempo.js), y
 * MapLibre los aplica al preparar las teselas de cada fuente en su hilo: si un
 * filtro lee el año del deslizador, con cada cambio de año hay que preparar
 * otra vez todas las teselas de esa fuente, aunque en ella no cambie nada.
 *
 * Por eso cada fuente tiene su reloj: el año que leen sus filtros. Solo avanza
 * hasta el del deslizador cuando, entre los dos, algo de esa fuente empieza o
 * acaba en lo que se ve del mapa (y un poco más allá, ver encuadre.js); entre
 * tanto se ve exactamente lo mismo, y no se toca. Al mover el mapa se mira otra
 * vez, por si en lo que entra en la pantalla el reloj se ha quedado atrás.
 *
 * Los elementos y sus formas, que son lo que más cambia, no leen ningún reloj:
 * cada rasgo dice en su propiedad `ve` si se ve, y cuando la de uno cambia
 * MapLibre solo rehace las teselas en las que está. Además se encienden y se
 * apagan poco a poco: su opacidad va en el estado de cada rasgo (feature-state),
 * que MapLibre cambia sin rehacer ninguna tesela, y solo la de los que cambian.
 */

import { cambiaAlgo } from './encuadre.js';

const PASOS = 50; // de cuántos escalones es la opacidad de un rasgo: no se distinguen, y al mover el deslizador cambian menos

export class Relojes {
  /**
   * @param map  el mapa de MapLibre, con el estado de estadoInicial() (tiempo.js)
   * @param {number} anio  el del deslizador
   * @param encuadre  lo que se ve del mapa (encuadre.js)
   * @param {string[]} sinFechas  los relojes de las fuentes que se ven desde el principio y cuyas fechas aún no se saben:
   *   hasta que se digan (conCambios), avanzan con cada año
   */
  constructor(map, anio, encuadre, sinFechas = []) {
    Object.assign(this, { map, anio, encuadre, margen: 0 });
    this.fuentes = new Map(sinFechas.map(reloj => [reloj, { cambios: null, valor: NaN }])); // reloj → {cambios, valor: el año que marca}
    this.rasgos = new Map();  // fuente → {marcados, lista: [{id, ve, opacidad, visible(t, margen), cuanto(t, margen)}]}
    encuadre.alCambiar(() => this.mirar());
  }

  /** El reloj de una fuente cuyos rasgos se ven o no según sus fechas (`cambios`, de cambiosDe, en encuadre.js). Se pone en hora. */
  conCambios(reloj, cambios) {
    this.fuentes.set(reloj, { cambios, valor: NaN });
    this.mirarReloj(reloj);
  }

  /**
   * Los rasgos de una fuente que se encienden y se apagan poco a poco.
   * @param {string} fuente  sus rasgos llevan una id (o la fuente, `promoteId`)
   * @param {{id, visible: (t, margen) => boolean, cuanto: (t, margen) => number}[]} rasgos  `cuanto`: su opacidad, de 0 a 1
   * @param {boolean} [marcados]  si la fuente tiene en `ve` cuáles se ven: sus datos hay que pasarlos por marcar()
   */
  conRasgos(fuente, rasgos, marcados = false) {
    const antes = new Map((this.rasgos.get(fuente)?.lista || []).map(r => [r.id, r.opacidad]));
    const { anio, margen } = this;
    const lista = [...new Map(rasgos.map(r => [r.id, r])).values()].map(r => ({ ...r, ve: r.visible(anio, margen), opacidad: antes.get(r.id) || 0 }));
    for (const { id } of lista) antes.delete(id);
    for (const [id, opacidad] of antes) if (opacidad) this.map.removeFeatureState({ source: fuente, id }); // los que ya no están
    this.rasgos.set(fuente, { marcados, lista });
    this.encender(fuente);
  }

  /** Los datos de una fuente con marcas, cada rasgo con la suya de ahora (`clave`: en qué propiedad lleva su id). */
  marcar(fuente, coleccion, clave = 'id') {
    const ven = new Map(this.rasgos.get(fuente).lista.map(r => [r.id, r.ve]));
    for (const { properties } of coleccion.features) properties.ve = ven.get(properties[clave]) ?? false;
    return coleccion;
  }

  /** Las ids de los rasgos de una fuente con marcas que se ven en el mapa (no los del año del deslizador: los de la última vez que se miró). */
  vistos(fuente) { return new Set(this.rasgos.get(fuente).lista.filter(r => r.ve).map(r => r.id)); }

  /** El año del deslizador, y su margen (en años; ver tiempo.js): cambian las opacidades. Lo que se ve, al llamar a mirar(). */
  actualizar(anio, margen) {
    Object.assign(this, { anio, margen });
    for (const fuente of this.rasgos.keys()) this.encender(fuente);
  }

  /** Pone al día lo que se ve en el año del deslizador: los relojes que se han quedado atrás y las marcas de los rasgos. */
  mirar() {
    for (const reloj of this.fuentes.keys()) this.mirarReloj(reloj);
    for (const fuente of this.rasgos.keys()) this.mirarMarcas(fuente);
  }

  /** Todo otra vez en el mapa: MapLibre lo ha rehecho (al volver a la app en el móvil, ver Mapa.reponer). */
  reponer() {
    for (const reloj of this.fuentes.values()) reloj.valor = NaN;
    for (const { lista } of this.rasgos.values()) for (const r of lista) Object.assign(r, { ve: null, opacidad: 0 });
    this.actualizar(this.anio, this.margen);
    this.mirar();
  }

  mirarReloj(nombre) {
    const reloj = this.fuentes.get(nombre), { anio } = this;
    if (reloj.valor === anio || (reloj.cambios && !Number.isNaN(reloj.valor) && !cambiaAlgo(reloj.cambios, reloj.valor, anio, this.encuadre))) return;
    reloj.valor = anio;
    this.map.setGlobalStateProperty(`reloj-${nombre}`, anio);
  }

  mirarMarcas(fuente) {
    const { marcados, lista } = this.rasgos.get(fuente), { anio, margen } = this, cambian = [];
    if (!marcados) return;
    for (const r of lista) {
      const ve = r.visible(anio, margen);
      if (ve === r.ve) continue;
      r.ve = ve;
      cambian.push({ id: r.id, addOrUpdateProperties: [{ key: 've', value: ve }] });
    }
    if (cambian.length) this.map.getSource(fuente)?.updateData({ update: cambian });
  }

  encender(fuente) {
    const { lista } = this.rasgos.get(fuente), { anio, margen } = this;
    for (const r of lista) {
      const opacidad = r.visible(anio, margen) ? Math.round(r.cuanto(anio, margen) * PASOS) / PASOS : 0;
      if (opacidad === r.opacidad) continue;
      r.opacidad = opacidad;
      if (opacidad) this.map.setFeatureState({ source: fuente, id: r.id }, { opacidad });
      else this.map.removeFeatureState({ source: fuente, id: r.id });
    }
  }
}
