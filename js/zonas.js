/**
 * Las cuentas de las zonas de geografía (zonas-geografia.js): quitar de la
 * capa base lo que cae dentro de unas zonas. Las áreas (el mar, los lagos,
 * el mar y la tierra de las costas locales) pierden esa parte con una resta
 * de polígonos (polygon-clipping); las líneas (la costa, los ríos), los trozos
 * que caen dentro (recorte.js). Lo que no toca las zonas no se toca. Las piden los
 * trabajos de aguas.js, en otro hilo.
 *
 * Coordenadas [lon, lat] en grados, sin proyectar, como en recorte.js.
 */

import polygonClipping from '../vendor/polygon-clipping/polygon-clipping.esm.js';
import { cajaDe, cajasSeTocan, lineaFueraDe, poligonosDe, prepararZona, puntoEnPoligonos } from './recorte.js';

/** Las zonas listas para las cuentas: cada una preparada (recorte.js), todas juntas para restar y su caja. */
export function prepararZonas(geometrias) {
  const zonas = geometrias.map(prepararZona);
  const poligonos = zonas.flatMap(z => z.poligonos);
  return { zonas, poligonos, caja: cajaDe(poligonos.flat()) };
}

/**
 * Unos polígonos ([[exterior, agujeros…], …]) sin las zonas. El mar del mundo
 * es un polígono enorme con más de mil agujeros (las tierras): solo entran en
 * la resta su borde y los agujeros que tocan las zonas, y los demás se le
 * devuelven después al trozo que los contiene (la resta es mucho más rápida).
 */
function restarPoligonos(poligonos, z) {
  const salida = [];
  for (const poligono of poligonos) {
    if (!cajasSeTocan(cajaDe([poligono[0]]), z.caja)) {
      salida.push(poligono);
      continue;
    }
    const cerca = [poligono[0]], aparte = [];
    for (const agujero of poligono.slice(1)) (cajasSeTocan(cajaDe([agujero]), z.caja) ? cerca : aparte).push(agujero);
    const resto = polygonClipping.difference([cerca], z.poligonos);
    // Queda un trozo enorme (mirar si un punto está dentro cuesta: tiene unos 60 000 vértices) y, si acaso, otros pequeños:
    // el agujero que no está en ninguno de los pequeños es del grande.
    const grande = resto.reduce((a, b) => (b[0].length > (a?.[0].length ?? 0) ? b : a), null), pequenos = resto.filter(p => p !== grande);
    for (const agujero of aparte) {
      const [x, y] = agujero[0];
      (pequenos.find(p => puntoEnPoligonos(x, y, [[p[0]]])) || grande)?.push(agujero);
    }
    salida.push(...resto);
  }
  return salida;
}

/** El área con signo de un anillo: positiva si va en sentido antihorario. */
function areaConSigno(anillo) {
  let a = 0;
  for (let i = 1; i < anillo.length; i++) a += anillo[i - 1][0] * anillo[i][1] - anillo[i][0] * anillo[i - 1][1];
  return a / 2;
}

/**
 * Todos los anillos en el sentido de GeoJSON: el exterior antihorario y los
 * agujeros horario. MapLibre distingue los agujeros de un rasgo por el sentido
 * de sus anillos (el del primero es el de los exteriores), y polygon-clipping
 * los devuelve así, pero la capa base de Natural Earth los trae al revés: en un
 * mismo rasgo no pueden ir mezclados.
 */
function rebobinar(poligonos) {
  return poligonos.map(p => p.map((anillo, i) => ((areaConSigno(anillo) > 0) === (i === 0) ? anillo : [...anillo].reverse())));
}

/** Una geometría (área, línea o punto) sin lo que cae dentro de las zonas; null si no queda nada. */
export function restarGeometria(geometria, z) {
  if (!geometria) return geometria;
  const tipo = geometria.type;
  if (tipo === 'Polygon' || tipo === 'MultiPolygon') {
    const poligonos = poligonosDe(geometria);
    if (!cajasSeTocan(cajaDe(poligonos.map(p => p[0])), z.caja)) return geometria;
    const resto = restarPoligonos(poligonos, z);
    return resto.length ? { type: 'MultiPolygon', coordinates: rebobinar(resto) } : null;
  }
  if (tipo === 'LineString' || tipo === 'MultiLineString') {
    const lineas = tipo === 'LineString' ? [geometria.coordinates] : geometria.coordinates;
    if (!cajasSeTocan(cajaDe(lineas), z.caja)) return geometria;
    const resto = lineas.flatMap(linea => lineaFueraDe(linea, z.zonas));
    return resto.length ? { type: 'MultiLineString', coordinates: resto } : null;
  }
  return geometria;
}

/** Un FeatureCollection sin lo que cae dentro de las zonas (los rasgos que se quedan sin nada, fuera). */
export function restarColeccion(coleccion, z) {
  const features = [];
  for (const f of coleccion.features || []) {
    const geometry = restarGeometria(f.geometry, z);
    if (geometry) features.push(geometry === f.geometry ? f : { ...f, geometry });
  }
  return { type: 'FeatureCollection', features };
}
