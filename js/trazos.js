/**
 * Las cuentas para dibujar formas en el mapa (dibujo.js): pintar y borrar con
 * un pincel, trazar a mano alzada, tocar los puntos de uno en uno, seguir un
 * río y quitar puntos que sobran.
 *
 * Se hacen en un plano (Plano): el del mapa en la pantalla, en píxeles del zoom
 * en que se dibuja y alrededor de un punto cercano. Así un píxel de aquí es uno
 * de los que se ven, y los números no son ni enormes ni casi iguales, que es
 * con lo que se atasca la biblioteca de polígonos. Lo que no se toca vuelve del
 * plano como estaba, sin redondear: repasar un borde no mueve los demás.
 */

import polygonClipping from '../vendor/polygon-clipping/polygon-clipping.esm.js';
import { cajaDe, cajasSeTocan, poligonosDe } from './recorte.js';
import { latDe, lonDe, mercX, mercY } from './rejilla.js';

const LADO = 512; // lo que mide el mundo en el zoom 0, en píxeles
const claveDe = ([x, y]) => `${x},${y}`;

export class Plano {
  /**
   * @param {number[]} centro  [lon, lat]: el origen (vale cualquiera cerca de lo que se dibuja)
   * @param {number} zoom      el del mapa: dice cuánto mide un píxel
   */
  constructor([lon, lat], zoom) {
    this.escala = LADO * 2 ** zoom;
    [this.x0, this.y0] = [mercX(lon), mercY(lat)];
    // Los puntos nuevos se guardan con los decimales que hacen falta: menos de una décima de píxel.
    this.cifras = 10 ** Math.min(7, Math.max(2, Math.ceil(Math.log10(this.escala / 360)) + 1));
    this.vistos = new Map(); // punto del plano → el del mapa del que salió
  }

  aPlano(p) {
    const q = [(mercX(p[0]) - this.x0) * this.escala, (mercY(p[1]) - this.y0) * this.escala];
    this.vistos.set(claveDe(q), p);
    return q;
  }

  aMapa(q) {
    const redondo = n => Math.round(n * this.cifras) / this.cifras;
    return this.vistos.get(claveDe(q)) || [redondo(lonDe(q[0] / this.escala + this.x0)), redondo(latDe(q[1] / this.escala + this.y0))];
  }

  /** ¿Viene ese punto del mapa? (Si no, es de lo que se acaba de dibujar.) */
  esViejo(q) { return this.vistos.has(claveDe(q)); }

  /** El punto con los números redondeados, que sigue siendo el mismo del mapa. */
  redondear(q, cifras) {
    const r = q.map(n => Math.round(n * 10 ** cifras) / 10 ** cifras), viejo = this.vistos.get(claveDe(q));
    if (viejo) this.vistos.set(claveDe(r), viejo);
    return r;
  }
}

// ── Simplificar ─────────────────────────────────────────────────────────────

