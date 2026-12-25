/**
 * Los signos pequeños del mapa, como los de los atlas antiguos: árboles, matas,
 * dunas, juncos… Dónde caen, a qué zooms aparecen y cómo se dibujan. Los usan
 * las texturas de los biomas (texturas.js), los oasis y los pantanos (terreno.js).
 *
 * Cada signo está fijo en el mundo, en una rejilla en niveles: el nivel n parte
 * el mundo (en la proyección de Mercator) en 2ⁿ × 2ⁿ cuadros con un punto cada
 * uno, en un sitio al azar (pero siempre el mismo) dentro del cuadro; uno de
 * los cuatro cuadros de cada cuadro del nivel anterior hereda su punto. Así, al
 * acercarse, los puntos que ya se veían se quedan y entre ellos aparecen
 * otros, poco a poco, y en la pantalla siempre hay más o menos los mismos.
 *
 * Qué signo lleva cada punto se calcula por teselas, en otro hilo
 * (signos-teselas.js), y se pintan en una capa propia de la tarjeta gráfica
 * (signos-capa.js), siempre del mismo tamaño en la pantalla.
 */

import { mezclar } from './colores.js';
import { azar } from './rejilla.js';

/**
 * Las clases de signos. `separacion`: la que tienen en la pantalla, en
 * píxeles, cuando un nivel acaba de aparecer entero (mientras aparece el
 * siguiente, baja hasta la mitad); van apareciendo entre los zooms `desde` y
 * `hasta`, con esa `opacidad`; `sitio`: píxeles libres que piden a los lados
 * dentro de su área; `tamanos`: su tamaño (1: 20 × 16 píxeles). La separación,
 * el sitio y el tamaño pueden ir por zooms ([zoom, valor], ver enZoom): un oasis
 * es pequeño, y de lejos las palmeras van más juntas para que quepan unas cuantas.
 */
export const CLASES = {
  texturas: { separacion: 34, desde: 4.4, hasta: 5.8, opacidad: 0.75, sitio: 6, tamanos: [[5, 0.9], [9, 1.1], [13, 1.25]] },
  oasis: { separacion: [[5, 12], [6.5, 14], [8, 20], [10, 30]], desde: 4.6, hasta: 5.6, opacidad: 0.9, sitio: [[5, 2], [8, 6]], tamanos: [[5, 0.5], [6.5, 0.62], [8, 0.85], [10, 1], [13, 1.3]] },
  pantano: { separacion: 28, desde: 5.2, hasta: 6.4, opacidad: 0.85, sitio: 7, tamanos: [[5, 0.8], [9, 1], [13, 1.2]] },
};

/** Lo que vale en un zoom algo que va por zooms: tramos rectos [[zoom, valor], …], o un número, si es siempre el mismo. */
export function enZoom(tramos, zoom) {
  if (typeof tramos === 'number') return tramos;
  const k = tramos.findIndex(([z]) => z > zoom);
  if (k === 0) return tramos[0][1];
  if (k < 0) return tramos[tramos.length - 1][1];
  const [[a, va], [b, vb]] = [tramos[k - 1], tramos[k]];
  return va + (vb - va) * (zoom - a) / (b - a);
}

/** Cuántos niveles por encima del zoom se ven enteros: con ese zoom, hasta el nivel zoom + nivelEntero, y el siguiente está apareciendo. */
export const nivelEntero = (separacion, zoom) => Math.log2(512 / enZoom(separacion, zoom));
const NIVEL_MAXIMO = 24;

/** El punto propio de un cuadro: el nivel en que aparece, su cuadro (para sus números al azar) y su sitio en Mercator (de 0 a 1). */
const puntoDe = (n, i, j) => ({ n, i, j, x: (i + 0.15 + 0.7 * azar(n, i, j, 1)) / 2 ** n, y: (j + 0.15 + 0.7 * azar(n, i, j, 2)) / 2 ** n });

