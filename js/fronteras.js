/**
 * Fronteras históricas de la capa base. Cuatro fuentes (ver base/fronteras/):
 *
 * - historical-basemaps: los mapas del mundo de antes del 3400 a. C.
 *   (fronteras.topo.json); cada mapa se ve hasta el siguiente.
 * - Del 3400 a. C. a 1800, las fronteras cosidas (cosidas.json): Cliopatria,
 *   historical-basemaps donde Cliopatria no tiene nada y, en Europa desde
 *   1649, OpenHistoricalMap, ya encajadas unas con otras en un solo mosaico
 *   (ver fronteras-cosidas.js).
 * - OpenHistoricalMap (OHM): desde 1800, cada estado en versiones con fecha
 *   de inicio y de fin (ohm.topo.json).
 * - Rellenos: desde 1800, lo que historical-basemaps tiene como estado y OHM
 *   no cubre, año a año (rellenos.topo.json).
 *
 * Cada fuente es un TopoJSON en el que cada línea (una frontera o una costa)
 * se guarda una vez aunque la usen muchas formas. Al cargarlo, las
 * coordenadas pasan a un Float32Array, que ocupa mucha menos memoria que los
 * arrays del JSON. Todas las formas («piezas») tienen un intervalo [desde,
 * hasta) en el que se ven; los años en los que cambia algo parten el tiempo en
 * épocas, y para cada época se arma solo lo que toca: las formas (para los
 * colores, de mayor a menor: si una cae dentro de otra, la menor queda
 * encima), las fronteras entre estados (nítidas o difuminadas según su
 * precisión), los bordes contra tierra sin estado (ni costa ni frontera con
 * otro estado: en el mapa político, el color se desvanece hacia ellos) y un
 * punto por estado para su nombre.
 *
 * Correcciones propias (base/propio/fronteras.geojson del repositorio de
 * datos): una forma con la id de una de aquí la sustituye; con ocultar = si,
 * la quita; sin geometría, solo le cambia el nombre, el color o la clase; con
 * una id nueva, se añade en sus fechas.
 *
 * Sustituciones: la mancha de un elemento puede decir que representa a unas
 * formas de aquí (propiedad «sustituye» de sus geometrías). Mientras la mancha
 * se ve entera, esas formas no se dibujan: ni su color ni su nombre, y sus
 * vecinos se desvanecen hacia ellas como hacia tierra sin estado.
 *
 * Zonas (zona = si en las correcciones propias): una región redibujada con más
 * detalle. En sus años, dentro de ella no se dibuja la capa base (sus colores
 * los tapa una máscara del color de la tierra, sus líneas se recortan, y sus
 * desvanecidos y nombres no se ponen): solo las formas propias. En el borde de
 * la zona, una forma propia no dibuja su línea si fuera sigue el mismo estado:
 * así el paso de lo redibujado a la capa base no tiene costura.
 *
 * Los bordes contra tierra sin estado van además como puntos, cada
 * PASO_FRENTE_KM: el mapa político los dibuja como un mapa de calor del color
 * de la tierra, que desvanece el color del estado hacia el borde (js/mapa.js).
 *
 * Lo que no era un estado (pueblos, culturas, ciudades sin gobierno común,
 * imperios de las estepas, zonas de influencia: la `clase` de cada pieza, ver
 * CLASES) no lleva ni línea ni color, sino una trama que se apaga hacia su borde
 * (trama.js, en teselas que se pintan aquí). Para los estados que tiene al lado,
 * es tierra sin estado. Una forma propia puede llevar también su `clase`.
 */

import { mezclar } from './colores.js';
import { cajaDeGeometria, listaDeCambios } from './encuadre.js';
import { historico, leerFecha, periodo } from './fechas.js';
import { Cosidas, MAR, SIN_ESTADO } from './fronteras-cosidas.js';
import { SIEMPRE_ANTES, SIEMPRE_DESPUES } from './tiempo.js';
import { Aviso, Fallo } from './fallos.js';
import { cajasSeTocan, lineaFueraDe, poligonoEnCaja, poligonosDe, prepararZona, puntoEnPoligonos, puntoEnZona, tramoEnBorde } from './recorte.js';
import { ejeParaNombre, pintarTrama, prepararTrama, prepararZonaDeTrama } from './trama.js';
import { LADO_MINIMO, aligerar, areaKm2, enTrozo, partir, prepararIslas, repetirNombre } from './trozos.js';
import { sitiosDeFranja } from './franjas.js';

/** Paleta suave, a juego con el papel del mapa; los importadores reparten estos 8 colores. */
// Sin azules: en tierra se confundirían con el mar.
export const PALETA = ['#d9b38c', '#a9c4a0', '#c9a3b8', '#bcbd80', '#e0c47a', '#a9a5dc', '#d4a59a', '#9ccfc0'];

/**
 * Qué era una entidad (herramientas/clases.csv; las fuentes la guardan con su número en esta lista). El primero, el único
 * con línea y color. El nombre de una confederación (o un imperio de las estepas) y el de una zona de influencia se
 * escriben como el de un estado; los demás, en cursiva y a lo largo de su territorio.
 */
export const CLASES = ['estado', 'confederacion', 'influencia', 'pueblo', 'cultura', 'ciudades'];
const ESTADO = 0, COMO_ESTADO = new Set([0, 1, 2]);
const VACIO = { type: 'FeatureCollection', features: [] };
const TODO_EL_MUNDO = [-180, -90, 180, 90];
/** Columnas de la tabla de nombres: inglés (el original), español y alemán. Otros idiomas usan el inglés. */
const COLUMNA = { en: 0, es: 1, de: 2 };
const HB = 0, RELLENO = 1, OHM = 2, COSIDA = 3; // fuentes
/** De qué color es la trama de lo que no era un estado: sobre los biomas, sepia; en el mapa político, el de su color, oscurecido. */
const SEPIA = '#543a2b', TINTAS = PALETA.map(color => [mezclar(color, SEPIA, 0.5), 0.55]);
/** Cuántas tramas se guardan: MapLibre puede estar pidiendo aún teselas de la de antes. */
const GUARDAR_TRAMAS = 8;
/** Un trozo de menos de esto (la raíz de su superficie, en km) no repite el nombre a lo largo, por alargado que sea (franjas.js). */
const LADO_FRANJA = 100;

/** Arcos de un TopoJSON cuantizado → un Float32Array con todos los puntos en grados y dónde empieza cada arco. */
function decodificar(topo) {
  const { scale: [sx, sy], translate: [tx, ty] } = topo.transform;
  let total = 0;
  for (const arco of topo.arcs) total += arco.length;
  const coords = new Float32Array(total * 2);
  const inicio = new Uint32Array(topo.arcs.length + 1);
  let k = 0;
  topo.arcs.forEach((arco, i) => {
    inicio[i] = k / 2;
    let x = 0, y = 0;
    for (const [dx, dy] of arco) {
      x += dx; y += dy;
      coords[k++] = x * sx + tx;
      coords[k++] = y * sy + ty;
    }
  });
  inicio[topo.arcs.length] = k / 2;
  return { coords, inicio };
}

/**
 * Una lista de enteros con las tiradas de seguidos abreviadas (ver rangos() en
 * herramientas/fronteras_comun.py): [5, -3, 12, -1] → [5, 6, 7, 8, 12, 13].
 */
export function expandir(lista) {
  const salida = [];
  for (const x of lista) {
    if (x >= 0) salida.push(x);
    else for (let k = 0, ultimo = salida[salida.length - 1]; k < -x; k++) salida.push(ultimo + k + 1);
  }
  return salida;
}

/** Un bitset en base64 (un bit por arco) → función arco → si está puesto. */
function bits(base64) {
  const bytes = Uint8Array.from(atob(base64 || ''), c => c.charCodeAt(0));
  return k => ((bytes[k >> 3] ?? 0) >> (k & 7)) & 1;
}

/** Si una pieza sale de historical-basemaps, para lo que otra fuente no tiene (o es uno de los pueblos de la Antigüedad). */
const esRelleno = ({ fuente, id }) => fuente === RELLENO || (fuente === COSIDA && !/^(clio|ohm)-/.test(id));

/** Índices de arco de una geometría de TopoJSON (sin el signo del sentido). */
function arcosDe(g) {
  const salida = [];
  const pila = [g.arcs || []];
  while (pila.length) {
    const x = pila.pop();
    if (typeof x === 'number') salida.push(x >= 0 ? x : ~x);
    else pila.push(...x);
  }
  return salida;
}

export class Fronteras {
  /** @param {string} base  URL de la app (donde está base/fronteras/) */
  constructor(base) {
    this.base = base;
    this.cache = new Map(); // épocas ya armadas (las últimas)
    this.tramas = new Map(); // versión → lo que hace falta para pintar la trama de esos años (tramaDe)
    this.rotulos = new Map(); // los nombres de los pueblos ya colocados (rotulo)
    // De una forma que sigue igual de un año a otro (fronteras-cosidas.js devuelve la misma lista), sin repetir las cuentas:
    this.rotulosDe = new WeakMap(); // dónde va su nombre
    this.trozosDe = new WeakMap(); // sus trozos, por si alguno lo repite (trozos)
    this.trozosFijos = new Map(); // lo mismo de las que no cambian nunca, por su posición en this.piezas
    this.trozosDePoligono = new Map(); // huella de un polígono → sus trozos
    this.islas = { islas: [], costa: [] }; // las de hoy (prepararIslas)
    this.repetidosDe = new Map(); // nombre → los últimos que repitió (repetidos)
    this.preparadas = new WeakMap(); // lo que hace falta para su trama
    this.revision = 0; // cuántas veces se han puesto las correcciones propias
    this.propias = [];
    this.nombresPropios = [];
    this.ocultas = new Set();
    this.renombradas = new Map();
    this.recoloreadas = new Map();
    this.reclasificadas = new Map();
    this.sustitucionesCrudas = [];
    this.sustituciones = []; // [{ids: Set, desde, hasta}]
    this.zonas = []; // [{id, desde, hasta, poligonos, lados, caja}] (ver recorte.js)
    this.nombresSustituidas = {}; // forma del elemento → nombres de lo que sustituye (para su panel)
    this.nombresDePropias = new Map(); // id de una forma propia → sus nombres
    this.avisos = [];
  }

