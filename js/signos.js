/**
 * Los signos pequeños del mapa, como los de los atlas antiguos: árboles, matas,
 * dunas, juncos… Dónde caen, cómo van apareciendo al acercarse y cómo se
 * dibujan. Los usan las texturas de los biomas (texturas.js) y los pantanos
 * (pantanos.js).
 *
 * Son puntos de una capa de símbolos de MapLibre, no imágenes: se ven nítidos
 * a cualquier zoom y siempre del mismo tamaño en la pantalla. Cada punto está
 * fijo en el mundo, en una rejilla en niveles: el nivel n parte el mundo (en la
 * proyección de Mercator) en 2ⁿ × 2ⁿ cuadros con un punto cada uno, en un sitio
 * al azar (pero siempre el mismo) dentro del cuadro; uno de los cuatro cuadros
 * de cada cuadro del nivel anterior hereda su punto. Así, al acercarse, los
 * puntos que ya se veían se quedan y entre ellos aparecen otros, poco a poco, y
 * en la pantalla siempre hay más o menos los mismos.
 */

import { azar, mercX, mercY } from './rejilla.js';

/** Margen alrededor de la vista en el que también se ponen puntos (en partes del ancho y del alto). */
const MARGEN = 0.25;
/** El nivel n se ve entero desde el zoom n - nivelEntero(separación). */
const nivelEntero = separacion => Math.log2(512 / separacion);

/**
 * Los puntos de la rejilla que caen en la vista del mapa, con un margen.
 * @param {number} separacion  la que tienen en la pantalla, en píxeles, cuando un nivel acaba de aparecer entero;
 *   mientras aparece el siguiente, baja hasta la mitad
 * @param {(p: {n, i, j, x, y}, vuelta: number) => void} cada  recibe cada punto: el nivel en que aparece, su cuadro
 *   (para sus números al azar) y su sitio en Mercator (de 0 a 1); `vuelta`, cuántas vueltas al mundo hay que sumarle a x
 */
export function puntosEnVista(map, separacion, cada) {
  const zoom = map.getZoom(), limites = map.getBounds();
  let [x0, x1] = [mercX(limites.getWest()), mercX(limites.getEast())];
  let [y0, y1] = [mercY(limites.getNorth()), mercY(limites.getSouth())];
  if (x1 < x0) x1 += 1;
  const [mx, my] = [(x1 - x0) * MARGEN, (y1 - y0) * MARGEN];
  x0 -= mx; x1 += mx; y0 = Math.max(0, y0 - my); y1 = Math.min(1, y1 + my);
  if (x1 - x0 > 1) { x0 = 0; x1 = 1; }

  // El nivel más fino que se ve (el que va apareciendo) y sus cuadros en la caja.
  const nivel = Math.min(24, Math.floor(zoom + nivelEntero(separacion)) + 1);
  const N = 2 ** nivel;
  const memoria = new Map();
  const puntoDe = (n, i, j) => {
    const clave = n * 1e14 + i * 1e7 + j;
    let p = memoria.get(clave);
    if (p) return p;
    const lado = 2 ** n;
    if (n === 0) p = { n, i, j, x: 0.15 + 0.7 * azar(0, 0, 0, 1), y: 0.15 + 0.7 * azar(0, 0, 0, 2) };
    else {
      const padre = puntoDe(n - 1, i >> 1, j >> 1);
      const dentro = padre.x >= i / lado && padre.x < (i + 1) / lado && padre.y >= j / lado && padre.y < (j + 1) / lado;
      p = dentro ? padre : { n, i, j, x: (i + 0.15 + 0.7 * azar(n, i, j, 1)) / lado, y: (j + 0.15 + 0.7 * azar(n, i, j, 2)) / lado };
    }
    memoria.set(clave, p);
    return p;
  };
  const [i0, i1] = [Math.floor(x0 * N), Math.ceil(x1 * N)];
  const [j0, j1] = [Math.max(0, Math.floor(y0 * N)), Math.min(N, Math.ceil(y1 * N))];
  for (let j = j0; j < j1; j++) {
    for (let ii = i0; ii < i1; ii++) {
      const vuelta = Math.floor(ii / N);
      const i = ii - vuelta * N;
      const p = puntoDe(nivel, i, j);
      // Cada punto sale una vez: en el cuadro del nivel fino que lo contiene.
      if (Math.floor(p.x * N) === i && Math.floor(p.y * N) === j) cada(p, vuelta);
    }
  }
}

/**
 * La opacidad de los signos, como expresión de MapLibre: van apareciendo entre
 * los zooms `desde` y `hasta`, cada nivel (la propiedad n) entre el zoom en que
 * empieza a verse y el siguiente, y cada uno solo en sus años (d, h) según el
 * año del deslizador.
 */
export function opacidadDeSignos(separacion, desde, hasta, opacidad) {
  const C = nivelEntero(separacion);
  const enSusAnios = ['case', ['all', ['>=', ['global-state', 'anio'], ['get', 'd']], ['<', ['global-state', 'anio'], ['get', 'h']]], 1, 0];
  const tramos = [];
  for (let m = 0; m <= 26; m++) {
    const z = m - C;
    if (z < 0 || z > 24) continue;
    const fundido = Math.max(0, Math.min(1, (z - desde) / (hasta - desde)));
    tramos.push(z, fundido === 0 ? 0 : ['*', opacidad * fundido, ['case', ['<=', ['get', 'n'], m], 1, 0], enSusAnios]);
  }
  return ['interpolate', ['linear'], ['zoom'], ...tramos];
}

/** Mezcla de dos colores #rrggbb: `a` del primero. */
function mezclar(color, otro, a) {
  const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  const [x, y] = [rgb(color), rgb(otro)];
  return `rgb(${x.map((v, i) => Math.round(v * a + y[i] * (1 - a))).join(',')})`;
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
