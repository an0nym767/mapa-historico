/**
 * Los remates de los ríos: cómo empiezan y cómo acaban, los de la capa base y
 * los de los datos.
 *
 * - En la fuente, un río nace fino y se va ensanchando: su primer trozo se parte
 *   en escalones, cada uno más ancho que el anterior (afinar).
 * - En la desembocadura se abre un poco, como un embudo (bocas), y si en los
 *   datos se queda corto, llega hasta el agua. Dónde desemboca depende del año
 *   (la costa cambia con la época y con las zonas de geografía): es donde cruza
 *   la orilla que se ve entonces.
 *
 * MapLibre dibuja cada línea con una sola anchura, así que lo que cambia de
 * ancho se hace de dos formas. De lejos, un río tiene un grosor en píxeles que
 * no depende de su anchura de verdad: ahí van escalones, líneas cortas que
 * llevan su distancia al final (`d`, `b`), con la que el estilo del mapa calcula
 * su grosor en cada zoom (mapa.js). De cerca, con su anchura de verdad, los
 * escalones se verían: los tapa un polígono con la forma exacta (desde el zoom
 * `z`, con sus orillas).
 *
 * Aquí solo están las cuentas; las piden los hilos (aguas.js). Coordenadas
 * [lon, lat] en grados y distancias en km, salvo las que van al mapa: en metros
 * de Mercator (por `k`, 1/cos de la latitud).
 */

import { claveDe } from './curvas.js';
import { cajaDe, cajasSeTocan } from './recorte.js';

const GRADO = 111.32; // km de un grado de latitud
const RAD = Math.PI / 180;
const METROS_POR_PIXEL = 40075016.7 / 512; // en el ecuador, en el zoom 0

const LARGO_FUENTE = 100;   // km: hasta dónde llega, como mucho, lo que se estrecha una fuente (de lejos)
const PUNTA = [25, 5];      // de cerca, la punta mide tantas veces su anchura y, como mucho, estos km
const LARGO_BOCA = 40;      // km: hasta dónde llega, como mucho, lo que se abre una desembocadura (de lejos)
const EMBUDO = [10, 25];    // de cerca: tantas veces su anchura y, como mucho, estos km
const HASTA_EL_AGUA = 4;    // km: un final suelto a menos de esto del agua desemboca en ella
const NO_SALE = 15;         // medias anchuras: si en este trecho por el agua no cabe entero, es que el estuario es más estrecho que él
const MARGEN = 35;          // grados: lo que se separa de la costa al entrar en el agua, si hay sitio
const PIXELES_DE_CERCA = 5; // con esta anchura en píxeles, ya el polígono en vez de los escalones

/** Cuánto se abre una desembocadura: hasta el doble de ancha, y menos cuanto más ancho es el río (el Amazonas ya es un estuario). */
const apertura = ancho => 1 / (1 + ancho / 2000);

const kmDeLon = lat => GRADO * Math.max(0.05, Math.cos(lat * RAD));
const vector = (a, b) => [(b[0] - a[0]) * kmDeLon((a[1] + b[1]) / 2), (b[1] - a[1]) * GRADO];
const kmEntre = (a, b) => Math.hypot(...vector(a, b));
const entre = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const redondear = ([x, y]) => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6]; // a 10 cm

/** El zoom desde el que un río de esa anchura (m) se ve ya con ella, y no con el grosor mínimo. */
const zoomDeCerca = (ancho, k) => Math.ceil(Math.log2((PIXELES_DE_CERCA * METROS_POR_PIXEL) / (ancho * k)));

// ── El agua de un momento ─────────────────────────────────────────────────

const CELDA = 0.5; // grados
const celda = v => Math.floor(v / CELDA);

/** Una lista de números por casilla, sin un array para cada una: cada casilla guarda su último apunte, y cada apunte, cuál es el anterior. */
class Listas {
  constructor(casillas) {
    this.ultimo = new Int32Array(casillas).fill(-1);
    this.anterior = [];
    this.valor = [];
  }

  apuntar(casilla, n) {
    this.anterior.push(this.ultimo[casilla]);
    this.ultimo[casilla] = this.valor.push(n) - 1;
  }

  cada(casilla, f) { for (let i = this.ultimo[casilla]; i >= 0; i = this.anterior[i]) f(this.valor[i]); }
}