  async cargar() {
    const tierra = this.cargarTierra(); // a la vez que lo demás
    const leer = archivo => fetch(`${this.base}base/fronteras/${archivo}`).then(r => {
      if (!r.ok) throw new Error(`${archivo}: ${r.status}`);
      return r.json();
    });
    const [topoHb, indice, topoRellenos, topoOhm, indiceOhm, cosidas] = await Promise.all(
      ['fronteras.topo.json', 'indice.json', 'rellenos.topo.json', 'ohm.topo.json', 'ohm-indice.json', 'cosidas.json'].map(leer));
    this.fuentes = [topoHb, topoRellenos, topoOhm, cosidas].map(decodificar);
    this.costa = [bits(indice.costa), bits(indice.rellenos.costa), bits(indiceOhm.costa)];
    // Líneas de OHM junto a la costa con otros estados al lado (de otros años o pequeños): son costa si en el año que se
    // ve no hay ninguno.
    this.costaPosible = bits(indiceOhm.costaPosible);
    const tabla = (objeto, abreviada = false) => new Map(Object.entries(objeto || {}).map(([k, v]) => [Number(k), abreviada ? expandir(v) : v]));
    // Arcos de los rellenos que van por líneas de OHM (arco → esas líneas): esa frontera la dibuja OHM, y el relleno solo
    // si OHM no.
    this.costuras = tabla(indice.rellenos.costuraOhm, true);
    // Arcos de OHM dentro de otro estado, con líneas de otro estado al lado (arco → esos arcos) y con rellenos pegados;
    // e indice: versión i de OHM → su posición en this.piezas.
    this.ohm = { dentro: tabla(indiceOhm.dentro), paralelos: tabla(indiceOhm.paralelos, true), junto: tabla(indice.rellenos.juntoOhm), indice: [] };
    this.fuente = indice.fuente;
    this.instantaneas = indice.instantaneas; // los mapas de historical-basemaps: {objeto, anio, inicio}
    // Una sola tabla de nombres: los de historical-basemaps y, detrás, los de OHM y los de las cosidas.
    this.nombres = indice.nombres.concat(indiceOhm.nombres, cosidas.nombres);
    const desplazamiento = indice.nombres.length;
    const desplazamientoCosidas = desplazamiento + indiceOhm.nombres.length;
    this.etiquetasHb = indice.etiquetas;
    const claseHb = n => (n === undefined ? ESTADO : Number(indice.clases[n]));

    // Todas las formas, con el intervalo en que se ven.
    this.piezas = [];
    const fin = indice.hasta ?? SIEMPRE_DESPUES;
    indice.instantaneas.forEach((inst, i) => {
      const hasta = Math.min(indice.instantaneas[i + 1]?.inicio ?? fin, fin);
      for (const g of topoHb.objects[inst.objeto].geometries) {
        // Una corrección puede acortar las fechas de una forma (los neandertales del mapa del 123 000 a. C. no llegan
        // al 10 000 a. C.; ver herramientas/fronteras_correcciones.csv).
        const pr = g.properties;
        this.piezas.push({ fuente: HB, g, id: g.id, desde: Math.max(inst.inicio, pr.d ?? inst.inicio), hasta: Math.min(hasta, pr.h ?? hasta), n: pr.n, p: pr.p, c: pr.c, clase: claseHb(pr.n), objeto: inst.objeto });
      }
    });
    this.indiceRelleno = []; // relleno i → su posición en this.piezas
    topoRellenos.objects.rellenos?.geometries.forEach((g, i) => {
      const pr = g.properties;
      this.indiceRelleno[i] = this.piezas.length;
      this.piezas.push({ fuente: RELLENO, g, id: g.id, desde: pr.d, hasta: pr.h ?? SIEMPRE_DESPUES, n: pr.n, p: pr.p, c: pr.c, clase: claseHb(pr.n), i, etiqueta: indice.rellenos.etiquetas[i] });
    });
    Object.values(topoOhm.objects)[0].geometries.forEach((g, i) => {
      const pr = g.properties;
      this.ohm.indice[i] = this.piezas.length;
      this.piezas.push({
        fuente: OHM, g, id: g.id, desde: pr.d, hasta: pr.h ?? SIEMPRE_DESPUES, n: pr.n + desplazamiento, p: pr.p, c: pr.c, clase: ESTADO, i,
        etiqueta: indiceOhm.etiquetas[i], porTiempo: indiceOhm.etiquetasPorTiempo?.[i],
      });
    });
    this.cosidas = new Cosidas(cosidas, this.fuentes[COSIDA]);
    const cajas = this.cosidas.cajas();
    this.primeraCosida = this.piezas.length; // la pieza i de las cosidas es this.piezas[primeraCosida + i]
    // Un miembro que se llama como su agrupación («Kingdom of France» en «(Kingdom of France)») no escribe su nombre (sinNombre).
    for (const pieza of this.cosidas.piezas) this.piezas.push({ ...pieza, fuente: COSIDA, n: pieza.n + desplazamientoCosidas, caja: cajas[pieza.i], vista: this.cosidas.vistas[pieza.i], arcos: [] });
    // Nombres de las agrupaciones de Cliopatria (no tienen forma propia: la cubren sus miembros). Su id
    // («clio-grupo-…») sirve para renombrarlas u ocultarlas desde las correcciones.
    this.agrupaciones = cosidas.agrupaciones.map(([desde, hasta, n, lon, lat, z, tam, id]) => ({ desde, hasta, n: n + desplazamientoCosidas, lon, lat, z, tam, id }));
    this.agrupacionDeId = new Map(this.agrupaciones.filter(g => g.id).map(g => [g.id, g]));
    for (const pieza of this.piezas) {
      if (pieza.g) pieza.arcos = arcosDe(pieza.g);
      pieza.tam = pieza.etiqueta?.[3] ?? 0;
    }
    // Las piezas que se ven, con su caja: a unas pocas las tapan otras del todo, y no la tienen.
    const seVen = this.piezas.map(p => [p, this.cajaDePieza(p)]).filter(([, [oeste, , este]]) => oeste <= este);
    // Las épocas: entre dos de estos años no cambia nada (las sustituciones añaden los suyos: prepararPropias).
    this.cortesBase = Float64Array.from(new Set([...seVen.map(([p]) => p), ...this.agrupaciones].flatMap(p => [p.desde, p.hasta])
      .filter(t => t > SIEMPRE_ANTES && t < SIEMPRE_DESPUES))).sort();
    this.cortes = this.cortesBase;
    // Y dónde: cada pieza, en su caja; el nombre de una agrupación, en su punto.
    this.cambiosBase = [...seVen.flatMap(([p, caja]) => this.cambiosEn(p, caja)), ...this.agrupaciones.flatMap(g => this.cambiosEn(g, [g.lon, g.lat, g.lon, g.lat]))];
    this.cambios = listaDeCambios(this.cambiosBase.slice());
    // Dónde está cada id (una forma de OHM o un relleno pueden ser varias piezas, en distintos años).
    this.piezasDeId = new Map();
    this.piezas.forEach((pieza, k) => {
      if (!pieza.id) return;
      if (!this.piezasDeId.has(pieza.id)) this.piezasDeId.set(pieza.id, []);
      this.piezasDeId.get(pieza.id).push(k);
    });
    await tierra;
    this.prepararPropias();
  }

  /**
   * La tierra de hoy (Natural Earth) y las costas locales de cada época: para
   * saber qué islas junta una forma (trozos), y para que las líneas de las formas
   * propias no vayan por el mar (ahí el mar las tapa, pero de lejos, anchas y
   * difuminadas, asomarían por la costa; la capa base lo resuelve al importar: sus
   * líneas de costa no se dibujan) y sus nombres caigan en tierra. Si no se pueden
   * leer, esas líneas se dibujan todas.
   */
  async cargarTierra() {
    const leer = ruta => fetch(`${this.base}${ruta}`).then(r => (r.ok ? r.json() : null)).catch(() => null);
    const [tierra, costas] = await Promise.all([leer('base/fisica/tierra.geojson'), leer('base/aguas/costas.geojson')]);
    this.tierra = tierra ? indiceDeFormas(tierra.features || []) : null;
    this.islas = prepararIslas(tierra?.features || []);
    this.costasLocales = (costas?.features || []).filter(f => ['tierra', 'mar'].includes(f.properties?.tipo) && poligonosDe(f.geometry).length)
      .map(f => ({ tipo: f.properties.tipo, desde: f.properties.desde ?? SIEMPRE_ANTES, hasta: f.properties.hasta ?? SIEMPRE_DESPUES, ...prepararZona(f.geometry) }));
    this.enTierraHoy = new Map(); // punto → si es tierra hoy (la tierra no cambia: se guarda)
  }

  /** Si el punto es tierra en el año t (las costas locales de entonces, o la de hoy); sin la tierra cargada, sí. */
  enTierra(x, y, t) {
    if (!this.tierra) return true;
    for (const c of this.costasLocales) {
      if (c.desde <= t && t < c.hasta && puntoEnZona(x, y, c)) return c.tipo === 'tierra';
    }
    const clave = `${Math.round(x * 1e4)},${Math.round(y * 1e4)}`;
    if (!this.enTierraHoy.has(clave)) this.enTierraHoy.set(clave, this.tierra.contiene(x, y));
    return this.enTierraHoy.get(clave);
  }

  /** Número de la época del año astronómico t: cuántos cambios hay hasta t (incluido). */
  epoca(t) {
    let a = 0, b = this.cortes.length;
    while (a < b) {
      const m = (a + b) >> 1;
      if (this.cortes[m] <= t) a = m + 1; else b = m;
    }
    return a;
  }

  /** Las filas de una lista de cambios (encuadre.js) de algo que se ve en [desde, hasta) dentro de una caja. */
  cambiosEn({ desde, hasta }, caja) { return [desde, hasta].filter(t => t > SIEMPRE_ANTES && t < SIEMPRE_DESPUES).map(t => [t, ...caja]); }

