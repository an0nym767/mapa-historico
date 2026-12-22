/**
 * Texturas de los biomas al acercarse: encima de los colores de los biomas
 * (paisaje.js), unos signos pequeños que dicen qué vegetación es (árboles en
 * los bosques, matas de hierba en la estepa, dunas en el desierto…), como en
 * los atlas. De lejos no se ven; desde el zoom DESDE van apareciendo.
 *
 * Los signos son puntos de una capa de símbolos de MapLibre, no imágenes: se
 * ven nítidos a cualquier zoom y siempre del mismo tamaño en la pantalla. Cada
 * punto está fijo en el mundo, en una rejilla en niveles: el nivel n parte el
 * mundo (en la proyección de Mercator) en 2ⁿ × 2ⁿ cuadros con un punto cada
 * uno, en un sitio al azar (pero siempre el mismo) dentro del cuadro; uno de
 * los cuatro cuadros de cada cuadro del nivel anterior hereda su punto. Así,
 * al acercarse, los puntos que ya se veían se quedan y entre ellos aparecen
 * otros, poco a poco, y en la pantalla siempre hay más o menos los mismos.
 *
 * Solo se calculan los puntos de la vista (con un margen), cuando el mapa se
 * mueve. Cada punto toma el bioma que pinta paisaje-celdas.js ahí, con el
 * mismo voto, en los dos mapas del modelo entre los que está el año; entre
 * uno y otro, cada punto cambia en un año al azar, y los signos cambian poco
 * a poco, como los colores (con el año del deslizador, en la GPU).
 */

import { SIN_GRUPO, grupoEn } from './paisaje-celdas.js';
import { Ultimo } from './ultimo.js';

/** Zooms entre los que aparecen las texturas. */
const DESDE = 4.4, HASTA = 5.8;
/** Opacidad de los signos. */
const OPACIDAD = 0.75;
/**
 * Separación de los puntos en la pantalla, en píxeles, cuando un nivel acaba
 * de aparecer entero; mientras aparece el siguiente, baja hasta la mitad.
 */
const SEPARACION = 34;
/** El nivel n se ve entero desde el zoom n - C (ver arriba). */
const C = Math.log2(512 / SEPARACION);
/** Margen alrededor de la vista en el que también se ponen puntos (en partes del ancho y del alto). */
const MARGEN = 0.25;
/** Cada cuánto, como mucho, se rehacen los puntos mientras el mapa se mueve (ms). */
const CADA = 250;
const LEJOS = 1e9; // un año que no llega nunca

const RAD = Math.PI / 180;
const mercX = lon => (lon + 180) / 360;
const mercY = lat => (1 - Math.log(Math.tan(Math.PI / 4 + Math.max(-85.05, Math.min(85.05, lat)) * RAD / 2)) / Math.PI) / 2;
const lonDe = x => x * 360 - 180;
const latDe = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD;