/** Unas líneas ([[lon, lat], …]) repartidas en celdas, para no mirarlas todas cada vez: los anillos de unos polígonos, o unos ríos. */
export class Orilla {
  constructor(lineas) {
    const [x0, y0, x1, y1] = this.caja = cajaDe(lineas), lados = [];
    Object.assign(this, { c0: celda(x0), f0: celda(y0), columnas: Math.max(0, celda(x1) - celda(x0) + 1) || 0, filas: Math.max(0, celda(y1) - celda(y0) + 1) || 0 });
    this.enCelda = new Listas(this.columnas * this.filas); // los lados que tocan cada celda
    this.enFila = new Listas(this.filas);                  // y cada fila de celdas
    for (const linea of lineas) {
      for (let i = 1; i < linea.length; i++) {
        const [ax, ay] = linea[i - 1], [bx, by] = linea[i], n = lados.length;
        lados.push(ax, ay, bx, by);
        const [i0, i1] = [celda(Math.min(ax, bx)) - this.c0, celda(Math.max(ax, bx)) - this.c0];
        for (let f = celda(Math.min(ay, by)) - this.f0; f <= celda(Math.max(ay, by)) - this.f0; f++) {
          this.enFila.apuntar(f, n);
          for (let c = i0; c <= i1; c++) this.enCelda.apuntar(f * this.columnas + c, n);
        }
      }
    }
    this.lados = Float64Array.from(lados);
  }

  toca(caja) { return cajasSeTocan(this.caja, caja); }

  /** Si por la celda (c, f) no pasa ninguna línea. */
  libre(c, f) {
    const i = c - this.c0, j = f - this.f0;
    return i < 0 || j < 0 || i >= this.columnas || j >= this.filas || this.enCelda.ultimo[j * this.columnas + i] < 0;
  }

  /** Llama a f con cada lado (dónde empieza en `lados`) de las celdas que toca una caja; uno largo, varias veces. */
  enCaja([x0, y0, x1, y1], f) {
    const [i0, i1] = [Math.max(0, celda(x0) - this.c0), Math.min(this.columnas - 1, celda(x1) - this.c0)];
    const j1 = Math.min(this.filas - 1, celda(y1) - this.f0);
    for (let j = Math.max(0, celda(y0) - this.f0); j <= j1; j++) for (let i = i0; i <= i1; i++) this.enCelda.cada(j * this.columnas + i, f);
  }

  /** Si el punto está dentro (las líneas son anillos; regla par-impar). */
  dentro(x, y) {
    if (!this.toca([x, y, x, y])) return false;
    const { lados } = this;
    let dentro = false;
    this.enFila.cada(celda(y) - this.f0, n => {
      const ay = lados[n + 1], by = lados[n + 3];
      if ((ay > y) !== (by > y) && x < ((lados[n + 2] - lados[n]) * (y - ay)) / (by - ay) + lados[n]) dentro = !dentro;
    });
    return dentro;
  }

  /** Añade a `salida` dónde corta esta orilla el segmento a→b: el parámetro, de 0 (sin contarlo) a 1. */
  cruces([ax, ay], [bx, by], salida) {
    const { lados } = this, rx = bx - ax, ry = by - ay, antes = salida.length;
    this.enCaja([Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)], n => {
      const px = lados[n] - ax, py = lados[n + 1] - ay, sx = lados[n + 2] - lados[n], sy = lados[n + 3] - lados[n + 1], d = rx * sy - ry * sx;
      if (d === 0) return;
      const t = (px * sy - py * sx) / d, u = (px * ry - py * rx) / d;
      if (t > 0 && t <= 1 && u >= 0 && u <= 1 && !salida.includes(t, antes)) salida.push(t);
    });
  }

  /** El punto más cercano a p, si está a menos de `maximo` km: {km, punto}, o null. */
  cerca(p, maximo) {
    const { lados } = this, kx = kmDeLon(p[1]), dx = maximo / kx, dy = maximo / GRADO;
    let mejor = null, limite = maximo;
    this.enCaja([p[0] - dx, p[1] - dy, p[0] + dx, p[1] + dy], n => {
      const ax = (lados[n] - p[0]) * kx, ay = (lados[n + 1] - p[1]) * GRADO, ux = (lados[n + 2] - p[0]) * kx - ax, uy = (lados[n + 3] - p[1]) * GRADO - ay;
      const t = Math.max(0, Math.min(1, -(ax * ux + ay * uy) / (ux * ux + uy * uy || 1))), x = ax + t * ux, y = ay + t * uy, km = Math.hypot(x, y);
      if (km < limite) { limite = km; mejor = { km, punto: [p[0] + x / kx, p[1] + y / GRADO] }; }
    });
    return mejor;
  }
}

