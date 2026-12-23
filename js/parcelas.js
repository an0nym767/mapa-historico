/**
 * Las parcelas de los cultivos: un mosaico de rectángulos pequeños, como los
 * campos en una imagen de satélite, dentro de las áreas de bioma que llevan
 * esa textura (areas-bioma.js). Aquí solo están las cuentas, sin el mapa: se
 * hacen por teselas, en otro hilo (parcelas-hilo.js).
 *
 * El mosaico está fijo en el mundo, en una rejilla en niveles: en el nivel n,
 * el mundo (en Mercator) tiene 2ⁿ × 2ⁿ bloques. Desde el nivel RECTO, cada
 * esquina nueva sale de la mitad de las de antes con un temblor, y las que ya
 * estaban no se mueven: las hileras de campos se tuercen un poco, como en la
 * realidad, y al acercarse cada bloque se parte en cuatro sin que cambien sus
 * bordes. Cada bloque se reparte en unas cuantas tiras, y algunas, en dos
 * trozos. Las parcelas no son las de verdad (de lejos serían de un par de
 * kilómetros): son un signo, más o menos del mismo tamaño en la pantalla hasta
 * que, de cerca, llegan al de un campo de verdad (NIVEL_FINO). Desde ahí ya no
 * se parten más.
 *
 * Una parcela se pinta entera o no se pinta: el borde de los cultivos va en
 * escalones, no cortado por una línea. Las que caen a caballo del borde de su
 * área se parten en dos o en cuatro, y se quedan los trozos que están dentro
 * por lo menos a medias: así los escalones son pequeños y un valle estrecho
 * conserva su forma también de lejos.
 *
 * Coordenadas: Mercator con el mundo de 0 a 1 (rejilla.js).
 */

import { azar } from './rejilla.js';
import { EXTENSION, escribirTesela } from './tesela-vectorial.js';

/** En una tesela del zoom z van los bloques del nivel z + BLOQUES: miden de 16 a 32 píxeles hasta el zoom siguiente. */
const BLOQUES = 5;
/**
 * El nivel de los bloques más pequeños, el de las teselas del zoom 11. En Egipto miden unos 540 m, y sus parcelas, de
 * cuatro a seis hectáreas (unos 140 × 370 m); más al norte, algo menos, porque la rejilla va en Mercator: dos hectáreas
 * a 52° N. Con un nivel más, serían cuatro veces más pequeñas.
 */
const NIVEL_FINO = 16;
/** En cuántos pasos se extienden los cultivos de un área. */
export const PASOS = 48;

const RECTO = 8;        // hasta este nivel (bloques de 1,4°), la rejilla es recta
const TEMBLOR = 0.13;   // cuánto se mueve como mucho una esquina nueva, en partes de su bloque
const ESCALON = 0.3;    // en el borde de un área, un trozo de parcela más corto que esto (en partes de su bloque) ya no se parte
/** Los tonos de las parcelas (los colores, en areas-bioma.js), con lo que pesa cada uno. */
const PESOS = [0.24, 0.24, 0.2, 0.14, 0.1, 0.08];

/** Las esquinas de la rejilla, que se calculan una vez. */
class Esquinas {
  constructor() {
    this.niveles = [];
  }

  en(n, i, j) {
    if (n <= RECTO) return [i / 2 ** n, j / 2 ** n];
    const [a, b] = [i >> 1, j >> 1];
    const [imparI, imparJ] = [i & 1, j & 1];
    if (!imparI && !imparJ) return this.en(n - 1, a, b);
    const nivel = (this.niveles[n] ??= new Map());
    const clave = i * 16777216 + j;
    let p = nivel.get(clave);
    if (p) return p;
    const vecinas = [this.en(n - 1, a, b)];
    if (imparI) vecinas.push(this.en(n - 1, a + 1, b));
    if (imparJ) vecinas.push(this.en(n - 1, a, b + 1));
    if (imparI && imparJ) vecinas.push(this.en(n - 1, a + 1, b + 1));
    const lado = 1 / 2 ** n;
    p = [0, 1].map(k => vecinas.reduce((s, v) => s + v[k], 0) / vecinas.length + (azar(n, i, j, 21 + k) * 2 - 1) * TEMBLOR * lado);
    nivel.set(clave, p);
    return p;
  }
}

