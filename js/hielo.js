/**
 * El hielo de cada época: los casquetes de ICE-6G_C en los últimos 26 000
 * años y, antes, los de los biomas de Beyer y otros (base/hielo/, ver
 * herramientas/importar_hielo.py y base/hielo/FUENTES.md).
 *
 * hielo.topo.json trae un polígono por mapa («paso-i») y, entre cada mapa y
 * el siguiente, lo que tienen en común, lo que se va y lo que llega
 * («comun-i», «viejo-i», «nuevo-i»). Entre dos mapas, lo común se pinta igual
 * y lo demás se funde: así el hielo que sigue no se aclara a medio camino,
 * que es lo que pasaría fundiendo los dos mapas enteros.
 *
 * Las capas ('hielo' y 'hielo-borde') están en el estilo del mapa (mapa.js);
 * esta clase les pone los datos de cada momento.
 */

import { cajaDeGeometria } from './encuadre.js';

export const OPACIDAD_HIELO = 0.9;
const PARTES = ['comun', 'viejo', 'nuevo', 'bordeA', 'bordeB'];
const PASOS = 50; // en cuántos escalones se funde un mapa con el siguiente (no se distinguen)
const CAJA = 4;   // lo que ocupa cada caja en las listas de cajas()

/** Las formas (polígonos y líneas) de un TopoJSON cuantizado (con sus arcos en diferencias), como GeoJSON. */
export function decodificarTopojson(topo) {
  const [sx, sy] = topo.transform.scale, [tx, ty] = topo.transform.translate;
  const arcos = topo.arcs.map(arco => {
    let x = 0, y = 0;
    return arco.map(([dx, dy]) => [(x += dx) * sx + tx, (y += dy) * sy + ty]);
  });
  const anillo = refs => {
    const puntos = [];
    for (const i of refs) {
      const tramo = i >= 0 ? arcos[i] : arcos[~i].slice().reverse();
      puntos.push(...(puntos.length ? tramo.slice(1) : tramo));
    }
    return puntos;
  };
  const geometrias = new Map();
  for (const g of Object.values(topo.objects)[0].geometries) {
    let geometry = null;
    if (g.type === 'Polygon') geometry = { type: 'Polygon', coordinates: g.arcs.map(anillo) };
    else if (g.type === 'MultiPolygon') geometry = { type: 'MultiPolygon', coordinates: g.arcs.map(p => p.map(anillo)) };
    else if (g.type === 'LineString') geometry = { type: 'LineString', coordinates: anillo(g.arcs) };
    else if (g.type === 'MultiLineString') geometry = { type: 'MultiLineString', coordinates: g.arcs.map(anillo) };
    geometrias.set(g.id, geometry);
  }
  return geometrias;
}

export class Hielo {
  /**
   * @param map  el mapa de MapLibre (con la fuente 'hielo' y sus capas)
   * @param base URL de la app (para base/hielo/)
   * @param encuadre  lo que se ve del mapa (encuadre.js): el hielo de otra parte no se cambia
   */
  constructor(map, base, encuadre) {
    this.map = map;
    this.base = base;
    this.encuadre = encuadre;
    this.pasos = null;
    this.formas = null;
    this.cajas = new Map(); // forma → las cajas de sus polígonos, seguidas
    this.par = null; // [i, j] de los mapas que se ven
    this.turno = 0;  // 0 o 1: los rasgos de dos pares seguidos llevan ids distintas, y los de antes no cambian mientras llegan los otros
  }

  async cargar() {
    const [indice, topo] = await Promise.all(['indice.json', 'hielo.topo.json'].map(async archivo => {
      const r = await fetch(new URL(`base/hielo/${archivo}`, this.base));
      if (!r.ok) throw new Error(`base/hielo/${archivo}: ${r.status}`);
      return r.json();
    }));
    this.pasos = indice.pasos;
    this.nivelMar = indice.nivelMar;
    this.formas = decodificarTopojson(topo);
  }