/**
 * Los puntos de la rejilla que caen en una tesela, hasta el nivel más fino que
 * se llega a ver con ella (de su zoom al siguiente).
 * @param {number[]} [caja]  [x0, y0, x1, y1] en Mercator: solo los que pueden caer en ella
 * @param {(p: {n, i, j, x, y}) => void} cada
 */
export function puntosDeTesela(z, x, y, separacion, caja, cada) {
  const fino = Math.min(NIVEL_MAXIMO, z + 2 + Math.floor(nivelEntero(separacion, z + 1)));
  const lado = 2 ** z;
  const [x0, y0, x1, y1] = [Math.max(x / lado, caja?.[0] ?? 0), Math.max(y / lado, caja?.[1] ?? 0), Math.min((x + 1) / lado, caja?.[2] ?? 1), Math.min((y + 1) / lado, caja?.[3] ?? 1)];
  if (x0 >= x1 || y0 >= y1) return;
  const bajar = (n, i, j, p) => {
    if (n === fino) { cada(p); return; }
    const cuadros = 2 ** (n + 1);
    for (let k = 0; k < 4; k++) {
      const a = 2 * i + (k & 1), b = 2 * j + (k >> 1);
      const [ax, ay, bx, by] = [a / cuadros, b / cuadros, (a + 1) / cuadros, (b + 1) / cuadros];
      if (bx <= x0 || ax >= x1 || by <= y0 || ay >= y1) continue;
      const hereda = p.x >= ax && p.x < bx && p.y >= ay && p.y < by;
      bajar(n + 1, a, b, hereda ? p : puntoDe(n + 1, a, b));
    }
  };
  bajar(0, 0, 0, puntoDe(0, 0, 0));
}

/**
 * Un signo de 20 × 16 píxeles (dibujado al doble, para las pantallas densas),
 * como ImageData. `color` es el de su bioma; el trazo lleva de él la parte
 * `claro` y lo demás es tinta.
 */
export function dibujarSigno(textura, variante, color, claro = 0.3) {
  const [ancho, alto] = [40, 32];
  const canvas = document.createElement('canvas');
  canvas.width = ancho;
  canvas.height = alto;
  const c = canvas.getContext('2d');
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.translate(4, 0); // los signos se dibujan en un cuadro de 32 × 32, centrado
  const relleno = mezclar(color, TINTA, 0.62);
  const trazo = mezclar(color, TINTA, claro);
  SIGNOS[textura]?.(c, variante, relleno, trazo);
  return c.getImageData(0, 0, ancho, alto);
}

/** El color con el que se oscurecen los de los biomas para los signos, y el del agua de los que la llevan. */
const TINTA = '#2f2a1f', AGUA = '#5b91a6';

// ── Los signos ──────────────────────────────────────────────────────────────
// Como los de los atlas antiguos: árboles, matas y dunas pequeños. Cada uno se
// dibuja en un cuadro de 32 × 32 (16 × 16 en la pantalla; los grupos de
// árboles salen un poco por los lados), con el pie hacia abajo; c es el
// contexto 2D, v la variante.

const circulo = (c, x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, 2 * Math.PI); };
const linea = (c, puntos) => { c.beginPath(); c.moveTo(...puntos[0]); for (const p of puntos.slice(1)) c.lineTo(...p); };
const tronco = (c, trazo, x, y0, y1, ancho = 2) => { c.strokeStyle = trazo; c.lineWidth = ancho; linea(c, [[x, y0], [x, y1]]); c.stroke(); };
const copa = (c, relleno, trazo, x, y, r) => { circulo(c, x, y, r); c.fillStyle = relleno; c.fill(); c.strokeStyle = trazo; c.lineWidth = 1.5; c.stroke(); };
const mata = (c, trazo, x, y, alto, abierta, n, ancho = 1.6) => {
  c.strokeStyle = trazo; c.lineWidth = ancho;
  for (let k = 0; k < n; k++) {
    const a = (k / (n - 1) - 0.5) * abierta;
    linea(c, [[x, y], [x + Math.sin(a) * alto, y - Math.cos(a) * alto]]);
    c.stroke();
  }
};

