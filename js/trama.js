/**
 * La trama de lo que no era un estado: pueblos, culturas, ciudades sin gobierno
 * común, imperios de las estepas y zonas de influencia (sus clases, en
 * herramientas/clases.csv). No llevan línea, porque de casi ninguno se sabe
 * dónde acababa, ni color, que taparía los biomas: solo una trama de rayas
 * finas que se apaga poco a poco hacia su borde. Hacia el mar y hacia un estado
 * no se apaga: ahí sí se sabe hasta dónde llegaba.
 *
 * Son teselas que se pintan en el hilo de las fronteras (fronteras-hilo.js), que
 * es quien tiene las formas del año, cuando MapLibre las pide (protocolo
 * «trama», en mapa.js). En cada una, las rayas de cada pueblo se pintan dentro
 * de su forma y se borran junto a su borde con unos trazos cada vez más
 * estrechos: cuanto más cerca del borde, más trazos pasan por encima.
 *
 * El nombre de un pueblo se escribe a lo largo de su territorio (ejeParaNombre).
 */

import { mercX, mercY } from './rejilla.js';
import { cajasSeTocan, cajaDe, lineasEnCaja, poligonoEnCaja } from './recorte.js';

/** El lado de una tesela, en píxeles del mapa. */
export const LADO_TRAMA = 512;
/** Cuántas rayas hay a lo ancho de una tesela (un número entero, para que las de una sigan en la de al lado): van a 3,5 píxeles una de otra, y al doble cuando la tesela se ve ampliada. */
const RAYAS = 104;
/** El grueso de una raya, en píxeles del mapa. */
const GRUESO = 0.85;
/** En cuántos km se apaga hacia el borde, como poco y como mucho, y qué parte de la anchura del pueblo (ver anchura). */
const APAGADO = [8, 45], PARTE_APAGADO = 0.5;
/** Con cuántos trazos se apaga. */
const TRAZOS = 9;
/** Una forma que mide menos píxeles que esto no se dibuja. */
const MINIMO = 3;

const VUELTA_KM = 40075.017;

/** Una lista de anillos o de líneas en grados → en Mercator (de 0 a 1). */
const enMercator = lineas => lineas.map(linea => linea.map(([lon, lat]) => [mercX(lon), mercY(lat)]));

/** Más o menos, la mitad de lo ancho que es un anillo (dos veces su área entre su perímetro: en un círculo, el radio). */
function anchura(anillo) {
  let doble = 0, largo = 0;
  for (let i = 1; i < anillo.length; i++) {
    const [ax, ay] = anillo[i - 1], [bx, by] = anillo[i];
    doble += (ax - anillo[0][0]) * (by - anillo[0][1]) - (bx - anillo[0][0]) * (ay - anillo[0][1]);
    largo += Math.hypot(bx - ax, by - ay);
  }
  return largo ? Math.abs(doble) / largo : 0;
}

/**
 * Lo que hace falta de un pueblo para pintar su trama.
 * @param {number[][][][]} poligonos  su forma en ese año, en grados
 * @param {number[][][]} bordes  sus líneas contra tierra sin estado o contra otro pueblo: hacia ellas se apaga
 * @param {number} c  su color en la paleta (vecinos con colores distintos llevan casi siempre las rayas al revés)
 */
export function prepararTrama(poligonos, bordes, c) {
  const suyos = poligonos.map(enMercator), caja = cajaDe(suyos.map(p => p[0]));
  const porKm = Math.cosh(Math.PI * (1 - (caja[1] + caja[3]))) / VUELTA_KM; // lo que mide un km en su latitud
  const km = Math.min(APAGADO[1], Math.max(APAGADO[0], PARTE_APAGADO * Math.max(...suyos.map(p => anchura(p[0]))) / porKm));
  return { geometria: { type: 'MultiPolygon', coordinates: suyos }, bordes: enMercator(bordes), caja, apagado: km * porKm, c };
}

const patrones = new Map(); // tinta y sentido → su patrón