function aSegmento([x, y], [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

/** Una línea sin los puntos que se apartan menos de `tolerancia` de la que queda (Douglas y Peucker). */
export function simplificar(puntos, tolerancia) {
  if (puntos.length < 3) return puntos;
  const quedan = new Uint8Array(puntos.length), porMirar = [[0, puntos.length - 1]];
  quedan[0] = quedan[puntos.length - 1] = 1;
  while (porMirar.length) {
    const [a, b] = porMirar.pop();
    let lejos = 0, k = -1;
    for (let i = a + 1; i < b; i++) {
      const d = aSegmento(puntos[i], puntos[a], puntos[b]);
      if (d > lejos) { lejos = d; k = i; }
    }
    if (lejos <= tolerancia) continue;
    quedan[k] = 1;
    porMirar.push([a, k], [k, b]);
  }
  return puntos.filter((_, i) => quedan[i]);
}

/**
 * Un anillo cerrado, más ligero: se simplifica cada tramo entre dos puntos
 * fijos (los que ya estaban en el mapa; todos menos dos, si no hay ninguno).
 */
function aligerarAnillo(anillo, tolerancia, esFijo) {
  const puntos = anillo.slice(0, -1);
  let fijos = puntos.flatMap((p, i) => (esFijo(p) ? [i] : []));
  if (fijos.length === puntos.length) return anillo;
  if (fijos.length < 2) {
    // El fijo que haya (o cualquiera) y el más lejano a él.
    const a = fijos[0] ?? 0;
    let lejos = -1, b = a;
    puntos.forEach((p, i) => { const d = Math.hypot(p[0] - puntos[a][0], p[1] - puntos[a][1]); if (d > lejos) { lejos = d; b = i; } });
    fijos = [a, b].sort((x, y) => x - y);
  }
  const salida = [];
  fijos.forEach((desde, k) => {
    const hasta = fijos[(k + 1) % fijos.length], tramo = desde < hasta ? puntos.slice(desde, hasta + 1) : [...puntos.slice(desde), ...puntos.slice(0, hasta + 1)];
    for (const p of simplificar(tramo, tolerancia).slice(0, -1)) salida.push(p);
  });
  return [...salida, salida[0]];
}

const areaDe = anillo => {
  let a = 0;
  for (let i = 1; i < anillo.length; i++) a += anillo[i - 1][0] * anillo[i][1] - anillo[i][0] * anillo[i - 1][1];
  return a / 2;
};

/** Lo que ocupan unos polígonos, sin sus agujeros, y lo que mide su borde. */
const superficieDe = poligonos => poligonos.reduce((suma, p) => suma + p.reduce((n, anillo, i) => n + (i ? -1 : 1) * Math.abs(areaDe(anillo)), 0), 0);
const bordeDe = poligonos => poligonos.flat().reduce((suma, anillo) => suma + anillo.slice(1).reduce((n, [x, y], i) => n + Math.hypot(x - anillo[i][0], y - anillo[i][1]), 0), 0);

// ── Áreas: pintar y borrar ──────────────────────────────────────────────────

const PASO_CURVA = 0.3;   // px: lo que se aparta un arco del pincel de su círculo
const CAMINO = 2;         // px: lo que se puede apartar el camino de un pincel grueso del que ha hecho la mano
const LIGERO = 0.6;       // px: lo que se puede apartar un borde recién pintado al quitarle puntos
const REPASO = 0.5;       // px: si un trazo no mueve el borde más que esto, de media, es que ya estaba así
const MIGA = 12;          // px²: un trozo nuevo más pequeño que esto es una miga, no una forma

const enPlano = (poligonos, plano) => poligonos.map(p => p.map(anillo => anillo.map(q => plano.aPlano(q))));

/** De los polígonos del plano a los del mapa, con los anillos en el sentido de GeoJSON: el exterior, antihorario; los agujeros, al revés. */
const enMapa = (poligonos, plano) => poligonos.map(p => p.map((anillo, i) => {
  const puntos = anillo.map(q => plano.aMapa(q));
  return (areaDe(puntos) > 0) === (i === 0) ? puntos : puntos.reverse();
}));

const comoArea = poligonos => (!poligonos.length ? null : poligonos.length === 1 ? { type: 'Polygon', coordinates: poligonos[0] } : { type: 'MultiPolygon', coordinates: poligonos });

/**
 * Una operación de polygon-clipping. Con algunos polígonos se atasca (dos
 * lados casi encima); con los números un poco más redondos, no.
 */
function operar(operacion, plano, ...partes) {
  let fallo = null;
  for (const cifras of [null, 4, 3, 2, 1]) {
    try {
      return polygonClipping[operacion](...(cifras === null ? partes : partes.map(ps => ps.map(p => p.map(a => a.map(q => plano.redondear(q, cifras)))))));
    } catch (error) { fallo = error; }
  }
  throw fallo;
}

/** Lo que cubre un pincel redondo al pasar por unos puntos del plano: un polígono (o varios, si no) por donde ha pasado. */
export function pincelada(puntos, radio, plano) {
  const camino = simplificar(puntos, Math.min(CAMINO, radio / 12)), lados = Math.max(4, Math.ceil(Math.PI / (2 * Math.acos(1 - Math.min(0.5, PASO_CURVA / radio)))));
  const arco = ([x, y], angulo) => Array.from({ length: lados + 1 }, (_, i) => { const a = angulo + Math.PI * i / lados; return [x + radio * Math.cos(a), y + radio * Math.sin(a)]; });
  // Una cápsula por cada paso: medio círculo en cada punta.
  const capsulas = (camino.length > 1 ? camino.slice(1).map((b, i) => [camino[i], b]) : [[camino[0], camino[0]]]).map(([a, b]) => {
    const rumbo = Math.atan2(b[1] - a[1], b[0] - a[0]), borde = [...arco(b, rumbo - Math.PI / 2), ...arco(a, rumbo + Math.PI / 2)];
    return [[[...borde, borde[0]]]];
  });
  return capsulas.length > 1 ? operar('union', plano, ...capsulas) : capsulas[0];
}

/**
 * Pinta (o, con `borrar`, borra) en un área con un pincel.
 * @param {object|null} geometria  el área (Polygon o MultiPolygon), o null si aún no hay nada
 * @param {number[][]} puntos      por dónde ha pasado el pincel, en el plano
 * @param {number} radio           el del pincel, en píxeles
 * @returns {object|null} el área como queda (la misma, si no ha cambiado nada); null si no queda nada
 */
export function pintar(geometria, puntos, radio, plano, borrar = false) {
  const mancha = pincelada(puntos, radio, plano), caja = cajaDe(mancha.map(p => p[0]));
  // Los trozos a los que no llega se quedan como están.
  const todos = poligonosDe(geometria), lejos = [], cerca = [];
  for (const original of todos) {
    const [p] = enPlano([original], plano);
    if (cajasSeTocan(cajaDe([p[0]]), caja)) cerca.push(p); else lejos.push(original);
  }
  if (borrar && !cerca.length) return geometria;
  const queda = borrar ? operar('difference', plano, cerca, mancha) : cerca.length ? operar('union', plano, cerca, mancha) : mancha;
  if (cerca.length && Math.abs(superficieDe(queda) - superficieDe(cerca)) < REPASO * bordeDe(mancha)) return geometria;
  const esFijo = q => plano.esViejo(q), grande = anillo => anillo.every(esFijo) || Math.abs(areaDe(anillo)) >= MIGA;
  const ligeros = queda.filter(p => grande(p[0])).map(p => p.filter((anillo, i) => i === 0 || grande(anillo)).map(anillo => aligerarAnillo(anillo, LIGERO, esFijo)))
    .map(p => p.filter(anillo => anillo.length > 3)).filter(p => p.length);
  return comoArea([...lejos, ...enMapa(ligeros, plano)]);
}

/** El área que rodea un contorno de puntos [lon, lat], que se cierra solo (si se cruza, por los cruces); null si no rodea nada. */
export function contornoDe(puntos, plano) {
  const anillo = puntos.map(p => plano.aPlano(p)), grande = a => Math.abs(areaDe(a)) >= MIGA;
  const area = operar('union', plano, [[[...anillo, anillo[0]]]]).filter(p => grande(p[0])).map(p => p.filter((a, i) => i === 0 || grande(a)));
  return comoArea(enMapa(area, plano));
}

/** Un área con menos puntos (los que se apartan menos de `px` de su borde) y sin trozos ni agujeros que no se verían. */
export function aligerar(geometria, plano, px) {
  const nunca = () => false, grande = anillo => anillo.length > 3 && Math.abs(areaDe(anillo)) > px * px;
  const poligonos = enPlano(poligonosDe(geometria), plano).map(p => p.map(anillo => aligerarAnillo(anillo, px, nunca))).filter(p => grande(p[0])).map(p => p.filter((a, i) => i === 0 || grande(a)));
  return comoArea(enMapa(poligonos, plano)) || geometria;
}

/** Dos áreas juntas. */
export function unir(a, b, plano) {
  if (!a || !b) return a || b;
  return comoArea(enMapa(operar('union', plano, enPlano(poligonosDe(a), plano), enPlano(poligonosDe(b), plano)), plano));
}

/** ¿Se cruza algún lado de estos polígonos con otro? (Al mover un punto, el borde se puede enredar.) */
function seCruzan(poligonos) {
  const lados = poligonos.flatMap(p => p.flatMap(a => a.slice(1).map((b, i) => [a[i], b])))
    .map(([a, b]) => ({ a, b, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]) })).sort((p, q) => p.x0 - q.x0);
  const lado = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let i = 0; i < lados.length; i++) {
    const p = lados[i];
    for (let j = i + 1; j < lados.length && lados[j].x0 <= p.x1; j++) {
      const q = lados[j];
      if (q.y0 > p.y1 || q.y1 < p.y0) continue;
      if (lado(p.a, p.b, q.a) * lado(p.a, p.b, q.b) < 0 && lado(q.a, q.b, p.a) * lado(q.a, q.b, p.b) < 0) return true;
    }
  }
  return false;
}