  /** La caja [oeste, sur, este, norte] de una pieza, de los puntos de sus líneas (sin armar su forma). */
  cajaDePieza(pieza) {
    if (pieza.caja) return pieza.caja;
    const { coords, inicio } = this.fuentes[pieza.fuente];
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const a of pieza.arcos) {
      for (let j = inicio[a]; j < inicio[a + 1]; j++) {
        const x = coords[2 * j], y = coords[2 * j + 1];
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    return (pieza.caja = [x0, y0, x1, y1]);
  }

  /** Qué era una pieza (su número en CLASES): lo que dice la capa base o, si la hay, una corrección propia. */
  claseDe(pieza) { return this.reclasificadas.get(pieza.id) ?? pieza.clase; }

  /** Años [desde, hasta) en que se ve alguna pieza con esa id. */
  rango(id) {
    const piezas = this.piezasDeId.get(id).map(k => this.piezas[k]);
    return [Math.min(...piezas.map(p => p.desde)), Math.max(...piezas.map(p => p.hasta))];
  }

  /** Puntos de un arco de una fuente (con su sentido: los índices negativos van al revés). */
  arco(fuente, i) {
    const { coords, inicio } = this.fuentes[fuente];
    const k = i >= 0 ? i : ~i;
    const puntos = [];
    for (let j = inicio[k]; j < inicio[k + 1]; j++) puntos.push([coords[2 * j], coords[2 * j + 1]]);
    return i >= 0 ? puntos : puntos.reverse();
  }

  anillo(fuente, arcos) {
    const puntos = [];
    for (const i of arcos) {
      const tramo = this.arco(fuente, i);
      puntos.push(...(puntos.length ? tramo.slice(1) : tramo)); // cada arco empieza donde acabó el anterior
    }
    return puntos;
  }

  /** La forma de una pieza; la de una cosida depende del año (cambia si lo hace un vecino). */
  geometria(pieza, t) {
    const { g, fuente } = pieza;
    if (fuente === COSIDA) {
      const coordinates = this.cosidas.formas(t).get(pieza.i);
      return coordinates?.length ? { type: 'MultiPolygon', coordinates } : null;
    }
    if (g.type === 'Polygon') return { type: 'Polygon', coordinates: g.arcs.map(a => this.anillo(fuente, a)) };
    if (g.type === 'MultiPolygon') return { type: 'MultiPolygon', coordinates: g.arcs.map(p => p.map(a => this.anillo(fuente, a))) };
    return null;
  }

  /**
   * Lo que se ve en el año t: el GeoJSON de las formas (los estados, con su
   * color), las líneas (fronteras nítidas, difusas y bordes contra tierra sin
   * estado) y los puntos para los nombres (en todos los idiomas); y qué trama es
   * la de lo que no era un estado, para pedir sus teselas (tramaDe, tesela).
   */
  mapa(t, idiomas) {
    const clave = this.epoca(t);
    if (this.cache.has(clave)) return this.cache.get(clave);
    const visibles = [], ocultas = new Set(); // ocultas: las formas que ha ocultado o sustituido una corrección propia
    // Las que sustituye la mancha de un elemento en este año: no se dibujan, pero cuentan como tierra sin estado (sus
    // vecinos se desvanecen hacia ellas).
    const sustituidas = new Set();
    for (const s of this.sustituciones) if (s.desde <= t && t < s.hasta) s.ids.forEach(id => sustituidas.add(id));
    this.piezas.forEach((pieza, k) => {
      if (!(pieza.desde <= t && t < pieza.hasta)) return;
      if (this.ocultas.has(pieza.id)) ocultas.add(k);
      else if (!sustituidas.has(pieza.id)) visibles.push(k);
    });

    // Lo que no era un estado va aparte, con su trama; para los estados que tiene al lado, ahí no hay ninguno.
    const deEstado = k => this.claseDe(this.piezas[k]) === ESTADO, estados = visibles.filter(deEstado), demas = visibles.filter(k => !deEstado(k));
    // Formas: de mayor a menor, para que la menor quede encima si una cae dentro de otra (en OHM pasa: los Estados
    // Confederados dentro de los Estados Unidos, una ocupación, una reclamación…).
    const formas = [], conArea = new Map(), sinEstado = new Map(); // conArea: cada pieza que se ve y su forma; sinEstado: las de los demás
    for (const k of demas) {
      const geometry = this.geometria(this.piezas[k], t);
      if (!geometry) continue;
      conArea.set(k, geometry);
      sinEstado.set(k, geometry);
    }
    for (const k of [...estados].sort((a, b) => this.piezas[b].tam - this.piezas[a].tam)) {
      const pieza = this.piezas[k];
      if (pieza.n === undefined) continue; // las tierras sin estado no se colorean
      const geometry = this.geometria(pieza, t);
      if (!geometry) continue; // de una cosida puede no quedar nada: otras la tapan
      conArea.set(k, geometry);
      formas.push({ type: 'Feature', properties: { id: pieza.id, c: this.recoloreadas.get(pieza.id) ?? pieza.c ?? 0, ...(pieza.fuente === COSIDA ? { cosida: true } : {}) }, geometry });
    }

    const { nitidas, difusas, frentes, rios } = this.cosidas.tiene(t) ? this.lineasCosidas(t, estados, ocultas) : this.lineasSueltas(estados, ocultas);
    // Las zonas de este año: dentro, nada de la capa base (las líneas se recortan; los colores los tapa la máscara).
    const zonas = this.zonas.filter(z => z.desde <= t && t < z.hasta);
    const fuera = lista => (zonas.length ? lista.flatMap(l => lineaFueraDe(l, zonas)) : lista);
    const propias = this.lineasPropias(t, zonas, visibles);
    const lineasFrente = fuera(unirLineas(frentes));
    const lineas = { type: 'FeatureCollection', features: [
      { type: 'Feature', properties: { tipo: 'nitida' }, geometry: { type: 'MultiLineString', coordinates: [...fuera(unirLineas(nitidas)), ...propias.nitidas] } },
      { type: 'Feature', properties: { tipo: 'difusa' }, geometry: { type: 'MultiLineString', coordinates: [...fuera(unirLineas(difusas)), ...propias.difusas] } },
      { type: 'Feature', properties: { tipo: 'frente' }, geometry: { type: 'MultiLineString', coordinates: lineasFrente } },
      { type: 'Feature', properties: { tipo: 'frente-puntos' }, geometry: { type: 'MultiPoint', coordinates: puntosDeFrente(lineasFrente) } },
      // Las que van por un río, otra vez, para dibujarlas también encima de él. Un borde así no se desvanece: se sabe dónde está.
      ...['frontera', 'frente'].filter(tipo => rios?.[tipo].length).map(tipo => ({
        type: 'Feature', properties: { tipo: `rio-${tipo}` }, geometry: { type: 'MultiLineString', coordinates: fuera(unirLineas(rios[tipo])) },
      })),
    ] };

    // Nombres: en los mapas de historical-basemaps, uno por estado (si alguna de sus formas se ve);
    // después, uno por pieza (en lo que queda de ella si tiene otro estado dentro) y uno por agrupación; pero no en
    // un relleno si otra fuente tiene a la vez un estado que se llama igual.
    const puntos = [];
    const conForma = new Set(visibles.map(k => this.piezas[k].n));
    const renombres = new Map(visibles.filter(k => this.renombradas.has(this.piezas[k].id)).map(k => [this.piezas[k].n, this.renombradas.get(this.piezas[k].id)]));
    const objeto = visibles.map(k => this.piezas[k]).find(p => p.fuente === HB)?.objeto;
    // Uno por estado (y por cada parte muy grande); si el mapa tiene formas con fechas propias, cada uno con los años
    // en que vale (d, h): Homo sapiens no se escribe en Europa antes de que llegue.
    for (const [lon, lat, n, z, tam, d, h] of this.etiquetasHb[objeto] || []) {
      if (!conForma.has(n) || (d !== undefined && !(d <= t && t < h))) continue;
      const suya = [...sinEstado].find(([k, g]) => this.piezas[k].n === n && puntoEnPoligonos(lon, lat, poligonosDe(g)));
      puntos.push({ lon, lat, n, z, tam, ...(suya ? this.rotulo(...suya, [lon, lat]) : {}) });
    }
    const nombreEs = pieza => pieza.n === undefined ? null : this.nombres[pieza.n][1];
    const enPrincipal = new Set(visibles.filter(k => this.piezas[k].fuente !== HB && !esRelleno(this.piezas[k])).map(k => nombreEs(this.piezas[k])));
    for (const grupo of this.agrupaciones) {
      if (grupo.desde <= t && t < grupo.hasta) {
        enPrincipal.add(this.nombres[grupo.n][1]);
        if (!this.ocultas.has(grupo.id) && !sustituidas.has(grupo.id)) puntos.push({ ...grupo, renombre: this.renombradas.get(grupo.id) });
      }
    }
    for (const k of visibles) {
      const pieza = this.piezas[k];
      if (pieza.fuente === HB || pieza.sinNombre || !conArea.has(k)) continue;
      if (esRelleno(pieza) && enPrincipal.has(nombreEs(pieza))) continue;
      let etiqueta = pieza.etiqueta;
      for (const alternativa of pieza.porTiempo || []) {
        if (alternativa[0] <= t && t < (alternativa[1] ?? SIEMPRE_DESPUES)) etiqueta = alternativa.length > 2 ? alternativa.slice(2) : null;
      }
      const rotulo = sinEstado.has(k) ? this.rotulo(k, sinEstado.get(k), etiqueta) : {};
      if (etiqueta || rotulo.z !== undefined) puntos.push({ lon: etiqueta?.[0], lat: etiqueta?.[1], n: pieza.n, z: etiqueta?.[2], tam: etiqueta?.[3], ...rotulo });
    }
    puntos.push(...this.repetidos(puntos, conArea));
    const nombres = puntos.filter(({ lon, lat }) => !zonas.some(zona => puntoEnZona(lon, lat, zona))).map(({ lon, lat, n, z, tam, renombre, giro, largo, otra }) => ({
      type: 'Feature',
      properties: {
        z, tam, ...(giro === undefined ? {} : { giro, largo }), ...(otra ? { otra } : {}),
        ...Object.fromEntries(idiomas.map(codigo => [`nombre_${codigo}`, this.nombres[n][COLUMNA[codigo] ?? 0]])),
        ...(renombres.get(n) || {}),
        ...(renombre || {}),
      },
      geometry: { type: 'Point', coordinates: [lon, lat] },
    }));

    // La máscara de cada zona: tapa los colores de la capa base (debajo de los de las formas propias).
    for (const zona of zonas) formas.push({ type: 'Feature', properties: { mascara: true }, geometry: { type: 'MultiPolygon', coordinates: zona.poligonos } });
    const resultado = {
      formas: { type: 'FeatureCollection', features: formas }, lineas, nombres: { type: 'FeatureCollection', features: nombres }, trama: this.tramaDe(t, sinEstado, visibles, ocultas, zonas, propias.pueblos),
    };
    this.cache.set(clave, resultado);
    if (this.cache.size > 6) this.cache.delete(this.cache.keys().next().value);
    return resultado;
  }

  /**
   * Cómo se escribe el nombre de lo que no era un estado: si no va como el de uno
   * (COMO_ESTADO), a lo largo de su territorio: {lon, lat, giro, largo} (ver
   * ejeParaNombre, en trama.js). Los pueblos de la Antigüedad no traen calculado
   * dónde va: se busca aquí, en lo que se ve de cada uno ({…, z, tam}).
   * @param {number} k  su posición en this.piezas
   * @param {number[]|null} etiqueta  dónde va, si se sabe: [lon, lat, …]
   */
  rotulo(k, geometria, etiqueta) {
    const clase = this.claseDe(this.piezas[k]);
    if (etiqueta && COMO_ESTADO.has(clase)) return {};
    const poligonos = poligonosDe(geometria), guardado = this.rotulosDe.get(poligonos);
    if (guardado?.clase === clase && guardado.lon === etiqueta?.[0]) return guardado.rotulo;
    const clave = `${k}|${clase}|${etiqueta?.[0]}|${poligonos.map(([borde]) => `${borde.length},${borde[0]},${borde[borde.length >> 1]}`).join(';')}`;
    if (!this.rotulos.has(clave)) {
      // Con los contornos aligerados: para un nombre sobra detalle, y son muchos.
      const ligeros = poligonos.map(p => p.map(anillo => aligerar(anillo)));
      let punto = etiqueta, mas = {};
      if (!punto) {
        const { coordenadas, z, tam } = puntoParaNombre({ type: 'MultiPolygon', coordinates: ligeros }, null, true);
        punto = coordenadas;
        mas = { lon: punto[0], lat: punto[1], z, tam };
      }
      const suyo = !COMO_ESTADO.has(clase) && ligeros.find(p => puntoEnPoligonos(punto[0], punto[1], [p]));
      if (this.rotulos.size > 2000) this.rotulos.clear();
      this.rotulos.set(clave, { ...mas, ...(suyo ? ejeParaNombre(suyo, punto) : COMO_ESTADO.has(clase) ? {} : { giro: 0, largo: 0 }) });
    }
    const rotulo = this.rotulos.get(clave);
    this.rotulosDe.set(poligonos, { clase, lon: etiqueta?.[0], rotulo });
    return rotulo;
  }

  /**
   * Los trozos de una forma (trozos.js) en los que cabría su nombre. Dónde iría
   * en cada uno se busca cuando hace falta (repetidos).
   */
  trozos(k, geometria) {
    const poligonos = poligonosDe(geometria), cosida = this.piezas[k].fuente === COSIDA, [guardados, clave] = cosida ? [this.trozosDe, poligonos] : [this.trozosFijos, k];
    if (!guardados.has(clave)) {
      guardados.set(clave, poligonos.flatMap(p => {
        // Cuando cambia un vecino, la forma es otra, pero casi todos sus polígonos siguen igual.
        const [borde] = p, huella = `${p.length},${borde.length},${borde[0]},${borde[borde.length >> 1]}`;
        if (!this.trozosDePoligono.has(huella)) {
          if (this.trozosDePoligono.size > 20000) this.trozosDePoligono.clear();
          // Las de OpenHistoricalMap siguen la costa y las de antes del 3400 a. C. son de otra costa: solo hay que partir las cosidas.
          this.trozosDePoligono.set(huella, partir(p, cosida ? this.islas : { islas: [], costa: [] }).filter(({ lado }) => lado >= LADO_MINIMO));
        }
        return this.trozosDePoligono.get(huella);
      }));
    }
    return guardados.get(clave);
  }

  /**
   * El nombre, otra vez, en cada trozo suelto que no lo tiene dentro (Cartago en
   * Sicilia): puntos como los de `puntos`. Los de un nombre se guardan: casi
   * siempre son los mismos en el año siguiente.
   * @param {object[]} puntos  los nombres que ya hay
   * @param {Map<number, object>} conArea  las piezas que se ven y su forma
   */
  repetidos(puntos, conArea) {
    const nombre = n => this.nombres[n][1], escritos = new Map(), formas = new Map();
    const apuntar = (mapa, clave, x) => (mapa.get(clave) ?? mapa.set(clave, []).get(clave)).push(x);
    for (const p of puntos) apuntar(escritos, nombre(p.n), p);
    for (const [k, geometria] of conArea) apuntar(formas, nombre(this.piezas[k].n), { k, trozos: this.trozos(k, geometria) });
    return [...formas].flatMap(([suyo, lista]) => {
      const suyos = escritos.get(suyo) || [], antes = this.repetidosDe.get(suyo);
      const iguales = (a, b, igual) => a.length === b.length && a.every((x, i) => igual(x, b[i]));
      if (antes && iguales(lista, antes.lista, (a, b) => a.k === b.k && a.trozos === b.trozos) && iguales(suyos, antes.suyos, (a, b) => a.lon === b.lon && a.lat === b.lat)) return antes.salida;
      const salida = nombresSueltos(lista.flatMap(({ k, trozos }) => trozos.map(trozo => ({ trozo, recto: COMO_ESTADO.has(this.claseDe(this.piezas[k])), n: this.piezas[k].n }))), suyos,
        antes?.lista.flatMap(({ trozos }) => trozos));
      this.repetidosDe.set(suyo, { lista, suyos, salida });
      return salida;
    });
  }

  /**
   * La trama del año t: lo que hace falta para pintar sus teselas (trama.js) se
   * queda en this.tramas, y aquí se devuelve su versión, un número que solo
   * cambia si cambia algo en ella (0: no hay nada que pintar).
   *
   * Cada uno se apaga hacia sus líneas contra tierra sin estado o contra otro que
   * tampoco lo era, pero no contra un estado ni contra el mar, donde sí se sabe
   * hasta dónde llegaba. Tampoco donde lo de al lado lo ha redibujado una
   * corrección propia. `propios` son las formas propias que tampoco eran un
   * estado, con sus bordes (lineasPropias).
   */
  tramaDe(t, sinEstado, visibles, ocultas, zonas, propios) {
    if (!sinEstado.size && !propios.size) return 0;
    const bordes = new Map([...sinEstado.keys()].map(k => [k, []]));
    let version = 2166136261;
    const apuntar = x => { version = Math.imul(version ^ x, 16777619) >>> 0; };
    const seVen = new Set(visibles.filter(k => this.piezas[k].n !== undefined)), nombre = k => this.nombres[this.piezas[k].n][1];
    const seApaga = (k, otros) => !otros.some(o => ocultas.has(o) || (seVen.has(o) && (!sinEstado.has(o) || nombre(o) === nombre(k))));
    const huellas = new Map(); // de los bordes de cada uno
    const poner = (k, fuente, arco, apaga) => {
      const linea = 8 * arco + 2 * fuente + apaga;
      apuntar(k); apuntar(linea);
      huellas.set(k, Math.imul((huellas.get(k) || 0) ^ linea, 16777619) + 1);
      if (apaga) bordes.get(k).push(this.arco(fuente, arco));
    };
    if (this.cosidas.tiene(t)) {
      this.cosidas.enElAnio(t, (arco, ...lados) => {
        const piezas = lados.map(i => (i >= 0 ? this.primeraCosida + i : i));
        piezas.forEach((k, j) => {
          if (!sinEstado.has(k)) return;
          const otro = lados[1 - j];
          poner(k, COSIDA, arco, otro !== MAR && !this.cosidas.oculta(arco) && seApaga(k, otro >= 0 ? [piezas[1 - j]] : []));
        });
      });
    } else {
      const deLinea = new Map(), clave = (fuente, arco) => 4 * arco + fuente; // línea → las formas que la tienen
      for (const k of [...visibles, ...ocultas]) {
        for (const a of this.piezas[k].arcos) {
          const c = clave(this.piezas[k].fuente, a);
          if (deLinea.has(c)) deLinea.get(c).push(k); else deLinea.set(c, [k]);
        }
      }
      for (const k of sinEstado.keys()) {
        const { fuente, arcos } = this.piezas[k];
        for (const a of arcos) {
          const deOhm = fuente === RELLENO ? (this.costuras.get(a) || []).flatMap(b => deLinea.get(clave(OHM, b)) || []) : [];
          poner(k, fuente, a, !this.costa[fuente](a) && seApaga(k, [...deLinea.get(clave(fuente, a)).filter(o => o !== k), ...deOhm]));
        }
      }
    }
    for (const { id } of [...zonas, ...[...propios.keys()].map(f => f.properties)]) for (const letra of id) apuntar(letra.charCodeAt(0));
    apuntar(this.revision); // las zonas, las formas propias y los colores cambian con las correcciones propias
    version ||= 1;
    if (!this.tramas.has(version)) {
      // Lo de un pueblo que sigue igual que en el año de antes, tal como está.
      const preparado = (k, poligonos) => {
        const c = this.recoloreadas.get(this.piezas[k].id) ?? this.piezas[k].c ?? 0, huella = huellas.get(k), antes = this.preparadas.get(poligonos);
        if (antes?.c === c && antes.huella === huella) return antes.trama;
        const trama = prepararTrama(poligonos, bordes.get(k), c);
        this.preparadas.set(poligonos, { c, huella, trama });
        return trama;
      };
      this.tramas.set(version, {
        pueblos: [...sinEstado].map(([k, geometria]) => preparado(k, poligonosDe(geometria))),
        zonas: zonas.map(zona => prepararZonaDeTrama(zona.poligonos)),
        propios: [...propios].map(([f, suyos]) => prepararTrama(poligonosDe(f.geometry), suyos, f.properties.c)),
      });
      if (this.tramas.size > GUARDAR_TRAMAS) this.tramas.delete(this.tramas.keys().next().value);
    }
    return version;
  }

  /**
   * Una tesela de la trama, como ImageBitmap.
   * @param {number} pedido.version  de qué año (lo que devolvió tramaDe)
   * @param {string} pedido.estilo  'lineas' (sobre los biomas, todas del mismo sepia) o 'colores' (cada uno, del suyo, oscurecido)
   * @param {number} pedido.escala  píxeles de la imagen por píxel del mapa
   */
  async tesela({ version, z, x, y, estilo, escala }) {
    const trama = this.tramas.get(version), tinta = estilo === 'colores' ? c => TINTAS[c] : () => [SEPIA, 0.45];
    const lienzo = trama && pintarTrama(trama, z, x, y, tinta, escala);
    return lienzo?.transferToImageBitmap ? lienzo.transferToImageBitmap() : createImageBitmap(lienzo || new ImageData(1, 1));
  }

  /**
   * Las líneas de las fronteras cosidas en el año t: entre dos estados, una
   * frontera; entre uno y nada, un borde que se desvanece (o, si va por un río,
   * que acaba en él). No se dibujan las que van por el mar ni las que separan dos
   * piezas del mismo estado, ni las de una forma oculta (la que la sustituye
   * dibuja las suyas).
   */
  lineasCosidas(t, visibles, ocultas) {
    const salida = { nitidas: [], difusas: [], frentes: [], rios: { frontera: [], frente: [] } };
    const seVe = new Set(visibles), { cosidas } = this;
    cosidas.enElAnio(t, (arco, izquierda, derecha) => {
      if (izquierda === MAR || derecha === MAR || cosidas.oculta(arco)) return;
      const lados = [izquierda, derecha].filter(i => i !== SIN_ESTADO).map(i => this.primeraCosida + i);
      if (lados.some(k => ocultas.has(k))) return;
      const suyos = lados.filter(k => seVe.has(k)).map(k => this.piezas[k]);
      const rio = cosidas.deRio(arco);
      if (suyos.length === 2) {
        if (this.nombres[suyos[0].n][1] === this.nombres[suyos[1].n][1]) return;
        const puntos = cosidas.puntos(arco);
        (suyos.every(p => p.p >= 3) ? salida.nitidas : salida.difusas).push(puntos); // nítida, solo si lo es para los dos
        if (rio) salida.rios.frontera.push(puntos);
      } else if (suyos.length === 1) (rio ? salida.rios.frente : salida.frentes).push(cosidas.puntos(arco));
    });
    return salida;
  }

  /**
   * Las líneas de las demás fuentes en una época: para cada una, qué piezas
   * visibles la tienen a cada lado.
   */
  lineasSueltas(visibles, ocultas) {
    const nitidas = [], difusas = [], frentes = [];
    const esVisible = new Uint8Array(this.piezas.length);
    for (const k of visibles) esVisible[k] = 1;
    const tapadas = [new Set(), new Set(), new Set()]; // líneas de las formas ocultas
    for (const k of ocultas) if (this.piezas[k].fuente !== COSIDA) for (const a of this.piezas[k].arcos) tapadas[this.piezas[k].fuente].add(a);
    const lados = [new Map(), new Map(), new Map()];
    for (const k of visibles) {
      const pieza = this.piezas[k];
      for (const a of pieza.arcos) {
        const m = lados[pieza.fuente];
        if (!m.has(a)) m.set(a, []);
        m.get(a).push(k);
      }
    }
    const nombreEs = pieza => this.nombres[pieza.n][1];
    const exacta = ks => ks.every(k => (this.piezas[k].p || 1) >= 3); // nítida solo si lo es para todos sus lados
    const mayor = (k, yo) => this.piezas[k].tam > this.piezas[yo].tam || (this.piezas[k].tam === this.piezas[yo].tam && k > yo);
    const dibujados = [new Set(), new Set(), new Set()];
    const pendientes = [], costuras = [];
    const emitir = (fuente, a, ks, todos) => {
      const conNombre = todos.filter(k => this.piezas[k].n !== undefined);
      const distintos = new Set(conNombre.map(k => nombreEs(this.piezas[k]))).size;
      if (distintos >= 2) (exacta(todos) ? nitidas : difusas).push(this.arco(fuente, a));
      // Un estado contra nada (ni otro estado ni costa, solo tierra sin estado): un borde que se desvanece.
      // No si al otro lado había una forma oculta: ahí dibuja sus bordes la que la sustituye.
      else if (conNombre.length === 1 && todos.length === ks.length && !tapadas[fuente].has(a)) frentes.push(this.arco(fuente, a));
      else return;
      dibujados[fuente].add(a);
    };
    for (const fuente of [HB, RELLENO, OHM]) {
      for (const [a, ks] of lados[fuente]) {
        // Los rellenos pegados a esta línea de OHM: con ellos es una frontera, aunque ande cerca de la costa.
        const junto = fuente === OHM ? (this.ohm.junto.get(a) || []).map(i => this.indiceRelleno[i]).filter(k => esVisible[k]) : [];
        if (this.costa[fuente](a) && !junto.length) continue;
        if (fuente === RELLENO && this.costuras.has(a)) {
          costuras.push([a, ks]); // se decide al final, cuando se sepa qué líneas de OHM se dibujan
          continue;
        }
        let todos = ks;
        if (fuente === OHM) {
          // Líneas dentro de otro estado visible: si ese estado es menor que los suyos, lo tapa (no se ve);
          // si es mayor, esta línea es la frontera entre los dos.
          const dentro = (this.ohm.dentro.get(a) || []).map(i => this.ohm.indice[i]).filter(k => esVisible[k] && !ks.includes(k));
          const menor = Math.min(...ks.map(k => this.piezas[k].tam));
          if (dentro.some(k => this.piezas[k].tam < menor)) continue;
          todos = [...ks, ...dentro, ...junto];
          if (ks.length === 1 && !dentro.length && !junto.length) {
            // Líneas de otro estado al lado (dos vecinos no siempre comparten sus líneas y cada uno dibuja la suya):
            // es una frontera, no un borde contra nada, y basta una de las dos líneas, la del mayor si se dibuja.
            const [yo] = ks;
            const paralelos = (this.ohm.paralelos.get(a) || []).filter(b => lados[fuente].has(b));
            const vecinos = [...new Set(paralelos.flatMap(b => lados[fuente].get(b)))].filter(k => k !== yo);
            if (vecinos.length) {
              todos = [...ks, ...vecinos];
              const mayores = paralelos.filter(b => lados[fuente].get(b).some(k => mayor(k, yo)));
              if (mayores.length) {
                pendientes.push({ fuente, a, ks, todos, mayores, yo });
                continue;
              }
            } else if (this.costaPosible(a)) continue; // junto a la costa y sin nadie al lado en este año: costa, no un borde contra nada
          }
        }
        emitir(fuente, a, ks, todos);
      }
    }
    // De mayor a menor (en el orden de `mayor`): si las líneas de los estados mayores que van a su lado se han
    // dibujado todas, esta sobra; si alguna no (la tapa otro estado, es costa…), esta se dibuja, para que el
    // contorno no quede abierto.
    pendientes.sort((x, y) => this.piezas[y.yo].tam - this.piezas[x.yo].tam || y.yo - x.yo);
    for (const p of pendientes) {
      if (!p.mayores.every(b => dibujados[p.fuente].has(b))) emitir(p.fuente, p.a, p.ks, p.todos);
    }
    // Las costuras de los rellenos: si las líneas de OHM por las que van se ven y se dibujan todas, sobran; si
    // no (una no se ve en este año, la tapa otro estado, es costa…), el relleno dibuja la suya: frontera con los
    // estados de esas líneas que se ven, o borde si no se ve ninguno.
    for (const [a, ks] of costuras) {
      const suyas = this.costuras.get(a);
      if (suyas.every(b => dibujados[OHM].has(b))) continue;
      emitir(RELLENO, a, ks, [...new Set([...ks, ...suyas.flatMap(b => lados[OHM].get(b) || [])])]);
    }
    return { nitidas, difusas, frentes };
  }

  /**
   * Las líneas de las formas propias que se ven en el año t ({nitidas, difusas}):
   * sus contornos, sin el tramo que comparten dos formas del mismo estado ni,
   * en el borde de una zona, el que tiene fuera (en la capa base) el mismo
   * estado: ahí el mapa sigue sin costura. Los contornos por el mar los tapa el
   * mar, como los de la capa base. Las que no eran un estado no llevan línea,
   * salvo donde lindan con uno: `pueblos` son ellas, cada una con los tramos
   * hacia los que se apaga su trama (contra nada, o contra otra que tampoco).
   */
  lineasPropias(t, zonas, visibles) {
    const salida = { nitidas: [], difusas: [], pueblos: new Map() };
    const activas = this.propias.filter(f => f.properties.desde <= t && t < f.properties.hasta);
    if (!activas.length) return salida;
    for (const f of activas) if (f.properties.clase !== ESTADO) salida.pueblos.set(f, []);
    const clave = ([x, y]) => `${Math.round(x * 1e6)},${Math.round(y * 1e6)}`;
    const tramos = new Map(); // tramo (sus extremos, en orden) → [{forma, p, q}]
    activas.forEach((f, i) => {
      for (const poligono of poligonosDe(f.geometry)) {
        for (const anillo of poligono) {
          for (let j = 1; j < anillo.length; j++) {
            const p = anillo[j - 1], q = anillo[j];
            const [a, b] = [clave(p), clave(q)];
            if (a === b) continue;
            const k = a < b ? `${a};${b}` : `${b};${a}`;
            if (!tramos.has(k)) tramos.set(k, []);
            tramos.get(k).push({ forma: i, p, q });
          }
        }
      }
    });
    // Lo que hay en la capa base en un punto (la pieza visible más pequeña que lo contiene: {estado: su nombre, clase}), para el borde de las zonas.
    const poligonosDePieza = new Map();
    const estadoBase = (x, y) => {
      let mejor = null;
      for (const k of visibles) {
        const pieza = this.piezas[k];
        if (pieza.n === undefined || (mejor !== null && this.piezas[mejor].tam <= pieza.tam)) continue;
        const [x0, y0, x1, y1] = this.cajaDePieza(pieza);
        if (x < x0 || x > x1 || y < y0 || y > y1) continue;
        if (!poligonosDePieza.has(k)) poligonosDePieza.set(k, poligonosDe(this.geometria(pieza, t)));
        if (puntoEnPoligonos(x, y, poligonosDePieza.get(k))) mejor = k;
      }
      if (mejor === null) return null;
      const pieza = this.piezas[mejor];
      return { estado: this.renombradas.get(pieza.id)?.nombre_es || this.nombres[pieza.n][1], clase: this.claseDe(pieza) };
    };
    // Lo que se ve justo fuera de una zona: una forma propia (de otra zona pegada a esta, o suelta) si la hay; si no,
    // la capa base, salvo dentro de otra zona (ahí la capa base no se ve: tierra sin estado).
    const estadoFuera = (x, y, zona) => {
      let mejor = null;
      for (const f of activas) {
        if (!RECORTES.has(f)) RECORTES.set(f, prepararZona(f.geometry)); // su caja y sus polígonos, una vez
        const recorte = RECORTES.get(f);
        const [x0, y0, x1, y1] = recorte.caja;
        if (x < x0 || x > x1 || y < y0 || y > y1 || !puntoEnZona(x, y, recorte)) continue;
        const area = (x1 - x0) * (y1 - y0);
        if (!mejor || area < mejor.area) mejor = { area, estado: f.properties.estado, clase: f.properties.clase };
      }
      if (mejor) return mejor;
      return zonas.some(z => z !== zona && puntoEnZona(x, y, z)) ? null : estadoBase(x, y);
    };
    for (const lista of tramos.values()) {
      const suyas = [...new Set(lista.map(x => x.forma))].map(i => activas[i]), formas = suyas.map(f => f.properties);
      const { p, q } = lista[0];
      // Entre dos formas propias: frontera si son estados distintos.
      if (formas.length > 1 && formas.every(f => f.estado && f.estado === formas[0].estado)) continue;
      // En el borde de una zona: frontera donde fuera hay otro estado (o ninguno).
      const zona = formas.length === 1 ? zonas.find(z => tramoEnBorde(p, q, z)) : null;
      const destino = formas.every(f => f.exacta) ? salida.nitidas : salida.difusas;
      const largo = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const [nx, ny] = [(-(q[1] - p[1]) / largo) * 1e-3, ((q[0] - p[0]) / largo) * 1e-3]; // unos 100 m a un lado
      const en = f => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
      // A trozos de TROZO_BORDE como mucho (un tramo largo puede ir de la tierra al mar, o tener fuera estados
      // distintos: un borde recto que cruza un istmo), y solo por tierra.
      const trozos = Math.ceil(largo / TROZO_BORDE);
      for (let i = 0; i < trozos; i++) {
        const [mx, my] = en((i + 0.5) / trozos);
        if (!this.enTierra(mx, my, t)) continue;
        let fuera = null;
        if (zona) {
          const [ox, oy] = puntoEnZona(mx + nx, my + ny, zona) ? [mx - nx, my - ny] : [mx + nx, my + ny];
          fuera = estadoFuera(ox, oy, zona);
          if (formas[0].estado && fuera?.estado === formas[0].estado) continue;
        }
        const trozo = [en(i / trozos), en((i + 1) / trozos)];
        if (formas.some(f => f.clase === ESTADO) || fuera?.clase === ESTADO) destino.push(trozo);
        else for (const f of suyas) salida.pueblos.get(f).push(trozo);
      }
    }
    salida.nitidas = unirLineas(salida.nitidas);
    salida.difusas = unirLineas(salida.difusas);
    for (const [f, trozos] of salida.pueblos) salida.pueblos.set(f, unirLineas(trozos));
    return salida;
  }

  /**
   * Para «Exportar esta zona para Claude»: las formas de la capa base que se
   * ven en algún momento de [desde, hasta) y tocan la caja ([oeste, sur, este,
   * norte]), recortadas a ella, con su id, fuente, años, nombres, qué era
   * (CLASES), color y precisión, y si una corrección propia la cambia u oculta.
   */
  zona(caja, desde, hasta) {
    const FUENTE = ['historical-basemaps', 'relleno', 'openhistoricalmap'];
    const fuenteDe = ({ fuente, id }) => (fuente !== COSIDA ? FUENTE[fuente] : id.startsWith('clio-') ? 'cliopatria' : id.startsWith('ohm-') ? FUENTE[OHM] : id.startsWith('pueblo-') ? 'pueblos' : FUENTE[RELLENO]);
    const anio = (t, fin) => (t <= SIEMPRE_ANTES || t >= SIEMPRE_DESPUES ? '' : String(historico(fin ? Math.ceil(t) - 1 : Math.floor(t))));
    const recortada = coordinates => poligonoEnCaja({ type: 'MultiPolygon', coordinates }, caja);
    const features = [];
    for (const pieza of this.piezas) {
      if (!(pieza.desde < hasta && desde < pieza.hasta) || !cajasSeTocan(this.cajaDePieza(pieza), caja)) continue;
      // La forma de una pieza cosida cambia cuando cambia un vecino: una por cada tramo de años en que es otra dentro de la caja.
      const tramos = [];
      for (const [d, h, coordinates] of pieza.fuente === COSIDA ? this.cosidas.epocasDe(pieza.i, desde, hasta) : [[pieza.desde, pieza.hasta, poligonosDe(this.geometria(pieza))]]) {
        const geometry = recortada(coordinates), clave = JSON.stringify(geometry), antes = tramos[tramos.length - 1];
        if (antes?.clave === clave && antes.h === d) antes.h = h;
        else tramos.push({ d, h, geometry, clave });
      }
      const nombres = pieza.n === undefined ? {} : { ...this.nombresDe(pieza.n), ...(this.renombradas.get(pieza.id) || {}) };
      for (const { d, h, geometry } of tramos) {
        if (!geometry) continue;
        features.push({
          type: 'Feature',
          properties: {
            id: pieza.id, fuente: fuenteDe(pieza), desde: anio(d, false), hasta: anio(h, true), desde_t: d, hasta_t: h,
            ...nombres, ...(pieza.n === undefined ? { sin_estado: 'si' } : { clase: CLASES[this.claseDe(pieza)] }),
            color: this.recoloreadas.get(pieza.id) ?? pieza.c ?? 0, precision: pieza.p ?? 1,
            ...(this.ocultas.has(pieza.id) ? { corregida: 'si' } : {}),
          },
          geometry,
        });
      }
    }
    return { type: 'FeatureCollection', features };
  }

  /**
   * El estado que enseña el mapa político en un punto en el año t, para copiar
   * su forma («Copiar un estado», en dibujo.js), o null si ahí no hay ninguno.
   * @returns {{nombres: object, patron: string, geometria: object}|null}  `patron`: con qué lo sustituye una mancha
   */
  estadoEn([lon, lat], t) {
    const enSusAnios = ({ desde, hasta }) => desde <= t && t < hasta, dentro = geometria => puntoEnPoligonos(lon, lat, poligonosDe(geometria));
    // Las formas propias van encima de las de la capa base.
    const propia = this.propias.findLast(f => enSusAnios(f.properties) && dentro(f.geometry));
    if (propia) {
      const { id, estado } = propia.properties, nombres = this.nombresDePropias.get(id) || {};
      return { nombres: Object.keys(nombres).length ? nombres : { nombre_es: estado }, patron: id, geometria: propia.geometry };
    }
    if (this.zonas.some(z => enSusAnios(z) && puntoEnZona(lon, lat, z))) return null; // dentro de una zona redibujada no hay otras
    const pieza = this.piezaEn([lon, lat], t, p => !this.quitada(p.id, t));
    return pieza && { nombres: { ...this.nombresDe(pieza.n), ...this.renombradas.get(pieza.id) }, patron: this.patronDe(pieza.id), geometria: this.geometria(pieza, t) };
  }

  /** Si una forma de la capa base no se ve en el año t: la oculta una corrección propia o la sustituye la mancha de un elemento. */
  quitada(id, t) { return this.ocultas.has(id) || this.sustituciones.some(s => s.desde <= t && t < s.hasta && s.ids.has(id)); }

  /** La pieza de la capa base con nombre que hay en un punto en el año t (la menor, si una cae dentro de otra) entre las que `valen`, o null. */
  piezaEn([lon, lat], t, valen) {
    const suyas = this.piezas.filter(p => p.n !== undefined && p.desde <= t && t < p.hasta && valen(p)).filter(p => {
      const [x0, y0, x1, y1] = this.cajaDePieza(p);
      return x0 <= lon && lon <= x1 && y0 <= lat && lat <= y1;
    });
    return suyas.sort((a, b) => a.tam - b.tam).find(p => puntoEnPoligonos(lon, lat, poligonosDe(this.geometria(p, t)))) || null;
  }

  /**
   * Qué había en un punto en el año t si no era un estado: {clase, nombres,
   * fuentes: [la suya]}, o solo {fuentes}, las que hay para ese año, si ninguna
   * tiene ahí nada. En vez de `fuentes`: `aMano`, si es un pueblo de la
   * Antigüedad que no está en Pleiades; de una forma propia, `propia`, su
   * `fuente` de los datos, en los idiomas en que esté. Si es un estado (o lo de
   * ahí lo ha cambiado una corrección propia), null.
   */
  sinEstadoEn(punto, t) {
    const enSusAnios = ({ desde, hasta }) => desde <= t && t < hasta;
    const propia = this.propias.findLast(f => enSusAnios(f.properties) && puntoEnPoligonos(...punto, poligonosDe(f.geometry)))?.properties;
    if (propia) {
      if (propia.clase === ESTADO) return null;
      const suyas = this.propiasCrudas.find(f => f.properties?.id === propia.id)?.properties || {};
      return { clase: CLASES[propia.clase], nombres: this.nombresDePropias.get(propia.id) || {}, propia: Object.fromEntries(Object.entries(suyas).filter(([c]) => /^fuente(_|$)/.test(c))) };
    }
    if (this.zonas.some(z => enSusAnios(z) && puntoEnZona(...punto, z))) return null;
    const [HISTORICAL, OPEN] = ['historical-basemaps', 'OpenHistoricalMap'], pieza = this.piezaEn(punto, t, () => true);
    if (pieza) {
      if (this.claseDe(pieza) === ESTADO || this.quitada(pieza.id, t)) return null;
      const fuente = pieza.id.startsWith('clio-') ? 'Cliopatria' : pieza.id.startsWith('pueblo-') ? 'Barrington Atlas / Pleiades' : HISTORICAL;
      const lugar = { clase: CLASES[this.claseDe(pieza)], nombres: { ...this.nombresDe(pieza.n), ...this.renombradas.get(pieza.id) } };
      return pieza.aMano ? { ...lugar, aMano: true } : { ...lugar, fuentes: [fuente] };
    }
    if (!this.cosidas.tiene(t)) return { fuentes: t < this.cosidas.desde ? [HISTORICAL] : [OPEN, HISTORICAL] };
    const conOhm = this.cosidas.piezas.some(p => p.id.startsWith('ohm-') && p.desde <= t);
    return { fuentes: ['Cliopatria', ...(conOhm ? [OPEN] : []), HISTORICAL] };
  }

  /**
   * Cómo decir «este estado, en todos sus años» en `sustituye`: en Cliopatria
   * tiene una fila por cada vez que cambia («clio-lydia-699ac»…) y todas
   * empiezan igual («clio-lydia-*»). Si así empieza también otro estado
   * («clio-qin-dynasty-…»), sus ids, una a una.
   */
  patronDe(id) {
    const [, raiz] = /^(clio-.+-)\d+(?:ac)?$/.exec(id) || [];
    if (!raiz) return id;
    const [suyas, todas] = [/^\d+(ac)?$/, /^/].map(resto => [...this.piezasDeId.keys()].filter(x => x.startsWith(raiz) && resto.test(x.slice(raiz.length))));
    return suyas.length === todas.length ? `${raiz}*` : suyas.join('|');
  }

  /** Los nombres de las formas de cada patrón de `sustituye`, para el editor: {patrón: [{nombre_es, nombre_en…}]} (vacío, si no hay ninguna). */
  nombresDePatrones(patrones) {
    const propias = this.nombresDePropias;
    const deId = id => {
      if (propias.has(id)) return Object.keys(propias.get(id)).length ? [propias.get(id)] : [];
      const grupo = this.agrupacionDeId.get(id), ns = grupo ? [grupo.n] : (this.piezasDeId.get(id) || []).map(k => this.piezas[k].n).filter(n => n !== undefined);
      return ns.map(n => ({ ...this.nombresDe(n), ...this.renombradas.get(id) }));
    };
    const todas = [...this.piezasDeId.keys(), ...this.agrupacionDeId.keys(), ...propias.keys()];
    return Object.fromEntries(patrones.map(patron => {
      const ids = patron.endsWith('*') ? todas.filter(id => id.startsWith(patron.slice(0, -1))) : [patron];
      return [patron, [...new Map(ids.flatMap(deId).map(n => [JSON.stringify(n), n])).values()]];
    }));
  }

  /**
   * Correcciones propias. `features`: las de base/propio/fronteras.geojson.
   * `sustituciones`: las manchas de los elementos que sustituyen formas de
   * aquí mientras se ven: [{patrones, desde, hasta, forma}] (ver
   * sustitucionesDe() en js/modelo.js). Se pueden poner antes o después de
   * cargar las fronteras.
   */
  async ponerPropias(features, sustituciones = []) {
    this.propiasCrudas = features || [];
    this.sustitucionesCrudas = sustituciones || [];
    if (!this.piezas) return; // se preparan al acabar de cargar
    this.prepararPropias();
  }

  prepararPropias() {
    this.ocultas = new Set();
    this.renombradas = new Map(); // id de la capa base → nombres propios (sin cambiar su contorno)
    this.recoloreadas = new Map(); // id de la capa base → color propio
    this.reclasificadas = new Map(); // id de la capa base → qué era, según los datos propios (su número en CLASES)
    this.propias = [];
    this.nombresPropios = [];
    this.zonas = [];
    this.avisos = []; // se ven en los ajustes, con los del resto de los datos
    this.cache.clear();
    this.repetidosDe.clear();
    this.revision++;
    const avisar = (id, que) => this.avisos.push(new Aviso('dato.forma', { archivo: 'base/propio/fronteras.geojson', id, que }));
    for (const f of this.propiasCrudas || []) {
      const p = f.properties || {};
      if (!p.id) continue;
      if (p.zona === 'si' || p.zona === true) {
        // Una zona: en sus años, dentro de ella mandan las formas propias (ver el principio del archivo).
        if (!poligonosDe(f.geometry).length) {
          avisar(p.id, new Fallo('dato.zona'));
          continue;
        }
        try {
          const desde = p.desde ? periodo(leerFecha(String(p.desde)))[0] : SIEMPRE_ANTES;
          const hasta = p.hasta ? periodo(leerFecha(String(p.hasta)))[1] : SIEMPRE_DESPUES;
          this.zonas.push({ id: p.id, desde, hasta, ...prepararZona(f.geometry) });
        } catch (error) {
          avisar(p.id, error);
        }
        continue;
      }
      const grupo = this.agrupacionDeId.get(p.id); // el nombre de una agrupación de Cliopatria (sin forma)
      const deLaBase = this.piezasDeId.has(p.id) || grupo !== undefined;
      const nombresPropios = Object.fromEntries(Object.entries(p).filter(([c, v]) => c.startsWith('nombre_') && v));
      const color = /^\d+$/.test(String(p.color ?? '').trim()) ? Number(p.color) % PALETA.length : null;
      const claseSuya = CLASES.indexOf(String(p.clase ?? '').trim());
      if (p.clase && claseSuya < 0) avisar(p.id, new Fallo('dato.clase', { clase: p.clase, valen: CLASES.join(', ') }));
      // Las formas nuevas no deberían llevar una id como las de la capa base («1500-castilla», «ohm-2798835»,
      // «clio-lydia-699ac»): si la lleva y no existe, casi seguro es una errata y la forma que se quería cambiar sigue igual.
      if (!deLaBase && /^(\d+(ac)?|ohm|clio)-/.test(p.id)) {
        avisar(p.id, new Fallo(p.ocultar === 'si' || !f.geometry ? 'dato.frontera_nada' : 'dato.frontera_nueva'));
      }
      if (grupo && color !== null && p.ocultar !== 'si') {
        avisar(p.id, new Fallo('dato.agrupacion'));
      }
      if (deLaBase && !f.geometry && p.ocultar !== 'si') {
        // Sin geometría: solo cambia el nombre, el color o la clase, y la forma de la capa base se queda.
        if (Object.keys(nombresPropios).length) this.renombradas.set(p.id, nombresPropios);
        if (color !== null) this.recoloreadas.set(p.id, color);
        if (claseSuya >= 0) this.reclasificadas.set(p.id, claseSuya);
        continue;
      }
      if (deLaBase) this.ocultas.add(p.id); // sustituida u oculta
      if (p.ocultar === 'si' || !f.geometry) continue;
      // Una sustituta sin fechas propias se ve lo mismo que la forma (o el nombre de la agrupación) a la que sustituye.
      let [desde, hasta] = grupo ? [grupo.desde, grupo.hasta] : deLaBase ? this.rango(p.id) : [SIEMPRE_ANTES, SIEMPRE_DESPUES];
      try {
        if (p.desde) desde = periodo(leerFecha(String(p.desde)))[0];
        if (p.hasta) hasta = periodo(leerFecha(String(p.hasta)))[1];
      } catch (error) {
        avisar(p.id, error);
        continue;
      }
      // Una sustituta sin nombres, color ni precisión propios conserva los de la forma a la que sustituye (de una
      // agrupación, solo el nombre). Un miembro que no escribía su nombre (lo pone su agrupación) sigue sin escribirlo.
      const original = grupo ? { n: grupo.n } : deLaBase ? this.piezas[this.piezasDeId.get(p.id)[0]] : {};
      const nombres = Object.keys(nombresPropios).length || original.n === undefined || original.sinNombre ? nombresPropios : this.nombresDe(original.n);
      const c = color ?? original.c ?? colorDe(p.id);
      // El estado que es (su nombre en español, o el primero que tenga): entre dos formas del mismo estado no hay frontera.
      const estado = nombresPropios.nombre_es || Object.values(nombresPropios)[0] || (original.n !== undefined ? this.nombres[original.n][1] : '');
      this.propias.push({
        type: 'Feature',
        properties: { id: p.id, desde, hasta, exacta: (Number(p.precision) || original.p || 3) >= 3, c, estado, clase: claseSuya >= 0 ? claseSuya : original.clase ?? ESTADO },
        geometry: f.geometry,
      });
      const anio = desde > SIEMPRE_ANTES ? desde : hasta < SIEMPRE_DESPUES ? hasta - 1 : 2000;
      const punto = Object.keys(nombres).length ? puntoParaNombre(f.geometry, this.tierra ? (x, y) => this.enTierra(x, y, anio) : null) : null;
      if (punto) {
        // El de un pueblo, a lo largo de su territorio (ver rotulo).
        const recto = COMO_ESTADO.has(this.propias.at(-1).properties.clase), poligonos = poligonosDe(f.geometry);
        const suyo = !recto && poligonos.find(pol => puntoEnPoligonos(...punto.coordenadas, [pol]));
        const principal = { lon: punto.coordenadas[0], lat: punto.coordenadas[1], z: punto.z, tam: punto.tam, ...(suyo ? ejeParaNombre(suyo, punto.coordenadas) : {}) };
        const trozos = poligonos.flatMap(pol => partir(pol, this.islas)).filter(({ lado }) => lado >= LADO_MINIMO).map(trozo => ({ trozo, recto }));
        for (const { lon, lat, ...sitio } of [principal, ...nombresSueltos(trozos, [principal])]) {
          this.nombresPropios.push({
            type: 'Feature',
            // Todos los idiomas presentes (vacíos si faltan), para que el mapa elija el nombre como en las demás capas.
            properties: { id: p.id, desde, hasta, ...sitio, nombre_es: '', nombre_en: '', nombre_de: '', ...nombres },
            geometry: { type: 'Point', coordinates: [lon, lat] },
          });
        }
      }
    }
    this.prepararSustituciones();
  }

  /**
   * Las manchas que sustituyen formas del mapa político. Cada patrón es una id
   * o el principio de varias acabado en «*» («clio-old-kingdom-of-egypt-*»:
   * todas las filas de ese estado en Cliopatria). Las formas de la capa base
   * se quitan en mapa(); las propias se parten aquí en los años en que no
   * están sustituidas. Cada sustitución añade sus dos años a los cortes de las
   * épocas, porque el mapa cambia en ellos.
   */
  prepararSustituciones() {
    this.sustituciones = [];
    this.nombresSustituidas = {};
    const propias = new Map();
    for (const f of [...this.propias, ...this.nombresPropios]) {
      const nombres = Object.fromEntries(Object.entries(f.properties).filter(([c, v]) => c.startsWith('nombre_') && v));
      if (!propias.has(f.properties.id) || Object.keys(nombres).length) propias.set(f.properties.id, { ...f.properties, nombres });
    }
    this.nombresDePropias = new Map([...propias].map(([id, p]) => [id, p.nombres]));
    const todas = [...new Set([...this.piezasDeId.keys(), ...this.agrupacionDeId.keys(), ...propias.keys()])];
    for (const s of this.sustitucionesCrudas || []) {
      const ids = new Set();
      for (const patron of s.patrones) {
        const encontradas = patron.endsWith('*') ? todas.filter(id => id.startsWith(patron.slice(0, -1))) : todas.filter(id => id === patron);
        if (!encontradas.length) this.avisos.push(new Aviso('dato.forma', { archivo: 'geometrias.geojson', id: s.forma, que: new Fallo('dato.sustituye_nada', { patron }) }));
        encontradas.forEach(id => ids.add(id));
      }
      if (!ids.size || !(s.desde < s.hasta)) continue;
      this.sustituciones.push({ ids, desde: s.desde, hasta: s.hasta });
      // Los nombres de lo que sustituye en sus años, sin repetir: los dice el panel del elemento.
      const vistos = new Map();
      for (const id of ids) {
        const solapa = (desde, hasta) => desde < s.hasta && s.desde < hasta;
        if (propias.has(id)) {
          const p = propias.get(id);
          if (solapa(p.desde, p.hasta) && Object.keys(p.nombres).length) vistos.set(p.nombres.nombre_es || Object.values(p.nombres)[0], p.nombres);
          continue;
        }
        const grupo = this.agrupacionDeId.get(id);
        const ns = grupo ? (solapa(grupo.desde, grupo.hasta) ? [grupo.n] : [])
          : this.piezasDeId.get(id).map(k => this.piezas[k]).filter(pieza => solapa(pieza.desde, pieza.hasta) && pieza.n !== undefined).map(pieza => pieza.n);
        for (const n of ns) {
          const nombres = { ...this.nombresDe(n), ...(this.renombradas.get(id) || {}) };
          vistos.set(nombres.nombre_es, nombres);
        }
      }
      this.nombresSustituidas[s.forma] = [...(this.nombresSustituidas[s.forma] || []), ...vistos.values()];
    }
    if (this.sustituciones.length) {
      // Las formas propias sustituidas (y sus nombres), partidas en los años en que se ven.
      const partir = lista => lista.flatMap(f => {
        const quitar = this.sustituciones.filter(s => s.ids.has(f.properties.id)).map(s => [s.desde, s.hasta]);
        if (!quitar.length) return [f];
        return restarIntervalos(f.properties.desde, f.properties.hasta, quitar).map(([desde, hasta]) => ({ ...f, properties: { ...f.properties, desde, hasta } }));
      });
      this.propias = partir(this.propias);
      this.nombresPropios = partir(this.nombresPropios);
    }
    // Los años en que cambia algo propio también parten el tiempo en épocas: las sustituciones, las zonas y las formas
    // propias (sus líneas se arman con las de cada época, porque dependen de lo que tienen al lado).
    const extra = [...this.sustituciones.map(s => [s, TODO_EL_MUNDO]), ...this.zonas.map(z => [z, z.caja]), ...this.propias.map(f => [f.properties, cajaDeGeometria(f.geometry)])]
      .flatMap(([cosa, caja]) => this.cambiosEn(cosa, caja));
    this.cortes = Float64Array.from(new Set([...(this.cortesBase || []), ...extra.map(fila => fila[0])])).sort();
    this.cambios = listaDeCambios([...(this.cambiosBase || []), ...extra]);
  }

  /** Los nombres de la capa base con el número n, como propiedades nombre_<idioma>. */
  nombresDe(n) {
    return Object.fromEntries(Object.entries(COLUMNA).map(([codigo, columna]) => [`nombre_${codigo}`, this.nombres[n][columna]]));
  }

  /** Formas propias de los estados (para su capa, que las filtra por año); las demás van en la trama. */
  geojsonPropias() {
    return { type: 'FeatureCollection', features: this.propias.filter(f => f.properties.clase === ESTADO) };
  }

  /** Un punto con el nombre de cada forma propia, como los de la capa base. */
  geojsonNombresPropios() {
    return { type: 'FeatureCollection', features: this.nombresPropios };
  }
}

/** [desde, hasta) sin los intervalos de `quitar` ([[a, b), …]): los trozos que quedan, en orden. */
export function restarIntervalos(desde, hasta, quitar) {
  let trozos = [[desde, hasta]];
  for (const [a, b] of quitar) {
    trozos = trozos.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y]] : [[x, Math.min(y, a)], [Math.max(x, b), y]].filter(([p, q]) => p < q)));
  }
  return trozos;
}