const divisorComun = (a, b) => (b ? divisorComun(b, a % b) : a);

/** Las rayas a 45°, en un cuadrado que se repite: se pintan a mano, para que casen en los bordes. */
function patron(ctx, [tinta, opacidad], alReves, escala) {
  const clave = `${tinta}|${opacidad}|${alReves}|${escala}`;
  if (patrones.has(clave)) return patrones.get(clave);
  const lado = LADO_TRAMA * escala, n = lado / divisorComun(lado, RAYAS), periodo = lado / RAYAS, medio = GRUESO * escala / 2;
  const imagen = new ImageData(n, n), [r, g, b] = [1, 3, 5].map(i => parseInt(tinta.slice(i, i + 2), 16));
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = (((alReves ? x - y : x + y) % periodo) + periodo) % periodo;
      const lejos = Math.abs(u - periodo / 2) / Math.SQRT2; // a cuánto queda el píxel del centro de la raya
      const parte = Math.min(1, Math.max(0, medio + 0.5 - lejos));
      imagen.data.set([r, g, b, Math.round(255 * opacidad * parte)], 4 * (y * n + x));
    }
  }
  const lienzo = nuevoLienzo(n, n);
  lienzo.getContext('2d').putImageData(imagen, 0, 0);
  const suyo = ctx.createPattern(lienzo, 'repeat');
  patrones.set(clave, suyo);
  return suyo;
}

const nuevoLienzo = (ancho, alto) => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(ancho, alto) : Object.assign(document.createElement('canvas'), { width: ancho, height: alto }));

/**
 * Pinta una tesela.
 * @param {{pueblos: object[], zonas: object[], propios: object[]}} trama  los pueblos de un año (prepararTrama), las zonas
 *   redibujadas (en ellas no hay capa base) y las formas propias, que van encima
 * @param {(c: number) => [string, number]} tinta  el color y la opacidad de las rayas de un pueblo, según el suyo en la paleta
 * @param {number} escala  píxeles de la imagen por píxel del mapa
 * @returns {OffscreenCanvas|HTMLCanvasElement|null}  null si no hay nada que pintar
 */
export function pintarTrama({ pueblos, zonas, propios }, z, x, y, tinta, escala = 1) {
  const n = 2 ** z, lado = LADO_TRAMA * escala, px = lado * n;
  const suya = [x / n, y / n, (x + 1) / n, (y + 1) / n];
  const [deLaBase, encima] = [pueblos, propios].map(lista => lista.filter(p => cajasSeTocan(p.caja, suya) && Math.max(p.caja[2] - p.caja[0], p.caja[3] - p.caja[1]) * px > MINIMO * escala));
  if (!deLaBase.length && !encima.length) return null;
  const lienzo = nuevoLienzo(lado, lado), ctx = lienzo.getContext('2d');
  ctx.lineJoin = ctx.lineCap = 'round';
  const camino = (lineas, cerrar) => {
    const p = new Path2D();
    for (const linea of lineas) {
      linea.forEach(([a, b], i) => { const [u, v] = [a * px - x * lado, b * px - y * lado]; if (i) p.lineTo(u, v); else p.moveTo(u, v); });
      if (cerrar) p.closePath();
    }
    return p;
  };
  const conMargen = m => [suya[0] - m, suya[1] - m, suya[2] + m, suya[3] + m];
  const pintar = pueblo => {
    // Recortado a la tesela: de cerca, los puntos de lejos quedarían a millones de píxeles.
    const forma = poligonoEnCaja(pueblo.geometria, conMargen(8 / px));
    if (!forma) return;
    ctx.save();
    ctx.clip(camino((forma.type === 'Polygon' ? [forma.coordinates] : forma.coordinates).flat(), true), 'evenodd');
    ctx.fillStyle = patron(ctx, tinta(pueblo.c), pueblo.c % 2 === 1, escala);
    ctx.fillRect(0, 0, lado, lado);
    const ancho = pueblo.apagado * px; // en qué ancho se apaga, en píxeles
    const bordes = ancho > 1 && lineasEnCaja({ type: 'MultiLineString', coordinates: pueblo.bordes }, conMargen(pueblo.apagado + 8 / px));
    if (bordes) {
      const trazo = camino(bordes.type === 'LineString' ? [bordes.coordinates] : bordes.coordinates, false);
      ctx.globalCompositeOperation = 'destination-out';
      // Lo que queda a una distancia d del borde ha de ser d / ancho. Del trazo más ancho al más estrecho, cada uno borra
      // lo que hace falta para pasar de lo que quedaba a lo que toca en su franja.
      for (let i = TRAZOS; i > 0; i--) {
        ctx.lineWidth = 2 * ancho * i / TRAZOS;
        ctx.strokeStyle = `rgba(0, 0, 0, ${1 - (i - 0.5) / Math.min(TRAZOS, i + 0.5)})`;
        ctx.stroke(trazo);
      }
    }
    ctx.restore();
  };
  deLaBase.forEach(pintar);
  const mascara = zonas.filter(zona => cajasSeTocan(zona.caja, suya)).map(zona => poligonoEnCaja(zona.geometria, conMargen(8 / px))).filter(Boolean);
  if (mascara.length) {
    ctx.globalCompositeOperation = 'destination-out';
    for (const forma of mascara) ctx.fill(camino((forma.type === 'Polygon' ? [forma.coordinates] : forma.coordinates).flat(), true), 'evenodd');
    ctx.globalCompositeOperation = 'source-over';
  }
  encima.forEach(pintar);
  return lienzo;
}