const area = anillo => {
  let a = 0;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) a += anillo[j][0] * anillo[i][1] - anillo[i][0] * anillo[j][1];
  return a / 2;
};

/** Un anillo recortado por el lado de una recta en que `fuera(p)` es negativo o cero (Sutherland y Hodgman). */
function cortar(anillo, fuera) {
  const salida = [];
  let a = anillo[anillo.length - 1], da = fuera(a);
  for (const b of anillo) {
    const db = fuera(b);
    if ((da > 0) !== (db > 0)) {
      const t = da / (da - db);
      salida.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    if (db <= 0) salida.push(b);
    a = b;
    da = db;
  }
  return salida;
}

/** Los anillos de un polígono recortados por unas rectas; null si no queda nada. */
function recortar(anillos, rectas) {
  const salida = [];
  for (let k = 0; k < anillos.length; k++) {
    let anillo = anillos[k];
    for (const fuera of rectas) {
      anillo = cortar(anillo, fuera);
      if (anillo.length < 3) break;
    }
    if (anillo.length < 3 || Math.abs(area(anillo)) < 1e-18) {
      if (k === 0) return null;
      continue;
    }
    salida.push(anillo);
  }
  return salida;
}

/** La superficie de unos anillos, con los agujeros descontados (van al revés). */
const total = anillos => Math.abs(anillos.reduce((s, a) => s + area(a), 0));

/** Las rectas de una caja [x0, y0, x1, y1]. */
const deCaja = ([x0, y0, x1, y1]) => [p => x0 - p[0], p => p[0] - x1, p => y0 - p[1], p => p[1] - y1];

/** Las rectas de los lados de un cuadrilátero con las esquinas en el orden de la rejilla. */
const deCuadro = esquinas => esquinas.map((a, k) => {
  const b = esquinas[(k + 1) % 4];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  return p => dy * (p[0] - a[0]) - dx * (p[1] - a[1]);
});

/** Cómo se reparte un bloque: [[u0, u1, v0, v1], …], en partes de sus lados. */
function repartir(n, i, j) {
  // Los bloques de una misma zona (4 × 4) suelen ir en la misma dirección.
  const zona = azar(n - 2, i >> 2, j >> 2, 31) < 0.5;
  const aLoLargo = azar(n, i, j, 32) < 0.78 ? zona : !zona;
  const cuantas = [3, 4, 4, 5][Math.floor(azar(n, i, j, 33) * 4)];
  const piezas = [];
  let antes = 0;
  for (let k = 0; k < cuantas; k++) {
    const hasta = k === cuantas - 1 ? 1 : (k + 1 + (azar(n, i, j, 40 + k) - 0.5) * 0.5) / cuantas;
    const corte = azar(n, i, j, 50 + k) < 0.45 ? 0.3 + 0.4 * azar(n, i, j, 60 + k) : 1;
    for (const [u0, u1] of corte === 1 ? [[0, 1]] : [[0, corte], [corte, 1]]) piezas.push(aLoLargo ? [u0, u1, antes, hasta] : [antes, hasta, u0, u1]);
    antes = hasta;
  }
  return piezas;
}

function tonoDe(x) {
  let k = 0;
  while (k < PESOS.length - 1 && x >= PESOS[k]) x -= PESOS[k++];
  return k;
}

/**
 * Las parcelas de unos polígonos que caen en la vista, en el nivel `nivel`.
 * @param {number[][][][]} poligonos  [[exterior, agujeros…], …], sin repetir el primer punto de cada anillo; los
 *   agujeros, en el sentido contrario al exterior
 * @param {number[]} vista  la caja que se ve
 * @param {(esquinas, centro, tono: number) => void} poner  recibe cada parcela, entera
 */
export function parcelas(poligonos, vista, nivel, poner) {
  const esquinas = new Esquinas();
  const n0 = Math.min(RECTO, nivel), lado0 = 2 ** n0;
  const m = 1.2 / 2 ** nivel; // una parcela puede asomar a la vista aunque su polígono no llegue a ella
  for (const poligono of poligonos) {
    const xs = poligono[0].map(p => p[0]), ys = poligono[0].map(p => p[1]);
    const minimo = l => l.reduce((a, b) => Math.min(a, b)), maximo = l => l.reduce((a, b) => Math.max(a, b));
    const [x0, y0] = [Math.max(vista[0] - m, minimo(xs)), Math.max(vista[1] - m, minimo(ys))];
    const [x1, y1] = [Math.min(vista[2] + m, maximo(xs)), Math.min(vista[3] + m, maximo(ys))];
    if (x0 >= x1 || y0 >= y1) continue;
    const borde = 0.2 / lado0;
    for (let j = Math.max(0, Math.floor((y0 - borde) * lado0)); j <= Math.min(lado0 - 1, Math.floor((y1 + borde) * lado0)); j++) {
      for (let i = Math.max(0, Math.floor((x0 - borde) * lado0)); i <= Math.min(lado0 - 1, Math.floor((x1 + borde) * lado0)); i++) bajar(n0, i, j, poligono);
    }
  }

  /** Un bloque y, por debajo, los suyos; `anillos` es lo que queda del polígono a su alrededor (null: todo dentro). */
  function bajar(n, i, j, anillos) {
    const cuadro = [esquinas.en(n, i, j), esquinas.en(n, i + 1, j), esquinas.en(n, i + 1, j + 1), esquinas.en(n, i, j + 1)];
    const margen = 0.2 / 2 ** n; // lo que pueden salirse de él las esquinas de los niveles siguientes
    const caja = [Math.min(cuadro[0][0], cuadro[3][0]) - margen, Math.min(cuadro[0][1], cuadro[1][1]) - margen,
                  Math.max(cuadro[1][0], cuadro[2][0]) + margen, Math.max(cuadro[2][1], cuadro[3][1]) + margen];
    if (caja[2] < vista[0] || caja[0] > vista[2] || caja[3] < vista[1] || caja[1] > vista[3]) return;
    if (anillos) {
      anillos = recortar(anillos, deCaja(caja));
      if (!anillos) return;
      const [entera, queda] = [(caja[2] - caja[0]) * (caja[3] - caja[1]), total(anillos)];
      if (queda < entera * 1e-6) return;           // un agujero lo ocupa entero
      if (queda > entera * (1 - 1e-6)) anillos = null; // todo dentro: ya no hay nada que recortar
    }
    if (n < nivel) {
      for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) bajar(n + 1, 2 * i + di, 2 * j + dj, anillos);
      return;
    }
    const en = (u, v) => [0, 1].map(k => (cuadro[0][k] * (1 - u) + cuadro[1][k] * u) * (1 - v) + (cuadro[3][k] * (1 - u) + cuadro[2][k] * u) * v);
    // La parcela k del bloque o, en el borde del área, sus trozos (`trozo`: 1 la entera, 2 y 3 sus mitades, 4 y 5 las
    // de la 2…), cada uno con su tono.
    const plantar = (k, trozo, u0, u1, v0, v1) => {
      const parcela = [en(u0, v0), en(u1, v0), en(u1, v1), en(u0, v1)];
      if (anillos) {
        const cubierta = recortar(anillos, deCuadro(parcela));
        const parte = cubierta ? total(cubierta) / Math.abs(area(parcela)) : 0;
        const aLoLargo = u1 - u0 >= v1 - v0;
        if (parte > 0.03 && parte < 0.97 && Math.max(u1 - u0, v1 - v0) > ESCALON) {
          const [u, v] = [(u0 + u1) / 2, (v0 + v1) / 2];
          plantar(k, 2 * trozo, u0, aLoLargo ? u : u1, v0, aLoLargo ? v1 : v);
          plantar(k, 2 * trozo + 1, aLoLargo ? u : u0, u1, aLoLargo ? v0 : v, v1);
          return;
        }
        if (parte < 0.5) return;
      }
      poner(parcela, en((u0 + u1) / 2, (v0 + v1) / 2), tonoDe(azar(n, i, j, 60 + k + 10 * trozo)));
    };
    repartir(n, i, j).forEach((sitio, k) => plantar(k, 1, ...sitio));
  }
}

