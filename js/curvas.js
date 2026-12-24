/**
 * Los ríos, en curva: los de la capa base y los de los datos. En la capa base,
 * un río es una línea con un punto cada varios kilómetros; dibujada tal cual, de
 * cerca se ven sus esquinas. Aquí esa línea se convierte en una curva suave que
 * pasa por los mismos puntos: no añade ningún detalle (los meandros de verdad no
 * están en los datos), solo quita los picos. Los datos no cambian, tampoco al
 * exportarlos.
 *
 * La curva es un spline de Catmull y Rom en su versión centrípeta, que no hace
 * bucles aunque los puntos estén repartidos de cualquier manera. Se cambia por
 * tramos rectos tan cortos que no se separan de ella más de TOLERANCIA (menos
 * de un píxel hasta el zoom 10): donde el río ya viene detallado, como en una
 * zona, no añade casi nada.
 *
 * Dos cosas tienen que seguir casando:
 * - un río va partido en tramos, por su anchura: en cada unión, la curva sigue
 *   de uno a otro (también si el río cambia de nombre y sigue casi recto);
 * - un afluente acaba en su río: si en los datos llega a él entre dos puntos,
 *   su final se lleva a la curva.
 *
 * Las cuentas las pide aguas.js, en otro hilo, que después les pone los remates
 * (remates.js).
 */

const TOLERANCIA = 0.04;    // km
const TROZOS = 24;          // como mucho, en cuántos tramos rectos se parte la curva entre dos puntos
const AL_LADO = [1.5, 0.2]; // un final suelto a menos de esto de otro río es el de un afluente: km y, como mucho, esta parte de su segmento
const CASI_RECTO = 0.5;     // coseno del giro (60°) hasta el que un río sigue en otro de distinto nombre
const GRADO = 111.32;       // km de un grado de latitud
const RAD = Math.PI / 180;

/** Un número por sitio (a un metro). */
export const claveDe = p => Math.round((p[0] + 180) * 1e5) * 2e7 + Math.round((p[1] + 90) * 1e5);
/** De a hasta b, en km (este, norte), con la escala de esa latitud. */
const vector = (a, b) => [(b[0] - a[0]) * GRADO * Math.cos((a[1] + b[1]) / 2 * RAD), (b[1] - a[1]) * GRADO];
const redondear = q => Math.round(q * 1e5) / 1e5; // a un metro
const reflejo = (p, centro) => [2 * centro[0] - p[0], 2 * centro[1] - p[1]];

/** Los puntos de la curva entre b y c (sin b, con c), que viene de a y sigue hacia d. */
function trozo(a, b, c, d) {
  const [ux, uy] = vector(a, b), [vx, vy] = vector(b, c), [wx, wy] = vector(c, d);
  // La versión centrípeta: entre dos puntos pasa un tiempo igual a la raíz de su distancia.
  const tu = Math.max(1e-6, Math.sqrt(Math.hypot(ux, uy))), tv = Math.max(1e-6, Math.sqrt(Math.hypot(vx, vy))), tw = Math.max(1e-6, Math.sqrt(Math.hypot(wx, wy)));
  // Las tangentes en b (m) y en c (n).
  const mx = tv * (ux / tu - (ux + vx) / (tu + tv) + vx / tv), my = tv * (uy / tu - (uy + vy) / (tu + tv) + vy / tv);
  const nx = tv * (vx / tv - (vx + wx) / (tv + tw) + wx / tw), ny = tv * (vy / tv - (vy + wy) / (tv + tw) + wy / tw);
  // En cuántos tramos rectos hay que partirla para no separarse más de la tolerancia (de los puntos de control de Bézier).
  const dobla = Math.max(Math.hypot((2 * mx + nx) / 3 - vx, (2 * my + ny) / 3 - vy), Math.hypot(vx - (mx + 2 * nx) / 3, vy - (my + 2 * ny) / 3));
  const trozos = Math.min(TROZOS, Math.ceil(Math.sqrt(0.75 * dobla / TOLERANCIA)));
  const salida = [], porKm = 1 / (GRADO * Math.cos((b[1] + c[1]) / 2 * RAD));
  for (let i = 1; i < trozos; i++) {
    const t = i / trozos, h = t * t * (3 - 2 * t), hb = t * (1 - t) * (1 - t), hc = t * t * (t - 1);
    salida.push([redondear(b[0] + (h * vx + hb * mx + hc * nx) * porKm), redondear(b[1] + (h * vy + hb * my + hc * ny) / GRADO)]);
  }
  salida.push(c);
  return salida;
}

