/**
 * Los nombres de los trozos sueltos de un territorio.
 *
 * Cada estado o pueblo lleva su nombre en su parte mayor. Si está en varios
 * trozos (Cartago, en África y en Sicilia; los cazadores-recolectores, en
 * Borneo, en Córcega y en Cerdeña), los demás parecían otro estado, o una trama
 * sin nombre. Aquí se parte cada forma en sus trozos (las de antes de 1800 pasan
 * unos kilómetros al mar, y dos islas vecinas son una sola) y se decide desde
 * qué zoom repite cada uno el nombre: desde que cabe en él y no queda pegado a
 * otro igual. De lejos se lee uno solo; al acercarse a un trozo, sale el suyo.
 * Lo mismo con los sitios de un territorio alargado que quedan lejos de su
 * nombre (franjas.js), pero entre esos y los demás tiene que haber más espacio:
 * es todo el mismo territorio.
 */

import polygonClipping from '../vendor/polygon-clipping/polygon-clipping.esm.js';
import { cajaDe, cajasSeTocan, poligonoEnCaja, poligonosDe, puntoEnPoligonos } from './recorte.js';
import { mercX, mercY } from './rejilla.js';

/** Un trozo menor que esto (la raíz de su superficie, en km) no repite el nombre: es un islote en cualquier zoom. */
export const LADO_MINIMO = 10;
/** El último zoom en el que salen nombres nuevos (hasta él llegan los pasos de las capas de nombres, en mapa.js). */
export const ZOOM_REPETIDOS = 10;
const CABE = 75;        // píxeles de lado que mide un trozo cuando el nombre cabe en él
const SEPARADOS = 150;  // píxeles entre dos nombres iguales, como poco…
const GRANDE = 50;      // …en un trozo de este lado (km) o más; en uno menor, más en proporción: en un archipiélago basta con unos pocos
const CABE_FRANJA = 44; // píxeles que mide de ancho un territorio alargado cuando el nombre cabe en un sitio suyo…
const SEPARADOS_FRANJA = 250; // …y los que hay de ese nombre al más cercano, como poco
const MUNDO = 512;      // píxeles del mundo en el zoom 0
const ECUADOR = 40075;  // km
const ISLA = 20;        // km de lado: una isla menor va con la tierra que tiene al lado
const CONTINENTE = 1400;
/** Con cuántos puntos, más o menos, se guarda un contorno: para un nombre sobra detalle, y son muchos. Para saber qué islas junta, con más. */
const PUNTOS = 120, PUNTOS_FINO = 800;
/** Con cuántos puntos de su costa se mira si una isla cae dentro. */
const MUESTRAS = 16;
const FRANJAS = 64;

/** Un anillo con n puntos o poco más. */
export const aligerar = (anillo, n = PUNTOS) => (anillo.length <= n ? anillo : [...anillo.slice(0, -1).filter((_, i) => i % Math.ceil(anillo.length / n) === 0), anillo[0]]);

/** La superficie de un anillo, en km², con sus coordenadas en grados (aproximada). */
export function areaKm2(anillo) {
  let doble = 0, lat = 0;
  for (let i = 0; i < anillo.length - 1; i++) {
    doble += anillo[i][0] * anillo[i + 1][1] - anillo[i + 1][0] * anillo[i][1];
    lat += anillo[i][1];
  }
  return Math.abs(doble) / 2 * 111.32 ** 2 * Math.cos((lat / Math.max(anillo.length - 1, 1)) * Math.PI / 180);
}

const lados = anillo => Math.sqrt(areaKm2(anillo));

/** Un polígono como lo quiere repetirNombre: su contorno aligerado, su caja y su lado. */
const trozoDe = poligono => ({ ligero: poligono.map(anillo => aligerar(anillo)), caja: cajaDe([poligono[0]]), lado: lados(poligono[0]) });

/** De la tierra de hoy, lo que hace falta para partir una forma: las islas (como trozos) y unos cuantos puntos de la costa de los continentes. */
export function prepararIslas(features) {
  const islas = [], costa = [];
  for (const [borde] of features.flatMap(f => poligonosDe(f.geometry))) {
    const lado = lados(borde);
    if (lado >= CONTINENTE) costa.push(...borde.filter((_, i) => i % 4 === 0));
    else if (lado >= ISLA) islas.push({ ...trozoDe([borde]), muestras: borde.slice(1).filter((_, i) => i % Math.ceil(borde.length / MUESTRAS) === 0) });
  }
  return { islas, costa };
}

