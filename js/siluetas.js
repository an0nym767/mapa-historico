/**
 * Siluetas: formas pintadas de un color y desenfocadas, para lo que no acaba
 * en una línea. De aquí salen las imágenes de las manchas difusas de los
 * elementos y su franja de cerca (manchas.js), y las de las áreas de bioma y
 * los oasis y los pantanos de borde difuminado (suaves.js).
 *
 * El desenfoque se hace aquí, con tres medias seguidas (casi una campana de
 * Gauss), y no con el filtro del canvas, que no todos los navegadores aplican
 * (Firefox para Android no lo hacía). Y como el resultado es suave, basta con
 * unos píxeles por cada «difuminado»: una imagen pequeña se amplía sin que se
 * note, se pinta en nada y apenas ocupa memoria en la tarjeta gráfica.
 *
 * Lo que aun así tarda (las áreas grandes de borde fino) y lo que se pide
 * mientras se mueve el mapa (las teselas de la franja) lo pinta otro hilo:
 * siluetas-hilo.js, con `pedir`.
 */

import { canalesDe } from './colores.js';
import { Hilo } from './hilo.js';
import { latDe } from './rejilla.js';

const RAD = Math.PI / 180;
const GRADO = 111.32;       // km de un grado de latitud
const LADO = 2048;          // lado mayor de una imagen, en píxeles
const POR_SIGMA = 2.5;      // píxeles por cada «difuminado»: de sobra para algo suave, también al ampliarlo

const mercator = lat => Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, lat)) * RAD / 2));
export const poligonosDe = ({ type, coordinates }) => (type === 'Polygon' ? [coordinates] : type === 'MultiPolygon' ? coordinates : []);

/** Un lienzo para pintar, también donde no hay página (en otro hilo). */
const lienzoDe = (ancho, alto) => (typeof document === 'undefined' ? new OffscreenCanvas(ancho, alto) : Object.assign(document.createElement('canvas'), { width: ancho, height: alto }));

/** La caja [oeste, sur, este, norte] de la imagen de un área: la suya y sitio para el difuminado. */
function cajaDe(geometria, km) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [exterior] of poligonosDe(geometria)) for (const [x, y] of exterior) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const margen = 3 * km / GRADO, k = Math.max(0.05, Math.cos((y0 + y1) / 2 * RAD));
  return [x0 - margen / k, Math.max(-85, y0 - margen), x1 + margen / k, Math.min(85, y1 + margen)];
}

/** ¿Puede ser una imagen? (Una que cruza el antimeridiano, o que da media vuelta al mundo, no.) */
export function sePuede(geometria, km) {
  const [x0, y0, x1, y1] = cajaDe(geometria, km);
  return km > 0 && x0 >= -180 && x1 <= 180 && x1 - x0 <= 180 && y1 > y0;
}

/** Desenfoca una capa de valores (un Uint16Array, que puede quedar cambiado) con tres medias seguidas en cada dirección. */
export function desenfocarCapa(valores, ancho, alto, sigma) {
  // Los radios de las tres medias que juntas hacen una campana de esa desviación típica.
  const w = Math.sqrt(4 * sigma * sigma + 1);
  const bajo = Math.max(1, Math.floor(w) - (Math.floor(w) % 2 ? 0 : 1));
  const m = Math.round((12 * sigma * sigma - 3 * bajo * bajo - 12 * bajo - 9) / (-4 * bajo - 4));
  const radios = [0, 1, 2].map(k => ((k < m ? bajo : bajo + 2) - 1) / 2);
  let a = valores, b = new Uint16Array(ancho * alto);
  const columnas = new Float64Array(ancho);
  for (const r of radios) {
    if (r < 1) continue;
    const n = 2 * r + 1;
    // De lado a lado; fuera de la imagen no hay nada (tiene margen).
    for (let y = 0; y < alto; y++) {
      const fila = y * ancho;
      let suma = 0;
      for (let x = 0; x < Math.min(r, ancho); x++) suma += a[fila + x];
      for (let x = 0; x < ancho; x++) {
        if (x + r < ancho) suma += a[fila + x + r];
        if (x - r - 1 >= 0) suma -= a[fila + x - r - 1];
        b[fila + x] = suma / n;
      }
    }
    [a, b] = [b, a];
    // De arriba abajo, con todas las columnas a la vez (por filas, como está la memoria).
    columnas.fill(0);
    for (let y = 0; y < Math.min(r, alto); y++) for (let x = 0; x < ancho; x++) columnas[x] += a[y * ancho + x];
    for (let y = 0; y < alto; y++) {
      const entra = (y + r) * ancho, sale = (y - r - 1) * ancho, fila = y * ancho;
      const [hayEntra, haySale] = [y + r < alto, y - r - 1 >= 0];
      for (let x = 0; x < ancho; x++) {
        if (hayEntra) columnas[x] += a[entra + x];
        if (haySale) columnas[x] -= a[sale + x];
        b[fila + x] = columnas[x] / n;
      }
    }
    [a, b] = [b, a];
  }
  return a;
}