/** Un área sin enredos: si su borde se cruza consigo mismo, se parte por los cruces. */
export function desenredar(geometria, plano) {
  const poligonos = enPlano(poligonosDe(geometria), plano);
  return seCruzan(poligonos) ? comoArea(enMapa(operar('union', plano, poligonos), plano)) : geometria;
}

// ── Puntos: una geometría como tiras de puntos ──────────────────────────────

/**
 * Una geometría como lista de tiras, para tocar sus puntos: {puntos, cerrada,
 * poligono}. En una cerrada (el borde de un área o un agujero) el primer punto
 * no se repite al final. Los puntos de una ruta llevan detrás su fecha ([lon,
 * lat, '1618']): así van siempre juntos, aunque se añadan o se quiten puntos.
 */
export function tirasDe(geometria, tiempos = null) {
  if (!geometria) return [];
  const { type, coordinates } = geometria;
  if (type.endsWith('LineString')) {
    return (type === 'LineString' ? [coordinates] : coordinates).map(puntos => ({ puntos: puntos.map((p, i) => (tiempos ? [p[0], p[1], tiempos[i] || ''] : [p[0], p[1]])), cerrada: false }));
  }
  return poligonosDe(geometria).flatMap((p, poligono) => p.map(anillo => ({ puntos: anillo.slice(0, -1), cerrada: true, poligono })));
}

