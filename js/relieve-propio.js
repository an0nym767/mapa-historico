/**
 * El relieve detallado de tus regiones (desde la 0.17). El relieve de la app
 * (base/relieve/) llega al zoom 4, con unos 4 km de detalle: para todo el
 * mundo, más pesaría demasiado. Una región puede traer el suyo, hecho por el
 * skill de Claude con un recorte de GEBCO: una fila de base/propio/relieve.csv
 * (su caja y su zoom) y un .zip con sus teselas (base/propio/relieve/<id>.zip,
 * con z/x/y.webp desde el zoom 5, codificadas como las de la app).
 *
 * MapLibre sigue teniendo una sola fuente de alturas: si hay regiones, sus
 * teselas las sirve este módulo con un protocolo propio («relieve-propio»).
 * Hasta el zoom 4, las de la app; más cerca, donde hay una región, la mezcla:
 * las alturas de la app ampliadas más el detalle de la región, que entra poco
 * a poco desde su borde (así no se nota dónde empieza). Donde no hay región,
 * la tesela falla y MapLibre amplía la del zoom 4, como siempre.
 *
 * El sombreado de MapLibre exagera más las pendientes cuanto más lejos es la
 * tesela. Para que una región no se vea más plana que lo de alrededor, las
 * alturas de sus teselas van multiplicadas (REALCE): solo sirven para sombrear.
 */

import { leerZip } from './zip.js';

const PROTOCOLO = 'relieve-propio';
const ZOOM_APP = 4;
const LADO = 512;
const SIN_DATO = -32768;      // un píxel (0, 0, 0): fuera del recorte
const DETALLE = 1.6;          // cuánto se marca el detalle de la región (1: como es)
const BORDE = 0.08;           // parte de la región en la que el detalle entra poco a poco
const GUARDADAS = 24;
const CELDAS = 600000;        // como mucho, en la rejilla de alturas de una zona exportada

/** Lo que exagera MapLibre las pendientes en una tesela del zoom z (del shader hillshadePrepare). */
const exageracion = z => 2 ** ((15 - z) * (z < 2 ? 0.4 : z < 4.5 ? 0.35 : 0.3));
/** Por cuánto hay que multiplicar las alturas de una tesela del zoom z para que se vea como las del zoom 4. */
export const realce = z => exageracion(ZOOM_APP) / exageracion(z);

const mercX = lon => (lon + 180) / 360;
const mercY = lat => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2;

/** Las alturas (m) de una tesela «terrarium» (R·256 + G + B/256 − 32768). */
async function alturasDe(blob) {
  // Sin convertir colores ni premultiplicar: los píxeles son números, no colores.
  const imagen = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const lienzo = document.createElement('canvas');
  lienzo.width = imagen.width;
  lienzo.height = imagen.height;
  const g = lienzo.getContext('2d', { willReadFrequently: true });
  g.drawImage(imagen, 0, 0);
  const { data } = g.getImageData(0, 0, imagen.width, imagen.height);
  const alturas = new Float32Array(data.length / 4);
  for (let i = 0; i < alturas.length; i++) alturas[i] = data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768;
  return alturas;
}

export class RelievePropio {
  /**
   * @param maplibregl  la biblioteca (para su protocolo)
   * @param map  el mapa, con la fuente y la capa «relieve»
   * @param {string} base  URL de la app
   */
  constructor(maplibregl, map, base) {
    this.map = map;
    this.base = base;
    this.regiones = [];
    this.version = 0;
    this.deLaApp = new Map(); // «x/y» → promesa de las alturas de una tesela del zoom 4
    maplibregl.addProtocol(PROTOCOLO, async ({ url }) => {
      const [z, x, y] = url.split('/').slice(-3).map(Number);
      return { data: await this.tesela(z, x, y) };
    });
  }