/** Una zona redibujada, en Mercator. */
export function prepararZonaDeTrama(poligonos) {
  const coordinates = poligonos.map(enMercator);
  return { geometria: { type: 'MultiPolygon', coordinates }, caja: cajaDe(coordinates.map(p => p[0])) };
}

/** Entre qué inclinaciones se busca la de un nombre (en grados) y cuánto pierde la más inclinada frente a una horizontal. */
const INCLINACION = 36, PASO_INCLINACION = 4, PIERDE = 0.35;
/** Cuánto pierde un sitio por quedar lejos del centro del territorio, y a qué parte de lo que hay hasta el borde en el sitio más ancho empieza a ser estrecho. */
const PIERDE_LEJOS = 0.6, ESTRECHO = 0.6;

/** El centro de gravedad de unos anillos (el primero, el de fuera), y el radio de un círculo de su misma área. */
function centroDe(anillos) {
  let area = 0, cx = 0, cy = 0;
  const [ox, oy] = anillos[0][0]; // cerca del origen, para no perder decimales
  for (const anillo of anillos) {
    for (let i = 1; i < anillo.length; i++) {
      const x0 = anillo[i - 1][0] - ox, y0 = anillo[i - 1][1] - oy, x1 = anillo[i][0] - ox, y1 = anillo[i][1] - oy, cruz = x0 * y1 - x1 * y0;
      area += cruz / 2;
      cx += (x0 + x1) * cruz / 6;
      cy += (y0 + y1) * cruz / 6;
    }
  }
  return area ? { x: ox + cx / area, y: oy + cy / area, radio: Math.sqrt(Math.abs(area) / Math.PI) } : null;
}

/** A qué distancia del borde de unos anillos está un punto (negativa, si está fuera). */
function hastaElBorde(anillos, px, py) {
  let cerca = Infinity, dentro = false;
  for (const anillo of anillos) {
    for (let i = 1; i < anillo.length; i++) {
      const [x0, y0] = anillo[i - 1], [x1, y1] = anillo[i], dx = x1 - x0, dy = y1 - y0;
      const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / (dx * dx + dy * dy || 1)));
      cerca = Math.min(cerca, Math.hypot(x0 + t * dx - px, y0 + t * dy - py));
      if ((y0 > py) !== (y1 > py) && px < x0 + (py - y0) / dy * dx) dentro = !dentro;
    }
  }
  return dentro ? cerca : -cerca;
}