/** La geometría de unas tiras, y las fechas de sus puntos si es una ruta: {geometria, tiempos}. Sin puntos bastantes, geometria es null. */
export function deTiras(tiras, conFechas = false) {
  const coordenadas = puntos => puntos.map(([lon, lat]) => [lon, lat]);
  if (tiras[0]?.cerrada) {
    const poligonos = [...new Set(tiras.map(t => t.poligono))].map(n => tiras.filter(t => t.poligono === n).map(t => coordenadas(t.puntos)));
    // El borde va delante: si se queda sin puntos, el polígono desaparece con sus agujeros.
    return { geometria: comoArea(poligonos.filter(([borde]) => borde.length > 2).map(p => p.filter(a => a.length > 2).map(a => [...a, a[0]]))), tiempos: null };
  }
  const lineas = tiras.filter(t => t.puntos.length > 1);
  if (!lineas.length) return { geometria: null, tiempos: null };
  if (lineas.length > 1) return { geometria: { type: 'MultiLineString', coordinates: lineas.map(t => coordenadas(t.puntos)) }, tiempos: null };
  return { geometria: { type: 'LineString', coordinates: coordenadas(lineas[0].puntos) }, tiempos: conFechas ? lineas[0].puntos.map(p => p[2] || '') : null };
}

const conTira = (tiras, k, puntos) => tiras.map((t, i) => (i === k ? { ...t, puntos } : t));
export const moverPunto = (tiras, k, i, [lon, lat]) => conTira(tiras, k, tiras[k].puntos.map((p, j) => (j === i ? [lon, lat, ...p.slice(2)] : p)));
/** Mete un punto detrás del i (con -1, delante de todos). */
export const meterPunto = (tiras, k, i, punto) => conTira(tiras, k, [...tiras[k].puntos.slice(0, i + 1), punto, ...tiras[k].puntos.slice(i + 1)]);
export const quitarPunto = (tiras, k, i) => conTira(tiras, k, tiras[k].puntos.filter((_, j) => j !== i));

// ── A mano alzada ───────────────────────────────────────────────────────────

/** El sitio de una línea más cercano a un punto (los dos, en el plano): {d, i, p}, en el tramo que empieza en el punto i. */
export function enLinea(linea, [x, y]) {
  let mejor = { d: Infinity, i: 0, p: linea[0] };
  for (let i = 0; i < linea.length; i++) {
    const [a, b] = [linea[i], linea[Math.min(i + 1, linea.length - 1)]], dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)) : 0, p = [a[0] + t * dx, a[1] + t * dy], d = Math.hypot(x - p[0], y - p[1]);
    if (d < mejor.d) mejor = { d, i, p };
  }
  return mejor;
}