/** Cada cuántos km va un punto del desvanecido de los bordes contra tierra sin estado (ver puntosDeFrente). */
export const PASO_FRENTE_KM = 5;
/** Cuánto siguen los puntos más allá de los extremos de un borde, para que el desvanecido no se adelgace en ellos. */
const PROLONGAR_FRENTE_KM = 20;

/**
 * Puntos cada PASO_FRENTE_KM a lo largo de los bordes contra tierra sin
 * estado. El mapa político los dibuja como un mapa de calor del color de la
 * tierra (js/mapa.js): cada punto es una campana de Gauss, y juntas forman una
 * franja que desvanece el color del estado hacia el borde. Antes era una línea
 * muy ancha y desenfocada; con mucho zoom medía cientos de píxeles, más que sus
 * propios tramos, y se plegaba en cada esquina: cuñas claras. Un mapa de calor
 * no tiene esquinas. Donde un borde acaba (en la costa o en la frontera con
 * otro estado), los puntos siguen un poco en su dirección.
 */
export function puntosDeFrente(lineas) {
  const puntos = [];
  const km = (a, b) => Math.hypot((b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * Math.PI / 180), b[1] - a[1]) * 111.2;
  const redondear = p => [Math.round(p[0] * 1e4) / 1e4, Math.round(p[1] * 1e4) / 1e4];
  for (const linea of lineas) {
    if (linea.length < 2) continue;
    let resto = 0;
    for (let i = 0; i < linea.length - 1; i++) {
      const a = linea[i], b = linea[i + 1];
      if (Math.abs(b[0] - a[0]) > 180) { resto = 0; continue; } // cruza el antimeridiano: no se rellena
      const d = km(a, b);
      let s = resto;
      for (; s < d; s += PASO_FRENTE_KM) puntos.push(redondear([a[0] + (b[0] - a[0]) * s / d, a[1] + (b[1] - a[1]) * s / d]));
      resto = s - d;
    }
    const [primero, ultimo] = [linea[0], linea[linea.length - 1]];
    if (primero[0] === ultimo[0] && primero[1] === ultimo[1]) continue; // cerrada: no tiene extremos
    puntos.push(redondear(ultimo));
    // La dirección de cada extremo: desde el punto de la línea que está a unos PASO_FRENTE_KM de él.
    for (const sentido of [1, -1]) {
      const extremo = sentido === 1 ? ultimo : primero;
      let atras = extremo, recorrido = 0;
      for (let i = sentido === 1 ? linea.length - 2 : 1; i >= 0 && i < linea.length && recorrido < PASO_FRENTE_KM; i -= sentido) {
        if (Math.abs(linea[i][0] - atras[0]) > 180) break;
        recorrido += km(linea[i], atras);
        atras = linea[i];
      }
      if (!recorrido) continue;
      for (let s = PASO_FRENTE_KM; s <= PROLONGAR_FRENTE_KM; s += PASO_FRENTE_KM) {
        const u = s / recorrido;
        puntos.push(redondear([extremo[0] + (extremo[0] - atras[0]) * u, extremo[1] + (extremo[1] - atras[1]) * u]));
      }
    }
  }
  return puntos;
}