/** Un número entre 0 y 1 al azar, pero siempre el mismo para los mismos (n, i, j, s). */
function azar(n, i, j, s) {
  let h = Math.imul(n + 0x632be5ab, 0x85ebca6b) ^ Math.imul(i, 0xc2b2ae35) ^ Math.imul(j + 0x5bd1e995, 0x27d4eb2f) ^ Math.imul(s, 0x165667b1);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12; h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/**
 * Cómo es la textura de cada grupo de biomas (por su id en base/biomas/indice.json):
 * cuántos puntos llevan signo (de 0 a 1), cuántas variantes tiene el signo y
 * cuánto puede girar al azar (grados).
 */
const GRUPOS = {
  // En los bosques, todos los puntos llevan signo, y uno de cada tres es un grupo de dos o tres árboles.
  selva: { densidad: 1, variantes: 3, giro: 0 },
  'bosque-tropical-seco': { densidad: 0.85, variantes: 3, giro: 0 },
  'bosque-templado': { densidad: 1, variantes: 3, giro: 0 },
  taiga: { densidad: 1, variantes: 3, giro: 0 },
  sabana: { densidad: 0.5, variantes: 3, giro: 0 }, // fuera de los trópicos, la variante 0 es la 3 (ver ponerUno)
  matorral: { densidad: 0.45, variantes: 2, giro: 0 },
  estepa: { densidad: 0.5, variantes: 2, giro: 12 },
  desierto: { densidad: 0.35, variantes: 3, giro: 15 },
  'estepa-tundra': { densidad: 0.4, variantes: 2, giro: 10 },
  tundra: { densidad: 0.45, variantes: 2, giro: 0 },
};

export class Texturas {
  /**
   * @param map  el mapa de MapLibre
   * @param paisaje  el de paisaje.js, ya con los datos cargados
   * @param {string} antesDe  capa debajo de la que va la de las texturas
   */
  constructor(map, paisaje, antesDe) {
    this.map = map;
    this.paisaje = paisaje;
    this.antesDe = antesDe;
    this.activo = false;
    this.par = null;
    this.celdas = new Map(); // mapa del modelo → celdas preparadas (las últimas)
    this.puntos = new Ultimo(() => this.ponerPuntos(), '');
    const pedir = () => { if (this.activo) this.puntos.pedir(); };
    let ultimaVez = 0;
    map.on('move', () => { const ahora = performance.now(); if (ahora - ultimaVez > CADA) { ultimaVez = ahora; pedir(); } });
    map.on('moveend', pedir);
  }

  /** Enciende o apaga las texturas (con los biomas). */
  poner(activo) {
    this.activo = activo;
    if (!activo) {
      if (this.map.getLayer('texturas')) this.map.setLayoutProperty('texturas', 'visibility', 'none');
      return;
    }
    if (!this.map.getSource('texturas')) {
      this.ponerImagenes();
      this.map.addSource('texturas', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, buffer: 32 });
      this.map.addLayer({
        id: 'texturas', type: 'symbol', source: 'texturas', minzoom: DESDE - 0.2,
        layout: {
          'icon-image': ['concat', 'textura-', ['get', 'g'], '-', ['to-string', ['get', 'v']]],
          'icon-allow-overlap': true, 'icon-ignore-placement': true,
          'icon-rotate': ['get', 'r'],
          'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.9, 9, 1.1, 13, 1.25],
        },
        paint: { 'icon-opacity': opacidad() },
      }, this.antesDe);
    }
    this.map.setLayoutProperty('texturas', 'visibility', 'visible');
    this.puntos.pedir();
  }

  /** El año ha cambiado: si toca otro par de mapas del modelo, se rehacen los puntos. */
  actualizar(par) {
    if (this.par && this.par[0] === par[0] && this.par[1] === par[1]) return;
    this.par = par;
    if (this.activo) this.puntos.pedir();
  }

  /** Las celdas preparadas de un mapa del modelo (se guardan las cuatro últimas). */
  celdasDe(paso) {
    if (!this.celdas.has(paso)) {
      this.celdas.set(paso, this.paisaje.celdasDe(paso));
      if (this.celdas.size > 4) this.celdas.delete(this.celdas.keys().next().value);
    }
    return this.celdas.get(paso);
  }

  /** Calcula los puntos de la vista y los pone en el mapa. */
  ponerPuntos() {
    const par = this.par;
    if (!this.activo || !par || !this.paisaje.datos) return;
    const zoom = this.map.getZoom();
    const fuente = this.map.getSource('texturas');
    if (!fuente) return;
    if (zoom < DESDE - 0.2) { fuente.setData({ type: 'FeatureCollection', features: [] }); return; }
    const { rejilla, anios, grupos } = this.paisaje.indice;
    const [celdasA, celdasB] = [this.celdasDe(par[0]), this.celdasDe(par[1])];
    const [anioA, anioB] = [anios[par[0]], anios[par[1]]];
    const ids = grupos.map(g => g.id);

    // La caja de la vista con su margen, en coordenadas de Mercator (de 0 a 1; en x puede pasar de los bordes).
    const limites = this.map.getBounds();
    let [x0, x1] = [mercX(limites.getWest()), mercX(limites.getEast())];
    let [y0, y1] = [mercY(limites.getNorth()), mercY(limites.getSouth())];
    if (x1 < x0) x1 += 1;
    const [mx, my] = [(x1 - x0) * MARGEN, (y1 - y0) * MARGEN];
    x0 -= mx; x1 += mx; y0 = Math.max(0, y0 - my); y1 = Math.min(1, y1 + my);
    if (x1 - x0 > 1) { x0 = 0; x1 = 1; }

    // El nivel más fino que se ve (el que va apareciendo) y sus cuadros en la caja.
    const nivel = Math.min(24, Math.floor(zoom + C) + 1);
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

    const rasgos = [];
    const ponerUno = (p, g, d, h, desplazamiento) => {
      const tipo = GRUPOS[ids[g]];
      if (!tipo || azar(p.n, p.i, p.j, 3 + g) >= tipo.densidad) return;
      const lat = latDe(p.y);
      let v = Math.floor(azar(p.n, p.i, p.j, 5) * tipo.variantes);
      // La sabana y el bosque abierto: con acacias en los trópicos; fuera, con árboles redondos (un bosque claro).
      if (ids[g] === 'sabana' && v === 0 && Math.abs(lat) > 23.5) v = 3;
      rasgos.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lonDe(p.x + desplazamiento), lat] },
        properties: { g: ids[g], n: p.n, d, h, v, r: tipo.giro ? Math.round((azar(p.n, p.i, p.j, 6) * 2 - 1) * tipo.giro) : 0 },
      });
    };
    const [i0, i1] = [Math.floor(x0 * N), Math.ceil(x1 * N)];
    const [j0, j1] = [Math.max(0, Math.floor(y0 * N)), Math.min(N, Math.ceil(y1 * N))];
    for (let j = j0; j < j1; j++) {
      for (let ii = i0; ii < i1; ii++) {
        const vuelta = Math.floor(ii / N);
        const i = ii - vuelta * N;
        const p = puntoDe(nivel, i, j);
        // Cada punto sale una vez: en el cuadro del nivel fino que lo contiene.
        if (Math.floor(p.x * N) !== i || Math.floor(p.y * N) !== j) continue;
        const [lon, lat] = [lonDe(p.x), latDe(p.y)];
        const gA = grupoEn(celdasA, rejilla, lon, lat);
        const gB = par[1] === par[0] ? gA : grupoEn(celdasB, rejilla, lon, lat);
        if (gA === gB) {
          if (gA !== SIN_GRUPO) ponerUno(p, gA, -LEJOS, LEJOS, vuelta);
          continue;
        }
        // Entre los dos mapas, cada punto cambia de signo en un año al azar.
        const cambio = anioA + azar(p.n, p.i, p.j, 4) * (anioB - anioA);
        if (gA !== SIN_GRUPO) ponerUno(p, gA, -LEJOS, cambio, vuelta);
        if (gB !== SIN_GRUPO) ponerUno(p, gB, cambio, LEJOS, vuelta);
      }
    }
    fuente.setData({ type: 'FeatureCollection', features: rasgos });
  }

  /** Dibuja los signos de cada grupo (con sus variantes) y los añade al mapa. */
  ponerImagenes() {
    const { grupos } = this.paisaje.indice;
    for (const grupo of grupos) {
      const tipo = GRUPOS[grupo.id];
      if (!tipo) continue;
      for (let v = 0; v < tipo.variantes + (grupo.id === 'sabana' ? 1 : 0); v++) {
        const id = `textura-${grupo.id}-${v}`;
        if (this.map.hasImage(id)) this.map.removeImage(id);
        this.map.addImage(id, dibujarSigno(grupo.id, v, grupo.color), { pixelRatio: 2 });
      }
    }
  }
}