/**
 * Un trazo a mano alzada en una línea que ya existe. Si sale de una punta, la
 * alarga; si sale de la línea y vuelve a ella, cambia lo de en medio; si no,
 * sigue desde la punta más cercana.
 * @param {number[][]} puntos  los de la línea ([lon, lat] o [lon, lat, fecha])
 * @param {number[][]} trazo   por dónde ha pasado el ratón o el dedo, en el plano
 * @param {number} cerca       a cuántos píxeles se da por tocada
 */
export function empalmar(puntos, trazo, plano, cerca) {
  const nuevo = simplificar(trazo, 1.5), aMapa = q => plano.aMapa(q);
  if (puntos.length < 2) return [...puntos, ...(puntos.length ? nuevo.slice(1) : nuevo).map(aMapa)];
  const linea = puntos.map(p => plano.aPlano(p)), [a, b] = [nuevo[0], nuevo[nuevo.length - 1]], lejos = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const [primera, ultima] = [linea[0], linea[linea.length - 1]], alReves = [...nuevo].reverse();
  if (lejos(a, ultima) <= cerca) return [...puntos, ...nuevo.slice(1).map(aMapa)];
  if (lejos(a, primera) <= cerca) return [...alReves.slice(0, -1).map(aMapa), ...puntos];
  const [sale, vuelve] = [enLinea(linea, a), enLinea(linea, b)];
  if (sale.d <= cerca && vuelve.d <= cerca) {
    const alDerecho = sale.i < vuelve.i || (sale.i === vuelve.i && lejos(linea[sale.i], sale.p) <= lejos(linea[vuelve.i], vuelve.p));
    const [de, hasta, medio] = alDerecho ? [sale, vuelve, nuevo] : [vuelve, sale, alReves];
    return [...puntos.slice(0, de.i + 1), ...medio.map(aMapa), ...puntos.slice(hasta.i + 1)];
  }
  if (vuelve.d <= cerca && lejos(b, primera) <= cerca) return [...nuevo.slice(0, -1).map(aMapa), ...puntos];
  if (vuelve.d <= cerca && lejos(b, ultima) <= cerca) return [...puntos, ...alReves.slice(1).map(aMapa)];
  return lejos(a, ultima) <= lejos(a, primera) ? [...puntos, ...nuevo.map(aMapa)] : [...alReves.map(aMapa), ...puntos];
}

// ── Seguir un río ───────────────────────────────────────────────────────────

/** Una cola con prioridad (un montículo): sale antes lo de menos coste. */
class Cola {
  constructor() { this.cosas = []; }

  poner(coste, cosa) {
    const c = this.cosas;
    let i = c.push([coste, cosa]) - 1;
    while (i && c[(i - 1) >> 1][0] > c[i][0]) { const p = (i - 1) >> 1; [c[p], c[i]] = [c[i], c[p]]; i = p; }
  }

  sacar() {
    const c = this.cosas, [primera] = c, ultima = c.pop();
    if (c.length) {
      c[0] = ultima;
      for (let i = 0; ;) {
        const [h, g] = [2 * i + 1, 2 * i + 2];
        let m = i;
        if (h < c.length && c[h][0] < c[m][0]) m = h;
        if (g < c.length && c[g][0] < c[m][0]) m = g;
        if (m === i) break;
        [c[m], c[i]] = [c[i], c[m]];
        i = m;
      }
    }
    return primera;
  }
}

/**
 * El camino más corto por unas líneas (los ríos) entre dos puntos: sirve para
 * que una ruta siga un río y pase de un afluente a otro.
 * @param {number[][][]} lineas  las líneas, [lon, lat]
 * @param {Plano} plano
 * @param {number} radio   a cuántos píxeles de una línea tienen que caer los dos puntos
 * @param {number} junta   a cuántos píxeles de otra línea se da por unida la punta de una
 * @returns {number[][]|null} los puntos del camino, con los dos extremos ya sobre el río; null si no lo hay
 */