  /**
   * Las regiones de los datos: [{id, zoom, caja: [oeste, sur, este, norte]}]
   * (modelo.relieve) y la fuente de donde se leen sus archivos.
   */
  poner(regiones, fuente) {
    if (!this.regiones.length && !regiones.length) return;
    if (this.puesto?.regiones === regiones && this.puesto.fuente === fuente) return; // los mismos datos (al ocultar un elemento)
    this.puesto = { regiones, fuente };
    this.regiones = regiones.map(r => ({
      ...r,
      merc: [mercX(r.caja[0]), mercY(r.caja[3]), mercX(r.caja[2]), mercY(r.caja[1])], // x0, y0 (norte), x1, y1 (sur)
      teselas: null, // promesa de z/x/y.webp → bytes, al pedir la primera
      leer: async () => {
        const blob = await fuente.blob(`base/propio/relieve/${r.id}.zip`);
        if (!blob) throw new Error(`falta base/propio/relieve/${r.id}.zip`);
        return leerZip(await blob.arrayBuffer());
      },
    }));
    // La fuente de alturas, de nuevo, con el zoom hasta el que hay detalle (no se puede cambiar en una ya puesta).
    const estilo = this.map.getStyle();
    const capa = estilo.layers.find(l => l.id === 'relieve');
    const siguiente = estilo.layers[estilo.layers.indexOf(capa) + 1]?.id;
    this.original ??= estilo.sources.relieve;
    this.map.removeLayer('relieve');
    this.map.removeSource('relieve');
    this.map.addSource('relieve', this.regiones.length
      ? { ...this.original, tiles: [`${PROTOCOLO}://${++this.version}/{z}/{x}/{y}`], maxzoom: Math.max(...this.regiones.map(r => r.zoom)) }
      : this.original);
    this.map.addLayer(capa, siguiente);
  }

  /** Las alturas de una tesela del zoom 4 de la app (se guardan las últimas). */
  tesela4(x, y) {
    const n = 2 ** ZOOM_APP;
    const clave = `${((x % n) + n) % n}/${Math.max(0, Math.min(n - 1, y))}`;
    let promesa = this.deLaApp.get(clave);
    if (!promesa) {
      promesa = fetch(`${this.base}base/relieve/${ZOOM_APP}/${clave}.webp`).then(r => {
        if (!r.ok) throw new Error(`relieve ${clave}: ${r.status}`);
        return r.blob();
      }).then(alturasDe);
      promesa.catch(() => this.deLaApp.delete(clave)); // otra vez la próxima (sin conexión, por ejemplo)
      this.deLaApp.set(clave, promesa);
      if (this.deLaApp.size > GUARDADAS) this.deLaApp.delete(this.deLaApp.keys().next().value);
    }
    return promesa;
  }

  /** Las alturas de una tesela de una región, o null si no la tiene. */
  async teselaDe(region, z, x, y) {
    region.teselas ??= region.leer();
    let teselas;
    try {
      teselas = await region.teselas;
    } catch (error) {
      region.teselas = null;
      throw error;
    }
    const bytes = teselas.get(`${z}/${x}/${y}.webp`);
    return bytes ? alturasDe(new Blob([bytes], { type: 'image/webp' })) : null;
  }

