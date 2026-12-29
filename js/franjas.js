/**
 * El nombre de un territorio alargado, varias veces.
 *
 * Cada estado o pueblo lleva su nombre donde más sitio tiene. En uno más o menos
 * redondo basta: se ve de quién es todo lo que lo rodea. En uno con forma de
 * franja, no: el Imperio romano da la vuelta al Mediterráneo, su nombre está en
 * Hispania y, al acercarse a Italia, no se sabía qué era aquello.
 *
 * Un nombre deja claro de quién es lo que tiene alrededor, hasta algo más allá del
 * círculo más grande que cabe en su sitio. Aquí se buscan los sitios que quedan
 * lejos: en el lomo del territorio (lo más lejos posible de sus bordes), primero
 * los más anchos, y cada uno con su propio alcance. Solo cuentan los de otra parte
 * tan ancha como la que ya tiene nombre (Hispania, al lado de la Galia) y los de
 * un brazo largo (Italia, Calabria), no los de cualquier saliente. Un territorio
 * redondo, o hasta unas dos veces y media más largo que ancho, no tiene ninguno.
 * Desde qué zoom se ve cada uno lo decide repetirNombre (trozos.js).
 *
 * Todo, en la proyección del mapa (el mundo de 0 a 1), con una rejilla sobre el
 * territorio: basta para un nombre y se hace en menos de un milisegundo.
 */

import { latDe, lonDe, mercX, mercY } from './rejilla.js';

const CELDAS = 80;       // de la rejilla, en el lado mayor
const COMPACTO = 0.35;   // superficie entre el cuadrado de la diagonal de su caja: un círculo, 0,39; un cuadrado, 0,5; por encima de esto no hay franjas
const ALCANCE = 1.5;     // hasta dónde llega un nombre, en radios de su sitio…
const HOLGURA = 1;       // …y lo que hay de ahí al sitio siguiente, en radios del siguiente
const LOMO = 0.85;       // un sitio es del lomo si a su alrededor no hay otro mucho más ancho: en la punta de un territorio, sí lo hay
const CUELLO = 0.5;      // si entre un sitio y un nombre el territorio se estrecha a menos de esto de los dos, el nombre llega solo hasta CERCA de lo demás
const CERCA = 0.8;
const PAREJO = 0.4;      // es otra parte del territorio si su radio llega a esto del de la que tiene el nombre más cercano…
const BRAZO = 8;         // …y un brazo largo, si lo que queda por ahí sin nombre cubre estas veces el cuadrado de su radio (una franja cuatro veces más larga que ancha)
const FINO = 0.03;       // un sitio más estrecho que esto (su radio, entre el lado del territorio) no lleva nombre
const MAXIMO = 16;       // de cada territorio
const LEJOS = 1e6;
const OCHO = [[1, 0], [0, 1], [-1, 0], [0, -1], [0.7, 0.7], [-0.7, 0.7], [-0.7, -0.7], [0.7, -0.7]];

const enMercator = anillos => anillos.map(anillo => anillo.map(([lon, lat]) => [mercX(lon), mercY(lat)]));

/** Lo que cubre un anillo, en vueltas al mundo al cuadrado. */
function superficie(anillo) {
  let doble = 0;
  for (let i = 1; i < anillo.length; i++) doble += anillo[i - 1][0] * anillo[i][1] - anillo[i][0] * anillo[i - 1][1];
  return Math.abs(doble / 2);
}

/** Pone `valor` en las celdas de la rejilla cuyo centro cae en un polígono (por filas: entre cada par de lados que cruza). */
function rellenar(rejilla, { x0, y0, celda, n, m }, anillos, valor) {
  for (let j = 0; j < m; j++) {
    const y = y0 + (j + 0.5) * celda, cruces = [];
    for (const anillo of anillos) {
      for (let i = 1; i < anillo.length; i++) {
        const [ax, ay] = anillo[i - 1], [bx, by] = anillo[i];
        if ((ay > y) !== (by > y)) cruces.push(ax + (bx - ax) * (y - ay) / (by - ay));
      }
    }
    cruces.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cruces.length; k += 2) {
      const hasta = Math.min(n - 1, Math.floor((cruces[k + 1] - x0) / celda - 0.5));
      for (let i = Math.max(0, Math.ceil((cruces[k] - x0) / celda - 0.5)); i <= hasta; i++) rejilla[j * n + i] = valor;
    }
  }
}

/** La distancia de cada celda de dentro (las que tienen LEJOS) a la más cercana de fuera (0), en celdas: dos pasadas, de ida y de vuelta. */
function distancias(d, n, m) {
  const diagonal = Math.SQRT2;
  for (let j = 1; j < m - 1; j++) {
    for (let i = 1; i < n - 1; i++) {
      const k = j * n + i;
      if (d[k]) d[k] = Math.min(d[k], d[k - 1] + 1, d[k - n] + 1, d[k - n - 1] + diagonal, d[k - n + 1] + diagonal);
    }
  }
  for (let j = m - 2; j > 0; j--) {
    for (let i = n - 2; i > 0; i--) {
      const k = j * n + i;
      if (d[k]) d[k] = Math.min(d[k], d[k + 1] + 1, d[k + n] + 1, d[k + n + 1] + diagonal, d[k + n - 1] + diagonal);
    }
  }
  return d;
}