/**
 * Junta las líneas que se continúan una a otra (extremo con extremo, donde
 * no se bifurcan). Las fronteras llegan en trozos, porque cada arco acaba
 * donde cambia algo en cualquiera de los 59 mapas; dibujados por separado,
 * los extremos redondeados de cada trozo se solapan con los del siguiente y
 * una línea semitransparente se ve punteada.
 * @param {number[][][]} tramos  líneas como listas de puntos [lon, lat]
 */
export function unirLineas(tramos) {
  const clave = p => `${p[0]},${p[1]}`;
  const porNodo = new Map(); // extremo → tramos que acaban ahí
  tramos.forEach((tramo, i) => {
    for (const p of [tramo[0], tramo[tramo.length - 1]]) {
      const c = clave(p);
      if (!porNodo.has(c)) porNodo.set(c, []);
      porNodo.get(c).push(i);
    }
  });
  const usado = new Uint8Array(tramos.length);
  // El tramo que sigue a `actual` en el nodo c, si es un nodo de paso (justo dos extremos) y no se ha usado.
  const siguiente = (c, actual) => {
    const lista = porNodo.get(c);
    if (lista.length !== 2) return -1;
    const otro = lista[0] === actual ? lista[1] : lista[0];
    return usado[otro] ? -1 : otro;
  };
  // Alarga la línea por su final mientras haya un tramo que la continúe.
  const alargar = (linea, actual) => {
    let fin = clave(linea[linea.length - 1]);
    for (let j = siguiente(fin, actual); j >= 0; j = siguiente(fin, actual)) {
      usado[j] = 1;
      const tramo = clave(tramos[j][0]) === fin ? tramos[j] : [...tramos[j]].reverse();
      for (let k = 1; k < tramo.length; k++) linea.push(tramo[k]);
      actual = j;
      fin = clave(linea[linea.length - 1]);
    }
    return linea;
  };
  const lineas = [];
  tramos.forEach((tramo, i) => {
    if (usado[i]) return;
    usado[i] = 1;
    lineas.push(alargar(alargar([...tramo], i).reverse(), i)); // hacia delante y luego hacia atrás
  });
  return lineas;
}