export function caminoPorLineas(lineas, a, b, plano, radio, junta = 2) {
  const planas = lineas.map(l => l.map(p => plano.aPlano(p))), [pa, pb] = [a, b].map(p => plano.aPlano(p));
  const cerca = p => planas.reduce((mejor, l, k) => { const e = enLinea(l, p); return e.d < mejor.d ? { ...e, k } : mejor; }, { d: Infinity });
  const [sale, llega] = [cerca(pa), cerca(pb)];
  if (sale.d > radio || llega.d > radio) return null;
  // Cada punto de cada línea es un sitio; los que coinciden, el mismo.
  const sitios = new Map(), vecinos = [], donde = [];
  const sitio = p => {
    const clave = `${Math.round(p[0] * 20)},${Math.round(p[1] * 20)}`;
    if (!sitios.has(clave)) { sitios.set(clave, donde.length); donde.push(p); vecinos.push([]); }
    return sitios.get(clave);
  };
  const enlazar = (i, j) => { const d = Math.hypot(donde[i][0] - donde[j][0], donde[i][1] - donde[j][1]); vecinos[i].push([j, d]); vecinos[j].push([i, d]); };
  const deLinea = planas.map(l => l.map(sitio));
  deLinea.forEach(l => { for (let i = 1; i < l.length; i++) if (l[i] !== l[i - 1]) enlazar(l[i - 1], l[i]); });
  // La punta de un afluente que acaba junto a otro río, o el final de un tramo que no casa del todo con el siguiente.
  const extremos = planas.map(l => cajaDe([l]));
  planas.forEach((l, k) => {
    for (const punta of [0, l.length - 1]) {
      const p = l[punta], caja = [p[0] - junta, p[1] - junta, p[0] + junta, p[1] + junta];
      planas.forEach((otra, j) => {
        if (j === k || !cajasSeTocan(extremos[j], caja)) return;
        const e = enLinea(otra, p);
        if (e.d > junta) return;
        const vecino = deLinea[j][Math.hypot(otra[e.i][0] - p[0], otra[e.i][1] - p[1]) <= Math.hypot((otra[e.i + 1] || otra[e.i])[0] - p[0], (otra[e.i + 1] || otra[e.i])[1] - p[1]) ? e.i : e.i + 1];
        if (vecino !== deLinea[k][punta]) enlazar(deLinea[k][punta], vecino);
      });
    }
  });
  const [ini, fin] = [sale, llega].map(e => {
    const s = donde.length; // el sitio exacto, en medio de un tramo
    donde.push(e.p); vecinos.push([]);
    for (const i of new Set([deLinea[e.k][e.i], deLinea[e.k][Math.min(e.i + 1, deLinea[e.k].length - 1)]])) enlazar(s, i);
    return s;
  });
  if (sale.k === llega.k && sale.i === llega.i) enlazar(ini, fin);
  const coste = new Map([[ini, 0]]), previo = new Map(), cola = new Cola();
  cola.poner(0, ini);
  while (cola.cosas.length) {
    const [c, i] = cola.sacar();
    if (i === fin) break;
    if (c > coste.get(i)) continue;
    for (const [j, d] of vecinos[i]) if (c + d < (coste.get(j) ?? Infinity)) { coste.set(j, c + d); previo.set(j, i); cola.poner(c + d, j); }
  }
  if (!coste.has(fin)) return null;
  const camino = [fin];
  while (camino[0] !== ini) camino.unshift(previo.get(camino[0]));
  return simplificar(camino.map(i => donde[i]), 0.7).map(q => plano.aMapa(q));
}

// ── El mundo da la vuelta ───────────────────────────────────────────────────

/** La misma geometría con las longitudes en la vuelta del mundo de siempre: su centro, entre 180° O y 180° E. */
export function enSuVuelta(geometria) {
  if (!geometria) return geometria;
  let [x0, x1] = [Infinity, -Infinity];
  const recorrer = (c, f) => (typeof c[0] === 'number' ? f(c) : c.map(x => recorrer(x, f)));
  recorrer(geometria.coordinates, ([x]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); });
  const vueltas = Math.ceil((x0 + x1) / 2 / 360 - 0.5);
  return vueltas ? { type: geometria.type, coordinates: recorrer(geometria.coordinates, ([x, y]) => [Math.round((x - 360 * vueltas) * 1e7) / 1e7, y]) } : geometria;
}