/** El agua que se ve en un momento: polígonos en el orden en que se pintan. Manda el de más arriba, que puede ser de tierra. */
export class Agua {
  /** @param {{orilla: Orilla, tierra?: boolean}[]} capas  de abajo arriba */
  constructor(capas) { this.capas = capas; }

  /** Solo lo que puede tocar una caja. */
  en(caja) { return new Agua(this.capas.filter(({ orilla }) => orilla.toca(caja))); }

  dentro(x, y) {
    for (let i = this.capas.length - 1; i >= 0; i--) if (this.capas[i].orilla.dentro(x, y)) return !this.capas[i].tierra;
    return false;
  }

  cruces(a, b) {
    const salida = [];
    for (const { orilla } of this.capas) orilla.cruces(a, b, salida);
    return salida.length > 1 ? salida.sort((x, y) => x - y) : salida;
  }

  cerca(p, maximo) {
    let mejor = null;
    for (const { orilla } of this.capas) mejor = orilla.cerca(p, mejor ? mejor.km : maximo) || mejor;
    return mejor;
  }

  /** Si p está en el agua o a menos de `km` de ella. */
  junto(p, km) { return this.dentro(...p) || Boolean(this.cerca(p, km)); }
}

/**
 * Los trozos de una línea que van por tierra: [{puntos, moja: [al empezar, al
 * acabar], agua: [antes, después]}]. `moja` dice si ahí sale del agua o entra
 * en ella, y `agua` son entonces los puntos por los que sigue (desde la orilla).
 */