/** La curva de una línea; `antes` y `despues` son los puntos de los tramos con los que sigue (si no, acaba recta). Devuelve sus trozos, uno por segmento. */
function curva({ puntos, antes, despues }) {
  const n = puntos.length;
  return puntos.slice(1).map((c, i) => {
    const b = puntos[i];
    return trozo(i ? puntos[i - 1] : antes || reflejo(c, b), b, c, i + 2 < n ? puntos[i + 2] : despues || reflejo(b, c));
  });
}

/** En cada unión de varios extremos, con cuál sigue cada uno: con el del mismo río o, si no, con el que va más recto. */
function unir(lineas) {
  const nudos = new Map();
  for (const linea of lineas) {
    const { puntos } = linea, n = puntos.length;
    for (const [cual, p, vecino] of [['antes', puntos[0], puntos[1]], ['despues', puntos[n - 1], puntos[n - 2]]]) {
      const v = vector(p, vecino), largo = Math.hypot(...v) || 1;
      const clave = claveDe(p);
      if (!nudos.has(clave)) nudos.set(clave, []);
      nudos.get(clave).push({ linea, cual, vecino, hacia: v.map(x => x / largo) });
    }
  }
  for (const extremos of nudos.values()) {
    const parejas = [];
    extremos.forEach((a, i) => extremos.slice(i + 1).forEach(b => {
      if (a.linea === b.linea) return;
      const recto = -(a.hacia[0] * b.hacia[0] + a.hacia[1] * b.hacia[1]), mismo = a.linea.id && a.linea.id === b.linea.id;
      if (mismo || recto > CASI_RECTO) parejas.push([a, b, recto + (mismo ? 2 : 0)]);
    }));
    for (const [a, b] of parejas.sort((x, y) => y[2] - x[2])) {
      if (a.linea[a.cual] || b.linea[b.cual]) continue; // ya sigue en otro
      a.linea[a.cual] = b.vecino;
      b.linea[b.cual] = a.vecino;
      a.linea.sigue[a.cual] = b;
      b.linea.sigue[b.cual] = a;
    }
  }
  return nudos;
}

/** El punto más cercano a p de una línea de puntos, si está a menos de `maximo` km: {km, punto, i: en qué segmento}. */
function masCerca(p, puntos, maximo = Infinity) {
  const kx = GRADO * Math.cos(p[1] * RAD);
  let mejor = { km: maximo };
  let [bx, by] = [(puntos[0][0] - p[0]) * kx, (puntos[0][1] - p[1]) * GRADO];
  for (let i = 1; i < puntos.length; i++) {
    const [ax, ay] = [bx, by];
    bx = (puntos[i][0] - p[0]) * kx;
    by = (puntos[i][1] - p[1]) * GRADO;
    const m = mejor.km;
    if ((ax > m && bx > m) || (ax < -m && bx < -m) || (ay > m && by > m) || (ay < -m && by < -m)) continue;
    const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    const km = Math.hypot(ax + t * dx, ay + t * dy);
    if (km < m) mejor = { km, i: i - 1, punto: [0, 1].map(k => puntos[i - 1][k] + t * (puntos[i][k] - puntos[i - 1][k])) };
  }
  return mejor;
}

/**
 * Los finales sueltos que quedan junto a otro río se llevan a su curva: son
 * afluentes que llegaban a él entre dos puntos. Apunta en `atado` los que
 * llegan así a la mitad de otro río, y en `suelto` los que se quedan solos: las
 * fuentes, las desembocaduras y los cortes de una zona.
 */