/** Desenfoca lo que hay pintado en un lienzo y devuelve sus valores (la opacidad, de 0 a 65 280). */
function desenfocar(ctx, ancho, alto, sigma) {
  const { data } = ctx.getImageData(0, 0, ancho, alto);
  const alfa = new Uint16Array(ancho * alto);
  for (let i = 0; i < alfa.length; i++) alfa[i] = data[4 * i + 3] * 256;
  return desenfocarCapa(alfa, ancho, alto, sigma);
}

/**
 * La imagen de un área: {lienzo, coordenadas} para una fuente «image» de
 * MapLibre, en la proyección de Mercator. El color es siempre el mismo; lo que
 * se difumina es su opacidad.
 * @param {object} geometria  Polygon o MultiPolygon
 * @param {string} color  #rrggbb
 * @param {number} km  cuánto se difumina su borde (la desviación típica de la campana)
 * @param {number} [trazo]  si se da, se pinta solo su contorno, así de ancho (km) y la mitad de desenfocado
 */
export function pintarSilueta(geometria, color, km, trazo = 0) {
  const [x0, y0, x1, y1] = cajaDe(geometria, km), sigma = trazo ? km / 2 : km;
  const [arriba, abajo] = [mercator(y1), mercator(y0)];
  const c = Math.cos((y0 + y1) / 2 * RAD);
  const [anchoKm, altoKm] = [(x1 - x0) * GRADO * c, (arriba - abajo) / RAD * GRADO * c];
  const escala = Math.min(POR_SIGMA / sigma, LADO / Math.max(anchoKm, altoKm)); // píxeles por km
  const [w, h] = [anchoKm, altoKm].map(l => Math.max(8, Math.round(l * escala)));
  const lienzo = lienzoDe(w, h), ctx = lienzo.getContext('2d', { willReadFrequently: true });
  ctx.beginPath();
  for (const poligono of poligonosDe(geometria)) {
    for (const anillo of poligono) {
      anillo.forEach(([lon, lat], i) => ctx[i ? 'lineTo' : 'moveTo']((lon - x0) / (x1 - x0) * w, (arriba - mercator(lat)) / (arriba - abajo) * h));
      ctx.closePath();
    }
  }
  if (trazo) { ctx.lineJoin = 'round'; ctx.lineWidth = trazo * escala; ctx.stroke(); } else ctx.fill('evenodd');
  const suave = desenfocar(ctx, w, h, sigma * escala);
  const imagen = ctx.createImageData(w, h), [r, g, b] = canalesDe(color);
  for (let i = 0; i < suave.length; i++) {
    imagen.data[4 * i] = r; imagen.data[4 * i + 1] = g; imagen.data[4 * i + 2] = b;
    imagen.data[4 * i + 3] = Math.round(suave[i] / 256);
  }
  ctx.putImageData(imagen, 0, 0);
  return { lienzo, coordenadas: [[x0, y1], [x1, y1], [x1, y0], [x0, y0]] };
}

/** La franja de una mancha vista de cerca: lo que mide, y las teselas (píxeles de cada una y lo que mide su lado en la pantalla). */
const ANCHO_FRANJA = 1.2;   // veces su difuminado…
const PIXELES_FRANJA = 80;  // …y, como mucho, estos en la pantalla
const TESELA = 256;
export const LADO_TESELA = 512;

/**
 * Una tesela de la franja de una mancha: por dentro de su borde, dos trazos,
 * uno estrecho y otro ancho y más tenue, recortados por la propia forma y
 * desenfocados. Así es más intensa en el borde y se apaga hacia dentro, como
 * los bordes teñidos de los atlas. Devuelve sus píxeles (un ImageData), o null
 * si ahí no hay nada.
 * @param {{poligonos: number[][][][], color: string, km: number}} mancha  los polígonos, en Mercator (el mundo de 0 a 1)
 */