const SIGNOS = {
  selva(c, v, relleno, trazo) {
    if (v === 0) {
      tronco(c, trazo, 16, 19, 26);
      copa(c, relleno, trazo, 11, 15, 5.5); copa(c, relleno, trazo, 21, 15, 5.5); copa(c, relleno, trazo, 16, 10, 6);
    } else if (v === 1) {
      tronco(c, trazo, 11, 18, 25); tronco(c, trazo, 21, 20, 27);
      copa(c, relleno, trazo, 11, 13, 6); copa(c, relleno, trazo, 21, 15, 6);
    } else {
      for (const [x, y] of [[4, 15], [16, 11], [28, 15]]) { tronco(c, trazo, x, y + 4, y + 11); copa(c, relleno, trazo, x, y, 5); }
    }
  },
  'bosque-tropical-seco'(c, v, relleno, trazo) {
    if (v === 0) { tronco(c, trazo, 16, 16, 25); copa(c, relleno, trazo, 16, 12, 5.5); }
    else if (v === 1) {
      tronco(c, trazo, 16, 15, 25);
      c.beginPath(); c.ellipse(16, 13, 8, 4.5, 0, Math.PI, 2 * Math.PI); c.closePath();
      c.fillStyle = relleno; c.fill(); c.strokeStyle = trazo; c.lineWidth = 1.5; c.stroke();
    } else {
      for (const [x, y] of [[8, 12], [24, 15]]) { tronco(c, trazo, x, y + 4, y + 12); copa(c, relleno, trazo, x, y, 5); }
    }
  },
  'bosque-templado'(c, v, relleno, trazo) {
    const oval = (x, y, rx, ry) => { c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI); c.fillStyle = relleno; c.fill(); c.strokeStyle = trazo; c.lineWidth = 1.5; c.stroke(); };
    if (v === 0) { tronco(c, trazo, 16, 17, 26); copa(c, relleno, trazo, 16, 11.5, 6.5); }
    else if (v === 1) { tronco(c, trazo, 16, 17, 26); oval(16, 11.5, 5, 7.5); }
    else {
      tronco(c, trazo, 7, 15, 23); copa(c, relleno, trazo, 7, 10, 5.5);
      tronco(c, trazo, 24, 18, 27); oval(24, 13, 4.5, 6.5);
    }
  },
  taiga(c, v, relleno, trazo) {
    const cono = (x, arriba, abajo, medio) => {
      tronco(c, trazo, x, abajo, abajo + 4);
      c.beginPath(); c.moveTo(x, arriba); c.lineTo(x + medio, abajo); c.lineTo(x - medio, abajo); c.closePath();
      c.fillStyle = relleno; c.fill(); c.strokeStyle = trazo; c.lineWidth = 1.4; c.stroke();
    };
    if (v === 0) cono(16, 4, 22, 7);
    else if (v === 1) {
      tronco(c, trazo, 16, 21, 26);
      c.beginPath();
      c.moveTo(16, 3); c.lineTo(20.5, 12); c.lineTo(18.5, 12); c.lineTo(22.5, 22); c.lineTo(9.5, 22); c.lineTo(13.5, 12); c.lineTo(11.5, 12);
      c.closePath();
      c.fillStyle = relleno; c.fill(); c.strokeStyle = trazo; c.lineWidth = 1.4; c.stroke();
    } else { cono(7, 7, 21, 5.5); cono(24, 3, 22, 6.5); }
  },
  sabana(c, v, relleno, trazo) {
    if (v === 0) {
      // Una acacia: copa ancha y plana, tronco que se abre en dos.
      c.strokeStyle = trazo; c.lineWidth = 1.5;
      linea(c, [[16, 27], [16, 18], [11, 13]]); c.stroke(); linea(c, [[16, 18], [21, 13]]); c.stroke();
      c.beginPath(); c.moveTo(3, 13); c.quadraticCurveTo(16, 4, 29, 13); c.closePath();
      c.fillStyle = relleno; c.fill(); c.lineWidth = 1.4; c.stroke();
    } else if (v === 1) mata(c, trazo, 16, 26, 12, 1.4, 4);
    else if (v === 2) { mata(c, trazo, 10, 26, 9, 1.2, 3); mata(c, trazo, 22, 25, 8, 1.2, 3); }
    else { tronco(c, trazo, 16, 18, 26); copa(c, relleno, trazo, 16, 13.5, 5); }
  },
  matorral(c, v, relleno, trazo) {
    const arbusto = (x, y, r) => {
      c.beginPath(); c.arc(x, y, r, Math.PI, 2 * Math.PI); c.closePath();
      c.fillStyle = relleno; c.fill(); c.strokeStyle = trazo; c.lineWidth = 1.4; c.stroke();
    };
    if (v === 0) { arbusto(11, 23, 4.5); arbusto(20, 23, 5); }
    else { arbusto(15, 23, 4.5); circulo(c, 23, 22, 1.4); c.fillStyle = trazo; c.fill(); }
  },
  estepa(c, v, relleno, trazo) {
    if (v === 0) mata(c, trazo, 16, 26, 13, 1.5, 5);
    else { mata(c, trazo, 11, 26, 10, 1.3, 3); mata(c, trazo, 21, 25, 11, 1.3, 4); }
  },
  desierto(c, v, relleno, trazo) {
    c.strokeStyle = trazo; c.fillStyle = trazo;
    if (v === 0) {
      c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(5, 21); c.quadraticCurveTo(13, 11, 20, 16); c.quadraticCurveTo(24, 19, 27, 21); c.stroke();
      c.beginPath(); c.moveTo(12, 21); c.quadraticCurveTo(16, 17.5, 20, 18.5); c.stroke();
    } else if (v === 1) { for (const [x, y] of [[10, 14], [19, 11], [15, 21], [24, 19]]) { circulo(c, x, y, 1.3); c.fill(); } }
    else { for (const [x, y] of [[12, 18], [21, 15]]) { circulo(c, x, y, 1.3); c.fill(); } }
  },
  'estepa-tundra'(c, v, relleno, trazo) {
    if (v === 0) { mata(c, trazo, 14, 26, 10, 1.2, 3, 1.3); circulo(c, 22, 23, 1.2); c.fillStyle = trazo; c.fill(); }
    else { circulo(c, 11, 20, 1.2); circulo(c, 20, 23, 1.2); c.fillStyle = trazo; c.fill(); }
  },
  tundra(c, v, relleno, trazo) {
    // Musgo y líquenes: matas redondas muy bajas (no la raya con palitos, que en los mapas es un pantano).
    c.strokeStyle = trazo; c.lineWidth = 1.4;
    if (v === 0) { for (const [x, y] of [[11, 21], [20, 23]]) { circulo(c, x, y, 2.6); c.stroke(); } }
    else { circulo(c, 14, 22, 2.6); c.stroke(); circulo(c, 22, 20, 1.2); c.fillStyle = trazo; c.fill(); }
  },
  oasis(c, v, relleno, trazo) {
    // Palmeras datileras (el tronco, algo curvo, y las hojas que caen a los lados), solas, de dos en dos o junto a una charca; y un huerto.
    const palmera = (x, pie, alto, inclinada, hoja) => {
      const [cx, cy] = [x + inclinada, pie - alto];
      c.strokeStyle = trazo; c.lineWidth = 1.9;
      c.beginPath(); c.moveTo(x, pie); c.quadraticCurveTo(x + inclinada * 0.1, pie - alto * 0.6, cx, cy); c.stroke();
      c.lineWidth = 1.7;
      for (const [dx, sube, cae] of [[-1, 0.2, 0.75], [-0.95, 0.62, 0.12], [-0.5, 0.95, -0.42], [0.5, 0.95, -0.42], [0.95, 0.62, 0.12], [1, 0.2, 0.75]]) {
        c.beginPath(); c.moveTo(cx, cy); c.quadraticCurveTo(cx + dx * hoja * 0.55, cy - sube * hoja * 0.8, cx + dx * hoja, cy + cae * hoja * 0.62); c.stroke();
      }
    };
    if (v === 0) palmera(16, 28, 17, 1.5, 9);
    else if (v === 1) { palmera(9, 28, 13, -1.5, 7.5); palmera(21, 28, 18, 2, 8.5); }
    else if (v === 2) palmera(17, 28, 15, -2, 8.5);
    else if (v === 3) {
      c.fillStyle = AGUA; c.beginPath(); c.ellipse(21, 25.5, 7.5, 2.8, 0, 0, 2 * Math.PI); c.fill();
      palmera(10, 27, 16, 1, 8.5);
    } else { for (const [x, y] of [[8, 20], [17, 18.5], [26, 17], [6, 28], [15, 26.5], [24, 25]]) mata(c, trazo, x, y, 6, 1.3, 3, 1.3); }
  },
  marisma(c, v, relleno, trazo) {
    // Matas de juncos con el pie en el agua, que va en rayas azules.
    const agua = rayas => {
      c.strokeStyle = AGUA; c.lineWidth = 1.7;
      for (const [x, y, largo] of rayas) { linea(c, [[x, y], [x + largo, y]]); c.stroke(); }
    };
    if (v === 0) { agua([[4, 26, 9], [19, 26, 9], [10, 30, 11]]); mata(c, trazo, 16, 26, 17, 1.1, 5, 1.7); }
    else if (v === 1) { agua([[2, 24, 7], [14, 24, 5], [16, 29, 12]]); mata(c, trazo, 11, 24, 12, 1.1, 4, 1.6); mata(c, trazo, 23, 28, 13, 1.1, 4, 1.6); }
    else if (v === 2) { agua([[5, 18, 10], [19, 18, 7], [9, 23, 14]]); }
    else {
      // Espadañas.
      agua([[4, 27, 7], [22, 27, 7]]);
      c.strokeStyle = trazo; c.lineWidth = 1.6;
      for (const [x, alto] of [[12, 13], [17, 19], [22, 14]]) {
        linea(c, [[x, 27], [x, 27 - alto]]); c.stroke();
        c.beginPath(); c.ellipse(x, 28 - alto, 1.7, 3.4, 0, 0, 2 * Math.PI); c.fillStyle = trazo; c.fill();
      }
    }
  },
  juncos(c, v, relleno, trazo) {
    // La vega que se inunda: papiros (un tallo con su abanico), espadañas y un poco de agua.
    c.strokeStyle = trazo; c.lineWidth = 1.5;
    if (v === 0) {
      for (const [x, alto, inclinado] of [[10, 15, -2], [17, 19, 0.5], [23, 14, 2.5]]) {
        linea(c, [[x, 26], [x + inclinado, 26 - alto]]); c.stroke();
        mata(c, trazo, x + inclinado, 27 - alto, 6, 2.5, 5, 1.2);
      }
    } else if (v === 1) {
      for (const [x, alto] of [[11, 14], [17, 18], [22, 12]]) {
        linea(c, [[x, 26], [x, 26 - alto]]); c.stroke();
        c.beginPath(); c.ellipse(x, 28 - alto, 1.7, 3.6, 0, 0, 2 * Math.PI); c.fillStyle = trazo; c.fill();
      }
      linea(c, [[14, 26], [9, 17]]); c.stroke(); linea(c, [[19, 26], [26, 17]]); c.stroke();
    } else {
      const ola = (x, y) => { c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + 2.5, y - 3, x + 5, y); c.quadraticCurveTo(x + 7.5, y + 3, x + 10, y); c.stroke(); };
      c.lineWidth = 1.4; ola(5, 23); ola(16, 26);
      mata(c, trazo, 18, 21, 9, 1.2, 3, 1.4);
    }
  },
};