/** Si un punto cae en un polígono, para preguntarlo muchas veces: sus lados, repartidos en franjas de sur a norte. */
export function preguntarA(poligono, [x0, y0, x1, y1]) {
  const alto = (y1 - y0) / FRANJAS || 1, franjas = Array.from({ length: FRANJAS + 1 }, () => []), en = y => Math.floor((y - y0) / alto);
  for (const anillo of poligono) {
    for (let i = 1; i < anillo.length; i++) {
      const [a, b] = [anillo[i - 1], anillo[i]];
      for (let f = en(Math.min(a[1], b[1])); f <= en(Math.max(a[1], b[1])); f++) franjas[f]?.push(a, b);
    }
  }
  return ([x, y]) => {
    if (x < x0 || x > x1 || y < y0 || y > y1) return false;
    let dentro = false;
    const lados = franjas[en(y)];
    for (let i = 0; i < lados.length; i += 2) {
      const [ax, ay] = lados[i], [bx, by] = lados[i + 1];
      if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) dentro = !dentro;
    }
    return dentro;
  };
}

/**
 * Los trozos de un polígono: él mismo, o, si junta varias islas (o una isla y un
 * continente), cada una por su lado. El del continente lleva en `menos` las
 * islas, que no cuentan como suyas.
 */
export function partir(poligono, { islas, costa }) {
  const entero = trozoDe(poligono), cerca = islas.filter(isla => cajasSeTocan(isla.caja, entero.caja));
  if (!cerca.length) return [entero];
  const fino = poligono.map(anillo => aligerar(anillo, PUNTOS_FINO)), dentro = preguntarA(fino, entero.caja);
  const tocadas = cerca.map(isla => ({ isla, n: isla.muestras.filter(dentro).length })).filter(({ n }) => n);
  const continente = tocadas.length > 0 && costa.some(dentro);
  if (tocadas.length < (continente ? 1 : 2)) return [entero];
  const trozos = tocadas.flatMap(({ isla, n }) => (n === isla.muestras.length ? [isla] : loDeLaIsla(fino, isla).map(trozoDe)));
  return continente ? [...trozos, { ...entero, menos: tocadas.map(({ isla }) => isla.ligero) }] : trozos;
}

/** La parte de un polígono que está en una isla; nada, si la biblioteca se atasca con ellos (pasa con algunos contornos). */
function loDeLaIsla(poligono, { ligero, caja }) {
  try {
    return polygonClipping.intersection(poligonosDe(poligonoEnCaja({ type: 'Polygon', coordinates: poligono }, caja)), [ligero]);
  } catch {
    return [];
  }
}

/** Si un punto cae en un trozo. */
export const enTrozo = (lon, lat, { ligero, caja, menos }) => lon >= caja[0] && lon <= caja[2] && lat >= caja[1] && lat <= caja[3]
  && puntoEnPoligonos(lon, lat, [ligero]) && !menos?.some(isla => puntoEnPoligonos(lon, lat, [isla]));

/**
 * @param {{lon: number, lat: number, lado: number, ancho?: number}[]} trozos  los que no tienen el nombre dentro: dónde
 *   iría y su lado, en km; y los sitios de los alargados (franjas.js), con lo que mide ahí el territorio (`ancho`)
 * @param {{lon: number, lat: number, z?: number}[]} escritos  los que ya hay de ese nombre, con el zoom desde el que se ven
 * @returns {object[]}  los que lo repiten, de mayor a menor, cada uno con su zoom (z)
 */
export function repetirNombre(trozos, escritos) {
  // De cada nombre puesto, su sitio (en vueltas al mundo) y lo que mide un píxel (al cuadrado) en el zoom desde el que se ve.
  const pixel = z => (1 / (MUNDO * 2 ** z)) ** 2;
  const puestos = escritos.map(({ lon, lat, z = 0 }) => [mercX(lon), mercY(lat), pixel(z)]), salida = [];
  for (const trozo of [...trozos].sort((a, b) => b.lado - a.lado)) {
    const x = mercX(trozo.lon), y = mercY(trozo.lat), separados = trozo.ancho ? SEPARADOS_FRANJA : SEPARADOS * Math.max(1, GRANDE / trozo.lado);
    let cerca = Infinity; // el más cercano de los que aún estarían pegados al salir él (si uno sale más tarde, para entonces ya hay sitio)
    for (const [px, py, r] of puestos) {
      const d = (px - x) ** 2 + (py - y) ** 2;
      if (d < cerca && d < separados ** 2 * r) cerca = d;
    }
    const cabe = Math.log2(trozo.ancho ? CABE_FRANJA / (MUNDO * trozo.ancho) : CABE * ECUADOR * Math.cos(trozo.lat * Math.PI / 180) / (MUNDO * trozo.lado));
    const z = Math.max(0, cabe, Math.log2(separados / (MUNDO * Math.sqrt(Math.max(1e-18, cerca)))));
    if (z > ZOOM_REPETIDOS) continue;
    puestos.push([x, y, pixel(z)]);
    salida.push({ ...trozo, z });
  }
  return salida;
}