/** Distancia (en grados, con la longitud corregida por la latitud) del punto al borde, negativa si está fuera. */
function distanciaConSigno(x, y, anillos) {
  const k = Math.cos(y * Math.PI / 180);
  let dentro = false, minimo = Infinity;
  for (const anillo of anillos) {
    for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
      const [ax, ay] = anillo[i], [bx, by] = anillo[j];
      if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) dentro = !dentro;
      // Distancia al segmento, en un plano local donde la longitud se encoge con la latitud.
      const dx = (bx - ax) * k, dy = by - ay, px = (x - ax) * k, py = y - ay;
      const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
      minimo = Math.min(minimo, Math.hypot(px - t * dx, py - t * dy));
    }
  }
  return dentro ? minimo : -minimo;
}

/** Centro de masas de un anillo (si el anillo no tiene área, la media de sus puntos). */
function centroide(anillo) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < anillo.length - 1; i++) {
    const [x1, y1] = anillo[i], [x2, y2] = anillo[i + 1], f = x1 * y2 - x2 * y1;
    a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f;
  }
  if (!a) return [anillo.reduce((s, p) => s + p[0], 0) / anillo.length, anillo.reduce((s, p) => s + p[1], 0) / anillo.length];
  return [cx / (3 * a), cy / (3 * a)];
}