/** La recta más larga que pasa por un punto sin salirse de unos anillos ni inclinarse demasiado: cuánto gira, y cuánto llega por delante (a) y por detrás (b). */
function rectaMasLarga(anillos, px, py) {
  let mejor = { valor: -1, giro: 0, a: 0, b: 0 };
  for (let giro = -INCLINACION; giro <= INCLINACION; giro += PASO_INCLINACION) {
    const ux = Math.cos(giro * Math.PI / 180), uy = Math.sin(giro * Math.PI / 180);
    let a = Infinity, b = Infinity;
    for (const anillo of anillos) {
      for (let i = 1; i < anillo.length; i++) {
        // A qué lado de la recta queda cada punta del borde y, si queda una a cada lado, a cuánto la corta.
        const x0 = anillo[i - 1][0] - px, y0 = anillo[i - 1][1] - py, x1 = anillo[i][0] - px, y1 = anillo[i][1] - py;
        const l0 = ux * y0 - uy * x0, l1 = ux * y1 - uy * x1;
        if ((l0 > 0) === (l1 > 0)) continue;
        const f = l0 / (l0 - l1), t = (x0 + f * (x1 - x0)) * ux + (y0 + f * (y1 - y0)) * uy;
        if (t >= 0) a = Math.min(a, t); else b = Math.min(b, -t);
      }
    }
    if (!Number.isFinite(a + b)) continue;
    const valor = (a + b) * (1 - PIERDE * (giro / INCLINACION) ** 2);
    if (valor > mejor.valor) mejor = { valor, giro, a, b };
  }
  return mejor;
}

/**
 * Dónde y a lo largo de qué recta se escribe el nombre de un pueblo. Pasa por
 * `punto` (el que queda más lejos de su borde) o, si allí también hay sitio, más
 * cerca del centro: el punto más ancho de un territorio alargado puede quedar en
 * una punta, y el nombre parecería solo de esa parte.
 * @param {number[][][]} poligono  en grados
 * @param {boolean} [ahi]  justo en el punto (un nombre que se repite en un territorio alargado, franjas.js)
 * @returns {{lon: number, lat: number, giro: number, largo: number}}  dónde va su centro, cuánto gira (en grados, hacia la
 *   derecha) y cuánto mide el sitio que hay (en vueltas al mundo, de 0 a 1)
 */
export function ejeParaNombre(poligono, [lon, lat], ahi = false) {
  const anillos = enMercator(poligono), px = mercX(lon), py = mercY(lat), centro = ahi ? null : centroDe(anillos), ancho = Math.max(1e-9, hastaElBorde(anillos, px, py));
  let mejor = null;
  for (const parte of centro ? [0, 0.25, 0.5, 0.75, 1] : [0]) { // del punto más ancho al centro
    const x = px + parte * (centro ? centro.x - px : 0), y = py + parte * (centro ? centro.y - py : 0), sitio = parte ? hastaElBorde(anillos, x, y) : ancho;
    if (parte && sitio <= 0) continue;
    const recta = rectaMasLarga(anillos, x, y), lejos = centro ? Math.min(1, Math.hypot(centro.x - x, centro.y - y) / (2 * centro.radio)) : 0;
    const valor = recta.valor * Math.min(1, sitio / (ESTRECHO * ancho)) * (1 - PIERDE_LEJOS * lejos);
    if (!mejor || valor > mejor.valor) mejor = { ...recta, valor, x, y };
  }
  const { giro, a, b } = mejor, corre = ahi ? 0 : (a - b) / 2 * 0.7; // hacia el medio de lo que hay, sin llegar del todo: el punto era el más ancho
  const x = mejor.x + corre * Math.cos(giro * Math.PI / 180), y = mejor.y + corre * Math.sin(giro * Math.PI / 180);
  return { lon: x * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI, giro, largo: 2 * Math.min(a - corre, b + corre) };
}