export function porTierra(linea, agua) {
  const trozos = [];
  let actual = null, seco = null, mirar = true; // `mirar`: puede haber cambiado (al principio y después de cada cruce)
  let c = NaN, f = NaN, libre = false;          // la celda en la que va, y si por ella no pasa ninguna orilla
  for (let i = 1; i < linea.length; i++) {
    const a = linea[i - 1], b = linea[i], [cb, fb] = [celda(b[0]), celda(b[1])];
    if (cb !== c || fb !== f) {
      [c, f] = [cb, fb];
      libre = false;
    } else if (libre && !mirar) { // casi todo el río: nada que cruzar
      actual?.puntos.push(b);
      continue;
    } else {
      libre = agua.capas.every(({ orilla }) => orilla.libre(c, f));
    }
    const ts = agua.cruces(a, b);
    let t0 = 0;
    for (const t of [...ts, 1]) {
      if (t - t0 > 1e-9) {
        const p = t0 ? entre(a, b, t0) : a, q = t < 1 ? entre(a, b, t) : b;
        if (mirar) {
          const antes = seco;
          seco = !agua.dentro((p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
          mirar = false;
          if (seco && !actual) {
            const sale = antes === false;
            trozos.push(actual = { puntos: [p], moja: [sale, false], agua: [sale ? [p, ...linea.slice(0, i).reverse()] : null, null] });
          } else if (!seco && actual) {
            actual.moja[1] = true;
            actual.agua[1] = [p, ...linea.slice(i)];
            actual = null;
          }
        }
        actual?.puntos.push(q);
        t0 = t;
      }
      if (t < 1 || ts.includes(1)) mirar = true;
    }
  }
  return trozos;
}

// ── Un camino y su contorno ───────────────────────────────────────────────

/** Una línea que se recorre por su distancia (km) desde su principio. Más allá de sus extremos sigue recta. */
class Camino {
  constructor(puntos) {
    this.puntos = puntos;
    this.km = [0];
    for (let i = 1; i < puntos.length; i++) this.km.push(this.km[i - 1] + kmEntre(puntos[i - 1], puntos[i]));
    this.largo = this.km[this.km.length - 1];
  }

  /** El punto a s km del principio. */
  en(s) {
    const { km, puntos } = this;
    let [a, b] = [1, km.length - 1];
    while (a < b) { const m = (a + b) >> 1; if (km[m] < s) a = m + 1; else b = m; }
    return entre(puntos[a - 1], puntos[a], (s - km[a - 1]) / (km[a] - km[a - 1] || 1));
  }

  /** Los puntos de s0 a s1 km. */
  trozo(s0, s1) {
    const dentro = this.puntos.filter((_, i) => this.km[i] > s0 + 1e-6 && this.km[i] < s1 - 1e-6);
    return [this.en(s0), ...dentro, this.en(s1)].map(redondear);
  }
}

/**
 * Las dos orillas de un río que cambia de ancho, [la de la izquierda, la de la
 * derecha], a las distancias `ss` (km, en orden) y con media anchura medio(s).
 * Donde da una curva más cerrada que su anchura, la orilla de dentro no vuelve
 * atrás.
 */
function orillas(camino, ss, medio) {
  const lados = [[], []];
  for (const s of ss) {
    const h = medio(s), d = Math.max(h / 2, 0.005), p = camino.en(s), kx = kmDeLon(p[1]);
    const [vx, vy] = vector(camino.en(s - d), camino.en(s + d)), l = Math.hypot(vx, vy) || 1;
    lados.forEach((lado, i) => {
      const signo = i ? -h : h, q = [p[0] - (signo * vy) / l / kx, p[1] + (signo * vx) / l / GRADO], ultimo = lado[lado.length - 1];
      if (!ultimo || (q[0] - ultimo[0]) * kx * vx + (q[1] - ultimo[1]) * GRADO * vy > 0) lado.push(q);
    });
  }
  return lados.map(lado => lado.map(redondear));
}

/** A qué distancias se calcula un contorno: `n` de 0 a `largo`, más juntas al principio, y los puntos del camino que haya en medio. */
function pasos(camino, largo, n) {
  const ss = camino.km.filter(s => s > 0.02 * largo && s < 0.98 * largo);
  for (let i = 0; i <= n; i++) ss.push(largo * (i / n) ** 1.5);
  return ss.sort((a, b) => a - b).filter((s, i, l) => !i || s - l[i - 1] > 0.005 * largo);
}

/** Dónde se parte un río en escalones: distancias que crecen de `primera` a `ultima` (km), y el 0. */
function escalones(primera, ultima, razon) {
  const salida = [0];
  for (let s = primera; s < ultima / Math.sqrt(razon); s *= razon) salida.push(s);
  return [...salida, ultima];
}

const rasgo = (properties, type, coordinates) => ({ type: 'Feature', properties, geometry: { type, coordinates } });
const cerrado = anillo => [...anillo, anillo[0]];

// ── Las fuentes ───────────────────────────────────────────────────────────

/** La anchura de la punta de un río (de 0 a 1) a la parte u de su largo: crece deprisa y llega a la del río sin esquina. */
const enPunta = u => 1 - (1 - Math.min(1, u)) ** 2;

/** El río desde uno de sus finales: sus líneas seguidas ({linea, cual, camino, desde}, cada una recorrida desde ahí), hasta `maximo` km. */
function rioDesde(linea, cual, maximo) {
  const tramos = [], vistas = new Set();
  let km = 0;
  for (let en = { linea, cual }; en && km < maximo && !vistas.has(en.linea); en = en.linea.sigue[en.cual === 'antes' ? 'despues' : 'antes']) {
    const camino = new Camino(en.cual === 'antes' ? en.linea.trazo : [...en.linea.trazo].reverse());
    tramos.push({ linea: en.linea, cual: en.cual, camino, desde: km });
    vistas.add(en.linea);
    km += camino.largo;
  }
  return { tramos, largo: km };
}

/**
 * Afina unos ríos hacia sus fuentes. Lo que se estrecha se le quita a cada
 * línea (`quitar`: cuántos km por cada lado; ver loQueQueda) y sale aparte.
 *
 * @param {object[]} lineas  de lineasEnCurva (curvas.js)
 * @param {(p: number[]) => boolean} esFuente  si en ese final suelto nace un río (y no desemboca ni lo corta una zona)
 * @returns {{linea: object, props: object, type: string, coordinates: number[][]}[]}  los escalones, con `d` y `D` (a
 *   cuánto están de la fuente y hasta dónde se estrecha), y las puntas de cerca, con `remate` (agua: el polígono;
 *   borde: su orilla) y `z`: las propiedades que se añaden a las de su río
 */
export function afinar(lineas, esFuente) {
  const salida = [];
  for (const linea of lineas) {
    for (const cual of ['antes', 'despues']) {
      const { trazo, suelto, rasgo: { properties } } = linea, fin = trazo[cual === 'antes' ? 0 : trazo.length - 1];
      if (!suelto[cual] || trazo.length < 2 || !esFuente(fin)) continue;
      const { tramos, largo: todo } = rioDesde(linea, cual, 2 * LARGO_FUENTE), largo = Math.min(LARGO_FUENTE, 0.5 * todo);
      if (largo < 0.2) continue;
      const ancho = Number(properties.ancho) || 0, k = properties.k || 1 / Math.max(0.05, Math.cos(fin[1] * RAD)), metros = km => Math.round(km * 1000 * k);
      const punta = ancho ? Math.min(PUNTA[0] * ancho / 1000, PUNTA[1], 0.5 * largo, 0.9 * tramos[0].camino.largo) : 0;
      const cortes = escalones(Math.min(0.05, largo / 4), largo, 1.4);
      for (const { linea: suya, cual: lado, camino, desde } of tramos) {
        if (desde >= largo) break;
        for (let i = 1; i < cortes.length; i++) {
          const a = Math.max(cortes[i - 1], desde), b = Math.min(cortes[i], desde + camino.largo);
          if (b - a < 1e-6) continue;
          // De cerca, el escalón va por dentro de la punta, que lo tapa.
          const estrecho = a < punta ? { ancho: Math.round(ancho * enPunta(a / punta)) } : {};
          salida.push({ linea: suya, props: { ...estrecho, d: metros(Math.max(a, b / 2)), D: metros(largo) }, type: 'LineString', coordinates: camino.trozo(a - desde, b - desde) });
        }
        (suya.quitar ??= { antes: 0, despues: 0 })[lado] = largo - desde;
      }
      if (!punta) continue;
      const { camino } = tramos[0], [izquierda, derecha] = orillas(camino, pasos(camino, punta, 14), s => (ancho / 2000) * enPunta(s / punta));
      // Por la derecha hacia la fuente y por la izquierda de vuelta: el agua queda siempre a la derecha.
      const borde = [...derecha.reverse(), ...izquierda.slice(1)], z = zoomDeCerca(ancho, k);
      salida.push({ linea, props: { remate: 'agua', z }, type: 'Polygon', coordinates: [cerrado(borde)] }, { linea, props: { remate: 'borde', z }, type: 'LineString', coordinates: borde });
    }
  }
  return salida;
}

/** Lo que se dibuja de una línea con su anchura de siempre, sin lo que se ha afinado: sus puntos, o null si nada. */
export function loQueQueda({ trazo, quitar }) {
  if (!quitar) return trazo;
  const camino = new Camino(trazo), hasta = camino.largo - quitar.despues;
  return quitar.antes < hasta - 1e-6 ? camino.trozo(quitar.antes, hasta) : null;
}

// ── Las desembocaduras ────────────────────────────────────────────────────

/**
 * Hacia dónde sigue el agua desde un punto p de la orilla, a menos de r km: lo
 * más recto que se pueda (`recto`, el vector del río) sin rozar la costa. En la
 * punta de un estuario, que puede ir en otra dirección que el río, por su medio.
 * @returns {number[]}  un vector de longitud 1 (este, norte)
 */
function haciaElAgua(p, recto, r, agua) {
  const kx = kmDeLon(p[1]), rumbo = Math.atan2(recto[1], recto[0]), grados = g => rumbo + g * RAD;
  const moja = g => [0.35, 0.7, 1].every(u => agua.dentro(p[0] + (u * r * Math.cos(grados(g))) / kx, p[1] + (u * r * Math.sin(grados(g))) / GRADO));
  const hacia = g => [Math.cos(grados(g)), Math.sin(grados(g))];
  if ([0, -MARGEN, MARGEN].every(moja)) return hacia(0);
  for (const paso of [5, 1]) {
    // Los abanicos de agua que hay alrededor (en grados desde el rumbo del río, sin contar los que van hacia atrás).
    const abanicos = [];
    for (let g = -150, abierto = null; g <= 150; g += paso) {
      if (!moja(g)) { abierto = null; continue; }
      if (abierto) abierto[1] = g; else abanicos.push(abierto = [g, g]);
    }
    const mejores = abanicos.map(([a, b]) => { const m = Math.min(MARGEN, (b - a) / 2); return Math.max(a + m, Math.min(b - m, 0)); });
    if (mejores.length) return hacia(mejores.reduce((x, y) => (Math.abs(y) < Math.abs(x) ? y : x)));
  }
  return hacia(0);
}

/** Hasta dónde hay que seguir por el agua (km) para que el río entero, de media anchura h, haya salido de la tierra; null si no sale. */
function hastaSalir(camino, agua, h) {
  let antes = 0;
  for (let s = h / 4; s < NO_SALE * h; s += Math.max(h / 4, s / 10)) {
    const p = camino.en(-s), kx = kmDeLon(p[1]), [vx, vy] = vector(camino.en(-antes), p), l = Math.hypot(vx, vy) || 1;
    if ([-1, -0.5, 0, 0.5, 1].every(u => agua.dentro(p[0] - (u * h * vy) / l / kx, p[1] + (u * h * vx) / l / GRADO))) return s;
    antes = s;
  }
  return null;
}

/**
 * Una desembocadura: `arriba`, el río desde la orilla, aguas arriba; `abajo`,
 * lo que sigue por el agua, si sigue; `hueco`, los km que le faltaban para
 * llegar a la orilla.
 */
function boca({ arriba, abajo, hueco, ancho, k, clase, zmin, id }, agua) {
  const salida = [], camino = new Camino(arriba), a = apertura(ancho), metros = km => Math.round(km * 1000 * k);
  const comun = { id, clase, zmin, k, a };
  // De lejos, en escalones (y, si el río de los datos no llega a la orilla, también lo que le falta).
  const lejos = Math.max(Math.min(LARGO_BOCA, 0.45 * camino.largo), Math.min(1.2 * hueco, camino.largo));
  const cortes = escalones(Math.min(ancho ? ancho / 2000 : 0.01, lejos / 4), lejos, 1.45);
  const escalon = (b, puntos) => salida.push(rasgo({ ...comun, remate: 'tramo', ancho, b: metros(b), D: metros(lejos) }, 'LineString', puntos));
  for (let i = 1; i < cortes.length; i++) escalon(cortes[i], camino.trozo(cortes[i - 1], cortes[i]));
  // De cerca, el embudo: empieza por dentro del río, para que no se note dónde, y acaba en el agua.
  const largo = Math.min(EMBUDO[0] * ancho / 1000, EMBUDO[1], 0.45 * camino.largo);
  if (!ancho || largo < ancho / 1000) return salida;
  const abierta = (ancho / 2000) * (1 + a); // la media anchura en la orilla
  // El río con el 0 en la orilla y, en negativo, por el agua: por donde sigue en los datos o, si acaba ahí, hacia donde la hay.
  const porAgua = abajo && new Camino(abajo), [p] = arriba, kx = kmDeLon(p[1]);
  const [ux, uy] = porAgua?.largo > 3 * abierta ? [] : haciaElAgua(p, vector(camino.en(abierta), p), 3 * abierta, agua);
  const conAgua = { en: s => (s >= 0 ? camino.en(s) : ux === undefined ? porAgua.en(-s) : [p[0] - (s * ux) / kx, p[1] - (s * uy) / GRADO]) };
  // Por el agua sigue igual de ancha hasta que ha salido entera de la tierra. En un estuario más estrecho que el río no
  // sale nunca: ahí se va cerrando.
  const sale = hastaSalir(conAgua, agua, abierta), fuera = sale ?? NO_SALE * abierta;
  const cerrar = s => { const u = sale === null ? Math.max(0, Math.min(1, 1.5 * -s / fuera - 0.5)) : 0; return 1 - u * u * (3 - 2 * u); };
  const medio = s => (s < 0 ? abierta * cerrar(s) : (ancho / 2000) * (1 - 0.15 * a + 1.15 * a * (1 - s / largo) ** 2));
  const porElAgua = Array.from({ length: 8 }, (_, i) => (-fuera * (8 - i)) / 8);
  escalon(0, [0, ...porElAgua].filter(s => sale !== null || s >= -fuera / 3).sort((x, y) => y - x).map(s => redondear(conAgua.en(s)))); // también de lejos
  const [izquierda, derecha] = orillas(conAgua, [...porElAgua, ...pasos(camino, largo, 16)], medio), z = Math.max(zmin, zoomDeCerca(ancho, k));
  salida.push(rasgo({ ...comun, remate: 'agua', z }, 'Polygon', [cerrado([...izquierda, ...[...derecha].reverse()])]),
    rasgo({ ...comun, remate: 'orilla', z }, 'MultiLineString', [izquierda, derecha]));
  return salida;
}

/**
 * Las desembocaduras de unos ríos en el agua de un momento.
 *
 * @param {{puntos, ancho, k, clase, zmin, id, atado}[]} lineas  los ríos que se ven, en curva; `atado` ([al empezar, al
 *   acabar]): si ahí llega a la mitad de otro río
 * @param {Agua} agua
 * @param {(p: number[]) => boolean} cortado  si un final está en el borde de una zona de geografía (ahí el río sigue)
 * @returns {object[]}  rasgos con `remate`: tramo (los escalones, de lejos), y agua y orilla (el embudo, de cerca)
 */
export function bocas(lineas, agua, cortado = () => false) {
  // Los finales en los que no sigue nadie (salvo el mismo río otra vez): los demás son uniones de tramos o confluencias.
  const nudos = new Map();
  for (const { puntos } of lineas) {
    for (const [p, q] of [[puntos[0], puntos[1]], [puntos[puntos.length - 1], puntos[puntos.length - 2]]]) {
      const v = vector(p, q), l = Math.hypot(...v) || 1, clave = claveDe(p);
      if (!nudos.has(clave)) nudos.set(clave, []);
      nudos.get(clave).push(v.map(x => x / l));
    }
  }
  const suelto = p => { const [v, ...otros] = nudos.get(claveDe(p)); return otros.every(w => v[0] * w[0] + v[1] * w[1] > 0.9); };

  const candidatas = [], margen = HASTA_EL_AGUA / GRADO;
  for (const { puntos, atado, ...rio } of lineas) {
    const [x0, y0, x1, y1] = cajaDe([puntos]), ancha = margen / Math.max(0.05, Math.cos(Math.max(Math.abs(y0), Math.abs(y1)) * RAD));
    const suya = agua.en([x0 - ancha, y0 - margen, x1 + ancha, y1 + margen]);
    if (!suya.capas.length) continue;
    const trozos = porTierra(puntos, suya);
    trozos.forEach((trozo, n) => [0, 1].forEach(lado => {
      // Cada extremo del trozo: el río, mirando desde ahí aguas arriba.
      const arriba = lado ? [...trozo.puntos].reverse() : trozo.puntos, [p] = arriba;
      if (trozo.moja[lado]) { candidatas.push({ ...rio, arriba, abajo: trozo.agua[lado], hueco: 0 }); return; }
      // Donde acaba la línea y no sigue nadie, puede ser que solo le falte un poco para llegar.
      if (n !== (lado ? trozos.length - 1 : 0) || atado[lado] || !suelto(p) || cortado(p)) return;
      const cerca = suya.cerca(p, HASTA_EL_AGUA);
      if (cerca) candidatas.push({ ...rio, arriba: cerca.km > 0.01 ? [cerca.punto, ...arriba] : arriba, abajo: null, hueco: cerca.km });
    }));
  }

  // El mismo río puede venir varias veces (entero, y otra vez por anchuras): una sola boca, con el trozo más largo y la mayor anchura.
  const elegidas = [], porSitio = new Map(), sitio = (p, i = 0, j = 0) => `${Math.round(p[0] * 200) + i},${Math.round(p[1] * 200) + j}`;
  for (const c of candidatas) c.largo = c.arriba.reduce((s, q, i) => (i ? s + kmEntre(c.arriba[i - 1], q) : 0), 0);
  for (const c of candidatas.sort((x, y) => y.largo - x.largo)) {
    const [p] = c.arriba, vecinas = [-1, 0, 1].flatMap(i => [-1, 0, 1].flatMap(j => porSitio.get(sitio(p, i, j)) || []));
    const otra = vecinas.find(o => kmEntre(o.arriba[0], p) < Math.max(0.1, o.ancho / 2000));
    if (otra) { Object.assign(otra, { ancho: Math.max(otra.ancho, c.ancho), zmin: Math.min(otra.zmin, c.zmin) }); continue; }
    elegidas.push(c);
    porSitio.set(sitio(p), [...(porSitio.get(sitio(p)) || []), c]);
  }
  return elegidas.filter(c => c.largo > 0.5 && c.largo > (3 * c.ancho) / 1000).flatMap(c => boca(c, agua));
}