/**
 * La opacidad de los signos: van apareciendo entre DESDE y HASTA, cada nivel
 * entre el zoom en que empieza a verse y el siguiente, y cada uno solo en sus
 * años (d, h) según el año del deslizador.
 */
function opacidad() {
  const enSusAnios = ['case', ['all', ['>=', ['global-state', 'anio'], ['get', 'd']], ['<', ['global-state', 'anio'], ['get', 'h']]], 1, 0];
  const tramos = [];
  for (let m = 0; m <= 26; m++) {
    const z = m - C;
    if (z < 0 || z > 24) continue;
    const fundido = Math.max(0, Math.min(1, (z - DESDE) / (HASTA - DESDE)));
    tramos.push(z, fundido === 0 ? 0 : ['*', OPACIDAD * fundido, ['case', ['<=', ['get', 'n'], m], 1, 0], enSusAnios]);
  }
  return ['interpolate', ['linear'], ['zoom'], ...tramos];
}

/** Mezcla de dos colores #rrggbb: `a` del primero. */
function mezclar(color, otro, a) {
  const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  const [x, y] = [rgb(color), rgb(otro)];
  return `rgb(${x.map((v, i) => Math.round(v * a + y[i] * (1 - a))).join(',')})`;
}

/** Un signo de 20 × 16 píxeles (dibujado al doble, para las pantallas densas), como ImageData. */
function dibujarSigno(grupo, variante, color) {
  const [ancho, alto] = [40, 32];
  const canvas = document.createElement('canvas');
  canvas.width = ancho;
  canvas.height = alto;
  const c = canvas.getContext('2d');
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.translate(4, 0); // los signos se dibujan en un cuadro de 32 × 32, centrado
  const relleno = mezclar(color, TINTA, 0.62);
  const trazo = mezclar(color, TINTA, 0.3);
  SIGNOS[grupo]?.(c, variante, relleno, trazo);
  return c.getImageData(0, 0, ancho, alto);
}

/** El color con el que se oscurecen los de los biomas para los signos. */
const TINTA = '#2f2a1f';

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
};