// ── Cuándo se cultiva cada sitio ───────────────────────────────────────────

/** Los tamaños de las manchas en que se extienden los cultivos: niveles de la rejilla (de 35 a 2 km) y su peso. */
const MANCHAS = [[10, 1], [11, 1], [12, 0.9], [13, 0.7], [14, 0.5]];

/** Un relieve inventado y siempre igual (suma de cuadrículas de números al azar, suavizadas), entre 0 y 1. */
function ruido(x, y) {
  let suma = 0, peso = 0;
  for (const [n, p] of MANCHAS) {
    const lado = 2 ** n;
    const [i, j] = [Math.floor(x * lado), Math.floor(y * lado)];
    const suave = t => t * t * (3 - 2 * t);
    const [u, v] = [suave(x * lado - i), suave(y * lado - j)];
    const [a, b, c, d] = [azar(n, i, j, 81), azar(n, i + 1, j, 81), azar(n, i, j + 1, 81), azar(n, i + 1, j + 1, 81)];
    suma += p * ((a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v);
    peso += p;
  }
  return suma / peso;
}

/** Los valores de ruido() en muchos sitios, ordenados: para saber qué parte del mundo queda por debajo de uno. */
const MUESTRA = Float64Array.from({ length: 4096 }, (_, k) => ruido(0.3 + 0.4 * azar(1, k, 0, 91), 0.3 + 0.4 * azar(1, k, 1, 91))).sort();

/**
 * En qué momento de la expansión (de 0, al principio, a 1, al final) llegan
 * los cultivos a un punto. Se extienden por manchas que crecen, y no parcela a
 * parcela al azar, y a la mitad del tiempo cubren la mitad del terreno.
 */
export function avanceEn(x, y) {
  const r = ruido(x, y);
  let [a, b] = [0, MUESTRA.length];
  while (a < b) { const m = (a + b) >> 1; if (MUESTRA[m] < r) a = m + 1; else b = m; }
  return a / MUESTRA.length;
}

// ── Las teselas ────────────────────────────────────────────────────────────

/** La id de un rasgo: su área (posición en la lista), el paso de la expansión en que aparece y su tono. */
export const idDe = (area, paso, tono) => (area * PASOS + paso) * PESOS.length + tono;
export const deId = id => ({ area: Math.floor(id / PESOS.length / PASOS), paso: Math.floor(id / PESOS.length) % PASOS });
export const TONOS = PESOS.length;

/**
 * Las parcelas de una tesela, en el formato de MapLibre: un rasgo por cada
 * área, paso y tono, con todas las suyas.
 * @param areas  [{poligonos, caja: [x0, y0, x1, y1], cambia: si se extiende o se retira, colores y bordes: uno por tono}]
 */
export function teselaDeParcelas(areas, z, x, y) {
  const nivel = Math.min(z + BLOQUES, NIVEL_FINO);
  const lado = 2 ** z, margen = 4 / 512 / lado, bloque = 1.2 / 2 ** nivel;
  const vista = [x / lado - margen, y / lado - margen, (x + 1) / lado + margen, (y + 1) / lado + margen];
  const rasgos = new Map();
  areas.forEach(({ poligonos, caja, cambia, colores, bordes }, k) => {
    if (caja[0] > vista[2] + bloque || caja[2] < vista[0] - bloque || caja[1] > vista[3] + bloque || caja[3] < vista[1] - bloque) return;
    parcelas(poligonos, vista, nivel, (esquinas, [cx, cy], tono) => {
      const id = idDe(k, cambia ? Math.min(PASOS - 1, Math.floor(avanceEn(cx, cy) * PASOS)) : 0, tono);
      let rasgo = rasgos.get(id);
      if (!rasgo) rasgos.set(id, rasgo = { id, propiedades: { color: colores[tono], borde: bordes[tono] }, poligonos: [] });
      rasgo.poligonos.push([esquinas.map(([px, py]) => [(px * lado - x) * EXTENSION, (py * lado - y) * EXTENSION])]);
    });
  });
  return escribirTesela('parcelas', [...rasgos.values()]);
}

let areasDeTeselas = [];

/** Lo que hace el hilo con cada mensaje (ver hilo.js): {areas}, las de los datos, cada vez que cambian; {z, x, y}, las parcelas de esa tesela. */
export function atender({ areas, z, x, y }) {
  if (areas) { areasDeTeselas = areas; return undefined; }
  return { tesela: teselaDeParcelas(areasDeTeselas, z, x, y).buffer };
}