function arrimarAfluentes(lineas, nudos) {
  const interiores = new Set();
  for (const { puntos } of lineas) for (let i = 1; i + 1 < puntos.length; i++) interiores.add(claveDe(puntos[i]));
  const cajas = lineas.map(({ puntos }) => {
    const caja = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of puntos) { caja[0] = Math.min(caja[0], x); caja[1] = Math.min(caja[1], y); caja[2] = Math.max(caja[2], x); caja[3] = Math.max(caja[3], y); }
    return caja;
  });
  for (const [clave, extremos] of nudos) {
    if (interiores.has(clave)) { for (const { linea, cual } of extremos) linea.atado[cual] = true; continue; }
    const [{ linea, cual, hacia }, ...otros] = extremos;
    // El mismo río varias veces (entero, y otra vez por anchuras), que empieza o acaba ahí.
    if (otros.length && otros.every(o => o.hacia[0] * hacia[0] + o.hacia[1] * hacia[1] > 0.9)) for (const o of extremos) o.linea.suelto[o.cual] = true;
    if (otros.length) continue;
    const k = cual === 'antes' ? 0 : linea.puntos.length - 1, p = linea.puntos[k];
    const my = AL_LADO[0] / GRADO, mx = my / Math.max(0.05, Math.cos(p[1] * RAD));
    let mejor = { km: AL_LADO[0] };
    lineas.forEach((otra, j) => {
      const [x0, y0, x1, y1] = cajas[j];
      if (otra === linea || p[0] < x0 - mx || p[0] > x1 + mx || p[1] < y0 - my || p[1] > y1 + my) return;
      const { km, i } = masCerca(p, otra.puntos, mejor.km);
      if (i !== undefined && km < AL_LADO[1] * Math.hypot(...vector(otra.puntos[i], otra.puntos[i + 1]))) mejor = { km, otra, i };
    });
    if (!mejor.otra) { linea.suelto[cual] = true; continue; }
    // El sitio, en la curva del otro río entre esos dos puntos (o en los segmentos de al lado, si es más cerca).
    const { otra, i } = mejor, trozos = otra.curva ??= curva(otra);
    const cerca = [otra.puntos[Math.max(0, i - 1)], ...trozos.slice(Math.max(0, i - 1), i + 2).flat()];
    linea.puntos = [...linea.puntos];
    linea.puntos[k] = masCerca(p, cerca).punto;
    linea.curva = null;
    linea.atado[cual] = true;
  }
}

/**
 * Los ríos de una colección (LineString o MultiLineString, con la `id` del río
 * en sus propiedades), en curva. Con `cuales`, solo esos rasgos.
 * @returns {object[][]}  por cada rasgo, sus líneas: {rasgo, puntos, trazo (la curva), sigue: {antes, despues} (con qué
 *   extremo de otra línea sigue), suelto: {antes, despues} (si ahí no hay nadie), atado: {antes, despues} (si llega a la
 *   mitad de otra)}; undefined en los que no son ríos
 */
export function lineasEnCurva(coleccion, cuales = () => true) {
  const lineas = [];
  const partes = coleccion.features.map(rasgo => {
    const { geometry: g, properties } = rasgo;
    const listas = !cuales(rasgo) ? null : g?.type === 'LineString' ? [g.coordinates] : g?.type === 'MultiLineString' ? g.coordinates : null;
    return listas?.map(lista => {
      const puntos = lista.filter((p, i) => !i || p[0] !== lista[i - 1][0] || p[1] !== lista[i - 1][1]);
      const linea = { rasgo, id: properties?.id || '', puntos, antes: null, despues: null, curva: null, sigue: {}, suelto: {}, atado: {} };
      if (puntos.length > 1) lineas.push(linea);
      return linea;
    });
  });
  arrimarAfluentes(lineas, unir(lineas));
  for (const linea of partes.flat()) {
    if (!linea) continue;
    linea.trazo = [linea.puntos[0]];
    if (linea.puntos.length > 1) for (const puntos of linea.curva || curva(linea)) for (const p of puntos) linea.trazo.push(p);
  }
  return partes;
}

/** La misma colección con sus ríos en curva. */
export function enCurva(coleccion, cuales) {
  const partes = lineasEnCurva(coleccion, cuales);
  return { ...coleccion, features: coleccion.features.map((f, i) => (partes[i]
    ? { ...f, geometry: { ...f.geometry, coordinates: f.geometry.type === 'LineString' ? partes[i][0].trazo : partes[i].map(l => l.trazo) } }
    : f)) };
}
