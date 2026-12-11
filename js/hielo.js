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

export const OPACIDAD_HIELO = 0.9;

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
   */
  constructor(map, base) {
    this.map = map;
    this.base = base;
    this.pasos = null;
    this.formas = null;
    this.par = null; // [i, j] de los mapas que se ven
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

  /** Pone el hielo del año t (astronómico). */
  actualizar(t) {
    if (!this.pasos) return;
    const [i, j, f] = this.entre(t);
    if (!this.par || this.par[0] !== i || this.par[1] !== j) {
      this.par = [i, j];
      const feature = (clave, parte) => {
        const geometry = this.formas.get(clave);
        return geometry ? { type: 'Feature', properties: { parte }, geometry } : null;
      };
      const features = i === j
        ? [feature(`paso-${i}`, 'comun'), feature(`paso-${i}`, 'bordeA')]
        : [feature(`comun-${i}`, 'comun'), feature(`viejo-${i}`, 'viejo'), feature(`nuevo-${i}`, 'nuevo'),
           feature(`paso-${i}`, 'bordeA'), feature(`paso-${j}`, 'bordeB')];
      this.map.getSource('hielo').setData({ type: 'FeatureCollection', features: features.filter(Boolean) });
    }
    const g = i === j ? 0 : f;
    this.map.setPaintProperty('hielo', 'fill-opacity',
      ['match', ['get', 'parte'], 'comun', OPACIDAD_HIELO, 'viejo', OPACIDAD_HIELO * (1 - g), 'nuevo', OPACIDAD_HIELO * g, 0]);
    this.map.setPaintProperty('hielo-borde', 'line-opacity', ['match', ['get', 'parte'], 'bordeA', 1 - g, 'bordeB', g, 0]);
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