export function teselaFranja({ poligonos, color, km }, z, x, y) {
  const n = 2 ** z, escala = TESELA / LADO_TESELA;
  const kmPorPixel = 40075.017 * Math.cos(latDe((y + 0.5) / n) * RAD) / (LADO_TESELA * n);
  const ancho = Math.min(ANCHO_FRANJA * km / kmPorPixel, PIXELES_FRANJA) * escala;
  const suave = 0.28 * ancho;
  const margen = Math.ceil(ancho + 3 * suave);
  // Un borde que no pasa por la tesela ni por su margen no la pinta: casi todas las del interior de una mancha grande.
  const m = margen / TESELA;
  const pasa = ([ax, ay], [bx, by]) => Math.max(ax, bx) * n >= x - m && Math.min(ax, bx) * n <= x + 1 + m && Math.max(ay, by) * n >= y - m && Math.min(ay, by) * n <= y + 1 + m;
  if (!poligonos.some(p => p.some(anillo => anillo.some((b, i) => i && pasa(anillo[i - 1], b))))) return null;

  const lado = TESELA + 2 * margen;
  const ctx = lienzoDe(lado, lado).getContext('2d', { willReadFrequently: true });
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (const poligono of poligonos) {
    for (const anillo of poligono) {
      anillo.forEach(([a, b], i) => ctx[i ? 'lineTo' : 'moveTo']((a * n - x) * TESELA + margen, (b * n - y) * TESELA + margen));
      ctx.closePath();
    }
  }
  for (const [parte, alfa] of [[1, 0.45], [0.5, 1]]) {
    ctx.globalAlpha = alfa;
    ctx.lineWidth = 2 * ancho * parte;
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fill('evenodd');
  const capa = desenfocar(ctx, lado, lado, suave);
  const imagen = new ImageData(TESELA, TESELA), [r, g, b] = canalesDe(color);
  for (let j = 0; j < TESELA; j++) {
    for (let i = 0; i < TESELA; i++) {
      const k = 4 * (j * TESELA + i);
      imagen.data[k] = r; imagen.data[k + 1] = g; imagen.data[k + 2] = b;
      imagen.data[k + 3] = Math.round(capa[(j + margen) * lado + i + margen] / 256);
    }
  }
  return imagen;
}

/**
 * Una imagen (ImageData) como ImageBitmap para MapLibre, con los colores ya
 * multiplicados por su opacidad, que es como los quiere la tarjeta gráfica. Si
 * no se dice nada, cada navegador hace lo suyo: Chrome los multiplica y Firefox
 * los deja como están, y allí todo lo transparente salía con el color entero (la
 * franja, muy clara por los lados y con el borde en escalera). Multiplicados
 * aquí, y pidiendo que no se toquen ('none'), sale igual en todos.
 */
export function comoMapaDeBits(imagen) {
  const { data } = imagen;
  for (let i = 0; i < data.length; i += 4) {
    const alfa = data[i + 3] / 255;
    if (alfa < 1) for (let k = i; k < i + 3; k++) data[k] = Math.round(data[k] * alfa);
  }
  return createImageBitmap(imagen, { premultiplyAlpha: 'none' });
}

// ── En otro hilo ──────────────────────────────────────────────────────────

let trazos = []; // las manchas de las que se piden franjas

/**
 * Lo que hace el hilo con cada mensaje: {trazos}, las manchas de las franjas;
 * {franja: [i, z, x, y]}, una tesela de la mancha i ({tesela: ImageBitmap}); o
 * {geometria, color, km}, la imagen de un área ({blob, coordenadas}).
 */
export async function atender(mensaje) {
  if (mensaje.trazos) { trazos = mensaje.trazos; return undefined; }
  if (mensaje.franja) {
    const [i, z, x, y] = mensaje.franja;
    return { tesela: await comoMapaDeBits((trazos[i] && teselaFranja(trazos[i], z, x, y)) || new ImageData(1, 1)) };
  }
  const { lienzo, coordenadas } = pintarSilueta(mensaje.geometria, mensaje.color, mensaje.km);
  const blob = lienzo.convertToBlob ? await lienzo.convertToBlob({ type: 'image/png' })
    : await new Promise((resolve, reject) => lienzo.toBlob(x => (x ? resolve(x) : reject(new Error('toBlob'))), 'image/png'));
  return { blob, coordenadas };
}

/** El hilo que las pinta, el mismo para todas. */
let hilo = null;
export const hiloDeSiluetas = () => (hilo ??= new Hilo(new URL('./siluetas-hilo.js', import.meta.url), atender, 'siluetas.js', { pinta: true }));