  async tesela(z, x, y) {
    if (z <= ZOOM_APP) {
      const r = await fetch(`${this.base}base/relieve/${z}/${x}/${y}.webp`);
      if (!r.ok) throw new Error(`relieve ${z}/${x}/${y}: ${r.status}`);
      return r.arrayBuffer();
    }
    const n = 2 ** z;
    const regiones = this.regiones.filter(({ merc }) => merc[0] < (x + 1) / n && merc[2] > x / n && merc[1] < (y + 1) / n && merc[3] > y / n);
    if (!regiones.length) throw new Error('sin detalle'); // MapLibre amplía la tesela del zoom 4
    const suelo = await this.ampliada(z, x, y);
    const alturas = suelo.map(h => h * realce(z));
    for (const region of regiones) {
      const detalle = await this.detalleDe(region, z, x, y);
      if (!detalle) continue;
      const [x0, y0, x1, y1] = region.merc;
      const [mx, my] = [(x1 - x0) * BORDE, (y1 - y0) * BORDE];
      for (let f = 0; f < LADO; f++) {
        const v = (y + (f + 0.5) / LADO) / n;
        const wy = Math.min(1, (v - y0) / my, (y1 - v) / my);
        if (wy <= 0) continue;
        for (let c = 0; c < LADO; c++) {
          const i = f * LADO + c;
          if (detalle[i] <= SIN_DATO + 1) continue;
          const u = (x + (c + 0.5) / LADO) / n;
          const w = Math.min(wy, (u - x0) / mx, (x1 - u) / mx);
          if (w <= 0) continue;
          alturas[i] += w * w * (3 - 2 * w) * DETALLE * (detalle[i] - suelo[i]);
        }
      }
    }
    const pixeles = new Uint8ClampedArray(LADO * LADO * 4);
    for (let i = 0; i < alturas.length; i++) {
      const v = Math.max(0, Math.min(65535, alturas[i] + 32768)), entero = Math.floor(v);
      pixeles[i * 4] = entero >> 8;
      pixeles[i * 4 + 1] = entero & 255;
      pixeles[i * 4 + 2] = (v - entero) * 256;
      pixeles[i * 4 + 3] = 255;
    }
    return createImageBitmap(new ImageData(pixeles, LADO, LADO), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  }

  /** Las alturas de una región en una tesela; más cerca que su zoom, las de su último zoom ampliadas (sin suavizar). */
  async detalleDe(region, z, x, y) {
    if (z <= region.zoom) return this.teselaDe(region, z, x, y);
    const k = 2 ** (z - region.zoom);
    const grande = await this.teselaDe(region, region.zoom, Math.floor(x / k), Math.floor(y / k));
    if (!grande) return null;
    const [ox, oy] = [(x % k) * LADO / k, (y % k) * LADO / k];
    return Float32Array.from({ length: LADO * LADO }, (_, i) => grande[Math.floor(oy + Math.floor(i / LADO) / k) * LADO + Math.floor(ox + (i % LADO) / k)]);
  }

  /**
   * Las alturas de la app en una tesela de más zoom: los píxeles del zoom 4
   * (también los de las teselas vecinas) con una curva suave (B-spline cúbica).
   * En línea recta, las pendientes cambiarían de golpe y se verían facetas.
   */
  async ampliada(z, x, y) {
    const k = 2 ** (z - ZOOM_APP);
    const [x0, y0] = [x * LADO / k - 0.5, y * LADO / k - 0.5]; // en píxeles del zoom 4 (centros)
    const lado = LADO / k;
    const [i0, i1, j0, j1] = [Math.floor(x0) - 1, Math.floor(x0 + lado) + 2, Math.floor(y0) - 1, Math.floor(y0 + lado) + 2];
    const ancho = i1 - i0 + 1, alto = j1 - j0 + 1;
    const teselas = new Map();
    const cual = v => Math.floor(v / LADO);
    for (let ty = cual(j0); ty <= cual(j1); ty++) for (let tx = cual(i0); tx <= cual(i1); tx++) teselas.set(`${tx}/${ty}`, await this.tesela4(tx, ty));
    const trozo = new Float32Array(ancho * alto);
    const tope = LADO * 2 ** ZOOM_APP - 1;
    for (let j = 0; j < alto; j++) {
      const fila = Math.max(0, Math.min(tope, j0 + j)); // en los polos, se repite la última
      for (let i = 0; i < ancho; i++) {
        const col = i0 + i;
        trozo[j * ancho + i] = teselas.get(`${cual(col)}/${cual(j0 + j)}`)[(fila % LADO) * LADO + (((col % LADO) + LADO) % LADO)];
      }
    }
    // Para cada píxel de la salida, el primero de sus cuatro vecinos y sus pesos (los mismos en todas las filas y columnas).
    const vecinos = (origen, primero) => Array.from({ length: LADO }, (_, n) => {
      const p = origen + (n + 0.5) / k - primero, i = Math.floor(p), f = p - i, g = 1 - f;
      return [i - 1, g * g * g / 6, (3 * f * f * f - 6 * f * f + 4) / 6, (3 * g * g * g - 6 * g * g + 4) / 6, f * f * f / 6];
    });
    const columnas = vecinos(x0, i0), filas = vecinos(y0, j0);
    const medio = new Float32Array(LADO * alto);
    for (let j = 0; j < alto; j++) {
      for (let c = 0; c < LADO; c++) {
        const [i, a, b, d, e] = columnas[c], q = j * ancho + i;
        medio[j * LADO + c] = trozo[q] * a + trozo[q + 1] * b + trozo[q + 2] * d + trozo[q + 3] * e;
      }
    }
    const salida = new Float32Array(LADO * LADO);
    for (let f = 0; f < LADO; f++) {
      const [j, a, b, d, e] = filas[f];
      for (let c = 0; c < LADO; c++) {
        const q = j * LADO + c;
        salida[f * LADO + c] = medio[q] * a + medio[q + LADO] * b + medio[q + 2 * LADO] * d + medio[q + 3 * LADO] * e;
      }
    }
    return salida;
  }

  /**
   * Las alturas (m) de una caja [oeste, sur, este, norte] en una rejilla de
   * grados, para la zona exportada (exportar.js): las de las regiones con
   * relieve detallado y, donde no las hay, las de la app, interpoladas.
   * @returns {Promise<{columnas, filas, paso, oeste, sur, alturas: Int16Array, regiones: string[]}>}  de norte a sur
   */
  async rejilla([oeste, sur, este, norte]) {
    const regiones = this.regiones.filter(({ caja: c }) => c[0] < este && c[2] > oeste && c[1] < norte && c[3] > sur);
    const fino = Math.min(1 / 60, ...regiones.map(r => 360 / (LADO * 2 ** r.zoom)));
    const paso = Math.max(fino, Math.sqrt((este - oeste) * (norte - sur) / CELDAS));
    const columnas = Math.ceil((este - oeste) / paso), filas = Math.ceil((norte - sur) / paso);
    // Primero, todas las teselas que hacen falta; después, celda a celda, sin esperas.
    const juntar = async (zoom, borde, leer) => {
      const lado = LADO * 2 ** zoom, teselas = new Map();
      const [i0, i1] = [oeste, este].map((lon, k) => Math.floor((mercX(lon) * lado + (k ? borde : -borde)) / LADO));
      const [j0, j1] = [norte, sur].map((lat, k) => Math.floor((mercY(lat) * lado + (k ? borde : -borde)) / LADO));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) teselas.set(`${i}/${j}`, await leer(i, j));
      return { lado, en: (i, j) => teselas.get(`${Math.floor(i / LADO)}/${Math.floor(j / LADO)}`)?.[(((j % LADO) + LADO) % LADO) * LADO + (((i % LADO) + LADO) % LADO)] };
    };
    const app = await juntar(ZOOM_APP, 1, (i, j) => this.tesela4(i, j));
    const propias = await Promise.all(regiones.map(async r => ({ caja: r.caja, ...await juntar(r.zoom, 0, (i, j) => this.teselaDe(r, r.zoom, i, j)) })));
    const alturas = new Int16Array(filas * columnas);
    for (let f = 0; f < filas; f++) {
      const lat = norte - (f + 0.5) * paso, v = mercY(lat);
      const y = v * app.lado - 0.5, j = Math.floor(y), fy = y - j;
      for (let c = 0; c < columnas; c++) {
        const lon = oeste + (c + 0.5) * paso, u = mercX(lon);
        let h;
        for (const { caja, lado, en } of propias) {
          if (lon < caja[0] || lon > caja[2] || lat < caja[1] || lat > caja[3]) continue;
          h = en(Math.floor(u * lado), Math.floor(v * lado));
          if (h > SIN_DATO + 1) break;
          h = undefined;
        }
        if (h === undefined) {
          const x = u * app.lado - 0.5, i = Math.floor(x), fx = x - i;
          h = (app.en(i, j) * (1 - fx) + app.en(i + 1, j) * fx) * (1 - fy) + (app.en(i, j + 1) * (1 - fx) + app.en(i + 1, j + 1) * fx) * fy;
        }
        alturas[f * columnas + c] = Math.round(h);
      }
    }
    return { columnas, filas, paso, oeste, sur: norte - filas * paso, alturas, regiones: regiones.map(r => r.id) };
  }

  /** La altura (m) de un punto según una región que lo cubra, o null. */
  async alturaEn(lon, lat) {
    const region = this.regiones.find(({ caja }) => lon >= caja[0] && lon <= caja[2] && lat >= caja[1] && lat <= caja[3]);
    if (!region) return null;
    const n = 2 ** region.zoom, u = mercX(lon) * n, v = mercY(lat) * n;
    const datos = await this.teselaDe(region, region.zoom, Math.floor(u), Math.floor(v));
    const h = datos?.[Math.floor((v % 1) * LADO) * LADO + Math.floor((u % 1) * LADO)];
    return h === undefined || h <= SIN_DATO + 1 ? null : h;
  }
}