  /** Los dos mapas entre los que cae el año t y cuánto se ha avanzado del uno al otro (0 a 1). */
  entre(t) {
    const pasos = this.pasos;
    if (t <= pasos[0].anio) return [0, 0, 0];
    const ultimo = pasos.length - 1;
    if (t >= pasos[ultimo].anio) return [ultimo, ultimo, 0];
    let i = 0;
    while (pasos[i + 1].anio <= t) i++;
    return [i, i + 1, (t - pasos[i].anio) / (pasos[i + 1].anio - pasos[i].anio)];
  }

  /** La id de cada parte en el mapa. */
  id(parte) { return 1 + PARTES.indexOf(parte) + this.turno * PARTES.length; }

  /** El año del deslizador: cuánto se ve de cada uno de los dos mapas que hay puestos. */
  fundir(t) {
    this.anio = t;
    if (!this.par) return;
    const [a, b] = this.par.map(k => this.pasos[k].anio), g = a === b ? 0 : Math.round(Math.max(0, Math.min(1, (t - a) / (b - a))) * PASOS) / PASOS;
    if (g === this.fundido) return;
    this.fundido = g;
    const opacidades = { comun: OPACIDAD_HIELO, viejo: OPACIDAD_HIELO * (1 - g), nuevo: OPACIDAD_HIELO * g, bordeA: 1 - g, bordeB: g };
    for (const parte of PARTES) this.map.setFeatureState({ source: 'hielo', id: this.id(parte) }, { opacidad: opacidades[parte] });
  }

  /** Pone el hielo del año t (astronómico): los dos mapas entre los que cae, si alguno se ve donde está el mapa. */
  actualizar(t) {
    this.anio = t;
    if (!this.pasos) return;
    const [i, j] = this.entre(t);
    if (this.par && (this.par.join() === `${i},${j}` || ![...this.par, i, j].some(k => this.seVe(`paso-${k}`)))) return;
    this.turno = 1 - this.turno;
    this.par = [i, j];
    this.fundido = null;
    this.fundir(t);
    const feature = (clave, parte) => {
      const geometry = this.formas.get(clave);
      return geometry ? { type: 'Feature', id: this.id(parte), properties: { parte }, geometry } : null;
    };
    const features = i === j
      ? [feature(`paso-${i}`, 'comun'), feature(`paso-${i}`, 'bordeA')]
      : [feature(`comun-${i}`, 'comun'), feature(`viejo-${i}`, 'viejo'), feature(`nuevo-${i}`, 'nuevo'),
         feature(`paso-${i}`, 'bordeA'), feature(`paso-${j}`, 'bordeB')];
    this.map.getSource('hielo').setData({ type: 'FeatureCollection', features: features.filter(Boolean) });
  }

  /** La vista ha cambiado: puede haber entrado hielo que no estaba al día. */
  mirar() { if (this.anio !== undefined) this.actualizar(this.anio); }

  /** Si alguno de los polígonos de una forma cae en lo que se ve. */
  seVe(clave) {
    if (!this.cajas.has(clave)) {
      const { type, coordinates = [] } = this.formas.get(clave) || {};
      this.cajas.set(clave, (type?.startsWith('Multi') ? coordinates : [coordinates]).flatMap(p => cajaDeGeometria({ coordinates: p })));
    }
    const cajas = this.cajas.get(clave);
    for (let i = 0; i < cajas.length; i += CAJA) if (this.encuadre.toca(cajas, i)) return true;
    return false;
  }

  /** Otra vez, también los datos (ver Mapa.reponer). */
  reponer() {
    const { anio } = this;
    this.par = null;
    if (anio !== undefined) this.actualizar(anio);
  }

  /** Nivel del mar aproximado (m respecto al actual) en el año t, según ICE-6G_C (null fuera de sus 26 000 años). */
  nivelDelMar(t) {
    const n = this.nivelMar;
    if (!n?.length || t < n[0][0]) return null;
    if (t >= n[n.length - 1][0]) return n[n.length - 1][1];
    let i = 0;
    while (n[i + 1][0] <= t) i++;
    const f = (t - n[i][0]) / (n[i + 1][0] - n[i][0]);
    return n[i][1] + (n[i + 1][1] - n[i][1]) * f;
  }
}