/**
 * Dónde escribir el nombre de una forma: en su parte más grande, el punto que
 * queda más lejos del borde (buscado en una rejilla que se va afinando) y, a
 * igualdad, el más cercano al centro, para que en una forma alargada el nombre
 * no acabe en una punta. Devuelve también el zoom desde el que cabe (z) y su
 * tamaño (tam), como los calcula el importador para la capa base. Con
 * `enTierra(x, y)`, cuenta solo la tierra (las formas de una zona pasan un
 * poco al mar): la parte con más tierra y un punto en tierra. Con `aproximado`,
 * con muchas menos muestras: para los pueblos, que son cientos y no tienen borde.
 */
export function puntoParaNombre(geometria, enTierra = null, aproximado = false) {
  const poligonos = geometria?.type === 'Polygon' ? [geometria.coordinates] : geometria?.type === 'MultiPolygon' ? geometria.coordinates : [];
  if (!poligonos.length) return null;
  let areas = poligonos.map(pol => areaKm2(pol[0]));
  if (enTierra) {
    // La tierra de cada parte, con una rejilla de 16 × 16 muestras en su caja.
    const deTierra = poligonos.map((pol, i) => {
      const xs = pol[0].map(q => q[0]), ys = pol[0].map(q => q[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      let n = 0, total = 0;
      for (let a = 0; a < 16; a++) {
        for (let b = 0; b < 16; b++) {
          const x = x0 + ((a + 0.5) / 16) * (x1 - x0), y = y0 + ((b + 0.5) / 16) * (y1 - y0);
          if (!puntoEnPoligonos(x, y, [pol])) continue;
          total++;
          if (enTierra(x, y)) n++;
        }
      }
      return total ? (areas[i] * n) / total : 0;
    });
    if (deTierra.some(a => a > 0)) areas = deTierra;
  }
  const mayor = poligonos[areas.indexOf(Math.max(...areas))];
  const centro = centroide(mayor[0]);
  const valor = (x, y) => distanciaConSigno(x, y, mayor) - 0.15 * Math.hypot(x - centro[0], y - centro[1]) - (enTierra && !enTierra(x, y) ? 1e3 : 0);
  // Una rejilla de muestras en el rectángulo [x0, x1] × [y0, y1]: [valor, x, y, ancho de celda, alto de celda].
  const rejilla = (x0, x1, y0, y1, n) => {
    const dx = (x1 - x0) / n, dy = (y1 - y0) / n, muestras = [];
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const x = x0 + (i + 0.5) * dx, y = y0 + (j + 0.5) * dy;
        muestras.push([valor(x, y), x, y, dx, dy]);
      }
    }
    return muestras.sort((a, b) => b[0] - a[0]);
  };
  const xs = mayor[0].map(p => p[0]), ys = mayor[0].map(p => p[1]);
  let mejor = [valor(...mayor[0][0]), ...mayor[0][0]];
  // Las tres mejores celdas de una rejilla de 24 × 24, y cada una se afina tres veces.
  const [celdas, elegidas, rondas, finas] = aproximado ? [10, 2, 1, 5] : [24, 3, 3, 8];
  for (let candidata of rejilla(Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys), celdas).slice(0, elegidas)) {
    for (let ronda = 0; ronda < rondas; ronda++) {
      const [, x, y, dx, dy] = candidata;
      candidata = [candidata, ...rejilla(x - dx, x + dx, y - dy, y + dy, finas)].sort((a, b) => b[0] - a[0])[0];
    }
    if (candidata[0] > mejor[0]) mejor = candidata;
  }
  const lado = Math.sqrt(Math.max(Math.max(...areas), 1));
  return {
    coordenadas: [mejor[1], mejor[2]].map(v => Math.round(v * 1e7) / 1e7), // a un centímetro: la forma puede medir unos metros
    z: Math.max(0, Math.min(7, Math.log2(4680 / lado))),
    tam: Math.round(Math.sqrt(areas.reduce((a, b) => a + b, 0))),
  };
}