/** Si, yendo en línea recta de un sitio a otro, el territorio se estrecha mucho (o se sale de él). */
function hayCuello(en, a, b, pasos = 10) {
  const estrecho = CUELLO * Math.min(a.r, b.r);
  for (let k = 1; k < pasos; k++) if (en(Math.round(a.i + (b.i - a.i) * k / pasos), Math.round(a.j + (b.j - a.j) * k / pasos)) < estrecho) return true;
  return false;
}

/** Cuántas celdas hay alrededor de un sitio, sin salir del territorio, a las que no llega ningún nombre (se deja de contar en `basta`). */
function loQueQueda(d, n, { i, j }, nombres, basta) {
  const vistas = new Set([j * n + i]);
  for (const k of vistas) { // las que se añaden por el camino también se recorren
    if (vistas.size >= basta) break;
    for (const otra of [k - 1, k + 1, k - n, k + n]) {
      if (!d[otra] || vistas.has(otra)) continue;
      const x = otra % n, y = (otra - x) / n;
      if (nombres.every(nombre => (nombre.i - x) ** 2 + (nombre.j - y) ** 2 >= (ALCANCE * nombre.r) ** 2)) vistas.add(otra);
    }
  }
  return vistas.size;
}

/**
 * Los sitios de un trozo (de trozos.js) a los que no llegan los nombres que ya tiene.
 * @param {{ligero: number[][][], menos?: number[][][][]}} trozo
 * @param {number[][]} puestos  los nombres que ya tiene dentro, [lon, lat] cada uno
 * @returns {{lon: number, lat: number, ancho: number}[]}  `ancho`: lo que mide ahí el territorio, en vueltas al mundo
 */
export function sitiosDeFranja({ ligero, menos = [] }, puestos) {
  const anillos = enMercator(ligero), xs = anillos[0].map(p => p[0]), ys = anillos[0].map(p => p[1]);
  const [oeste, este, norte, sur] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const area = superficie(anillos[0]);
  if (area > COMPACTO * ((este - oeste) ** 2 + (sur - norte) ** 2)) return [];

  // La rejilla, con una celda de más por cada lado (siempre fuera).
  const celda = Math.max(este - oeste, sur - norte) / CELDAS, n = Math.ceil((este - oeste) / celda) + 2, m = Math.ceil((sur - norte) / celda) + 2;
  const donde = { x0: oeste - celda, y0: norte - celda, celda, n, m }, d = new Float32Array(n * m);
  rellenar(d, donde, anillos, LEJOS);
  for (const isla of menos) rellenar(d, donde, enMercator(isla), 0);
  distancias(d, n, m);
  const en = (i, j) => (i >= 0 && j >= 0 && i < n && j < m ? d[j * n + i] : 0);

  const nombres = puestos.map(([lon, lat]) => {
    const i = Math.floor((mercX(lon) - donde.x0) / celda), j = Math.floor((mercY(lat) - donde.y0) / celda);
    return { i, j, r: Math.max(1, ...[-1, 0, 1].flatMap(a => [-1, 0, 1].map(b => en(i + a, j + b)))) };
  });
  // Casi todas las celdas quedan al alcance de los que ya hay: solo de las demás se mira si son del lomo.
  const llega = (i, j, r) => nombres.some(nombre => {
    const lejos = (nombre.i - i) ** 2 + (nombre.j - j) ** 2, alcance = ALCANCE * nombre.r + HOLGURA * r;
    return lejos < (CERCA * alcance) ** 2 || (lejos < alcance ** 2 && !hayCuello(en, nombre, { i, j, r }));
  });
  const minimo = Math.max(1.5, FINO * Math.sqrt(area) / celda), lomo = [];
  for (let j = 1; j < m - 1; j++) {
    for (let i = 1; i < n - 1; i++) {
      const r = d[j * n + i];
      if (r >= minimo && !llega(i, j, r) && OCHO.every(([a, b]) => r >= LOMO * en(Math.round(i + a * 1.3 * r), Math.round(j + b * 1.3 * r)))) lomo.push({ i, j, r });
    }
  }
  const sitios = [];
  for (const sitio of lomo.sort((a, b) => b.r - a.r)) {
    const { i, j, r } = sitio;
    if (llega(i, j, r)) continue;
    const cercano = nombres.reduce((a, b) => ((a.i - i) ** 2 + (a.j - j) ** 2 < (b.i - i) ** 2 + (b.j - j) ** 2 ? a : b));
    if (r < PAREJO * cercano.r && loQueQueda(d, n, sitio, nombres, BRAZO * r * r) < BRAZO * r * r) continue;
    nombres.push(sitio);
    sitios.push({ lon: lonDe(donde.x0 + (i + 0.5) * celda), lat: latDe(donde.y0 + (j + 0.5) * celda), ancho: (2 * r - 1) * celda });
    if (sitios.length === MAXIMO) break;
  }
  return sitios;
}