/**
 * Los nombres que repite un territorio (trozos.js): el de cada trozo que no lo
 * tiene dentro y, en los alargados, los de los sitios a los que no llega ninguno
 * (franjas.js). De cada uno, dónde va, desde qué zoom (`z` y `otra`, para que
 * los de los pueblos también lo respeten) y su tamaño.
 * @param {{trozo: object, recto: boolean}[]} trozos  `recto`: se escribe como el de un estado, y no a lo largo de su territorio
 * @param {object[]} escritos  los nombres que ya tiene
 * @param {object[]} [antes]  los trozos que tenía ese nombre en el último año que se pidió
 */
function nombresSueltos(trozos, escritos, antes = []) {
  const nuevos = trozos.flatMap(suyo => {
    const { trozo } = suyo, dentro = escritos.filter(({ lon, lat }) => enTrozo(lon, lat, trozo)).map(({ lon, lat }) => [lon, lat]);
    if (!dentro.length) trozo.punto ??= sitioDelNombre(trozo);
    const suyos = dentro.length ? dentro : [trozo.punto];
    return [
      ...(dentro.length ? [] : [{ ...suyo, lon: trozo.punto[0], lat: trozo.punto[1], lado: trozo.lado }]),
      ...sitiosDe(trozo, suyos, antes).map(sitio => ({ ...suyo, ...sitio, lado: trozo.lado / 2 })),
    ];
  });
  return repetirNombre(nuevos, escritos).map(({ trozo, recto, lon, lat, lado, ancho, z, ...resto }) => {
    const clave = `${lon},${lat}`;
    if (!recto) { trozo.ejes ??= {}; trozo.ejes[clave] ??= ejeParaNombre(trozo.ligero, [lon, lat], Boolean(ancho)); }
    return { ...resto, lon, lat, ...(recto ? {} : trozo.ejes[clave]), z, tam: Math.round(lado), otra: z };
  });
}

/**
 * Los sitios de un trozo en los que se repite el nombre (franjas.js), a partir
 * de los que ya hay en él. Si cambia un vecino, la forma es otra, aunque casi no
 * se note: entonces valen los sitios de la de antes. Así se tarda menos al mover
 * el deslizador, y los nombres no van bailando de un año a otro.
 */
function sitiosDe(trozo, puestos, antes) {
  if (trozo.lado < LADO_FRANJA) return [];
  trozo.sitios ??= new Map();
  const clave = puestos.join();
  if (!trozo.sitios.has(clave)) {
    const [x0, y0, x1, y1] = trozo.caja, poco = 0.03 * Math.max(x1 - x0, y1 - y0);
    const igual = antes.find(otro => otro.sitios && Math.abs(otro.lado - trozo.lado) < 0.03 * trozo.lado && otro.caja.every((v, i) => Math.abs(v - trozo.caja[i]) < poco));
    const [, suyos] = [...igual?.sitios || []].find(([de]) => { const otros = de.split(',').map(Number); return otros.length === 2 * puestos.length && puestos.flat().every((v, i) => Math.abs(v - otros[i]) < poco); }) || [];
    trozo.sitios.set(clave, suyos?.every(({ lon, lat }) => enTrozo(lon, lat, trozo)) ? suyos : sitiosDeFranja(trozo, puestos));
  }
  return trozo.sitios.get(clave);
}

/**
 * Dónde iría el nombre en un trozo suelto: en su centro, si a su alrededor hay
 * sitio (lo normal, y es mucho más rápido); si no, donde más hay. En el de un
 * continente, fuera de las islas que tiene al lado.
 */
function sitioDelNombre({ ligero, lado, menos }) {
  if (!menos) {
    const centro = centroide(ligero[0]);
    if (distanciaConSigno(...centro, ligero) > 0.25 * lado / 111.32) return centro;
  }
  return puntoParaNombre({ type: 'Polygon', coordinates: ligero }, menos ? (x, y) => !menos.some(isla => puntoEnPoligonos(x, y, [isla])) : null, true).coordenadas;
}

/**
 * Un índice de polígonos (las features de un GeoJSON) para saber si un punto
 * cae en alguno: una rejilla de un grado con los que tocan cada celda, y los
 * lados de cada polígono por franjas de latitud (con Eurasia entera, mirar
 * todos sus lados en cada punto sería lento).
 */
function indiceDeFormas(features, franja = 0.25) {
  const poligonos = [];
  for (const f of features) {
    for (const poligono of poligonosDe(f.geometry)) {
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
      const franjas = new Map(); // franja → lados [ax, ay, bx, by, …]
      for (const anillo of poligono) {
        for (let i = 1; i < anillo.length; i++) {
          const [ax, ay] = anillo[i - 1], [bx, by] = anillo[i];
          x0 = Math.min(x0, ax); x1 = Math.max(x1, ax); y0 = Math.min(y0, ay); y1 = Math.max(y1, ay);
          for (let k = Math.floor(Math.min(ay, by) / franja); k <= Math.floor(Math.max(ay, by) / franja); k++) {
            if (!franjas.has(k)) franjas.set(k, []);
            franjas.get(k).push(ax, ay, bx, by);
          }
        }
      }
      if (franjas.size) poligonos.push({ caja: [x0, y0, x1, y1], franjas });
    }
  }
  const celdas = new Map();
  poligonos.forEach(({ caja: [x0, y0, x1, y1] }, i) => {
    for (let cx = Math.floor(x0); cx <= Math.floor(x1); cx++) {
      for (let cy = Math.floor(y0); cy <= Math.floor(y1); cy++) {
        const k = `${cx},${cy}`;
        if (!celdas.has(k)) celdas.set(k, []);
        celdas.get(k).push(i);
      }
    }
  });
  // Par o impar: cuántos lados corta una semirrecta hacia el este (con los agujeros, igual).
  const dentro = (x, y, { caja, franjas }) => {
    if (x < caja[0] || x > caja[2] || y < caja[1] || y > caja[3]) return false;
    const lados = franjas.get(Math.floor(y / franja)) || [];
    let corta = false;
    for (let i = 0; i < lados.length; i += 4) {
      const [ax, ay, bx, by] = [lados[i], lados[i + 1], lados[i + 2], lados[i + 3]];
      if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) corta = !corta;
    }
    return corta;
  };
  return { contiene: (x, y) => (celdas.get(`${Math.floor(x)},${Math.floor(y)}`) || []).some(i => dentro(x, y, poligonos[i])) };
}

/** Las líneas de las formas propias se miran a trozos de esto como mucho (en grados, ~1 km): si van por tierra y, en el borde de una zona, qué hay fuera. */
const TROZO_BORDE = 0.01;

/** La caja y los polígonos de cada forma propia (para el borde de las zonas), aparte: las formas van tal cual al mapa. */
const RECORTES = new WeakMap();

/** Un color de la paleta para una forma propia, siempre el mismo para la misma id. */
function colorDe(id) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % PALETA.length;
}
