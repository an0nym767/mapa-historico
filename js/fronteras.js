/**
 * Fronteras históricas de la capa base (historical-basemaps; ver
 * base/fronteras/FUENTES.md).
 *
 * Los 59 mapas del mundo van en un solo TopoJSON en el que cada línea (una
 * frontera o una costa) se guarda una vez aunque la usen muchos mapas. Al
 * cargarlo, las coordenadas pasan a un Float32Array, que ocupa mucha menos
 * memoria que los arrays del JSON, y para cada año se arma solo el mapa que
 * toca: las formas (para los colores), las fronteras interiores (sin costas,
 * nítidas o difuminadas según su precisión) y un punto por estado para su
 * nombre.
 *
 * Correcciones propias (base/propio/fronteras.geojson del repositorio de
 * datos): una forma con la id de una de aquí la sustituye; con ocultar = si,
 * la quita; sin geometría, solo le cambia el nombre o el color; con una id
 * nueva, se añade en sus fechas.
 */

import { leerFecha, periodo } from './fechas.js';
import { SIEMPRE_ANTES, SIEMPRE_DESPUES } from './tiempo.js';

/** Paleta suave, a juego con el papel del mapa; el importador reparte estos 8 colores. */
// Sin azules: en tierra se confundirían con el mar.
export const PALETA = ['#d9b38c', '#a9c4a0', '#c9a3b8', '#bcbd80', '#e0c47a', '#a9a5dc', '#d4a59a', '#9ccfc0'];

const VACIO = { type: 'FeatureCollection', features: [] };
/** Columnas de la tabla de nombres: inglés (el original), español y alemán. Otros idiomas usan el inglés. */
const COLUMNA = { en: 0, es: 1, de: 2 };

export class Fronteras {
  /** @param {string} base  URL de la app (donde está base/fronteras/) */
  constructor(base) {
    this.base = base;
    this.cache = new Map(); // mapas ya armados (los últimos)
    this.propias = [];
    this.nombresPropios = [];
    this.ocultas = new Set();
    this.renombradas = new Map();
    this.recoloreadas = new Map();
    this.avisos = [];
  }

  async cargar() {
    const [topo, indice] = await Promise.all(['fronteras.topojson', 'indice.json'].map(archivo =>
      fetch(`${this.base}base/fronteras/${archivo}`).then(r => { if (!r.ok) throw new Error(`${archivo}: ${r.status}`); return r.json(); })));
    // Arcos: coordenadas cuantizadas y en diferencias; se pasan a grados en un solo Float32Array.
    const { scale: [sx, sy], translate: [tx, ty] } = topo.transform;
    let total = 0;
    for (const arco of topo.arcs) total += arco.length;
    this.coords = new Float32Array(total * 2);
    this.inicioArco = new Uint32Array(topo.arcs.length + 1);
    let k = 0;
    topo.arcs.forEach((arco, i) => {
      this.inicioArco[i] = k / 2;
      let x = 0, y = 0;
      for (const [dx, dy] of arco) {
        x += dx; y += dy;
        this.coords[k++] = x * sx + tx;
        this.coords[k++] = y * sy + ty;
      }
    });
    this.inicioArco[topo.arcs.length] = k / 2;
    this.objetos = topo.objects;
    this.instantaneas = indice.instantaneas;
    this.nombres = indice.nombres;
    this.etiquetas = indice.etiquetas;
    this.fuente = indice.fuente;
    // En qué mapa está cada id y su forma, para las correcciones propias.
    this.mapaDeId = new Map();
    this.formaDeId = new Map();
    this.instantaneas.forEach((inst, i) => {
      for (const g of this.objetos[inst.objeto].geometries) {
        this.mapaDeId.set(g.id, i);
        this.formaDeId.set(g.id, g);
      }
    });
    this.prepararPropias();
  }

  /** Índice del mapa que corresponde al año astronómico t, o -1 si es anterior al primero. */
  mapaEn(t) {
    let i = -1;
    for (let j = 0; j < this.instantaneas.length && this.instantaneas[j].inicio <= t; j++) i = j;
    return i;
  }

  /** Años [inicio, fin) en que se ve el mapa i. */
  rango(i) {
    return [this.instantaneas[i].inicio, this.instantaneas[i + 1]?.inicio ?? SIEMPRE_DESPUES];
  }

  /** Puntos de un arco (con su sentido: los índices negativos van al revés). */
  arco(i) {
    const k = i >= 0 ? i : ~i;
    const puntos = [];
    for (let j = this.inicioArco[k]; j < this.inicioArco[k + 1]; j++) puntos.push([this.coords[2 * j], this.coords[2 * j + 1]]);
    return i >= 0 ? puntos : puntos.reverse();
  }

  anillo(arcos) {
    const puntos = [];
    for (const i of arcos) {
      const tramo = this.arco(i);
      puntos.push(...(puntos.length ? tramo.slice(1) : tramo)); // cada arco empieza donde acabó el anterior
    }
    return puntos;
  }

  geometria(g) {
    if (g.type === 'Polygon') return { type: 'Polygon', coordinates: g.arcs.map(a => this.anillo(a)) };
    if (g.type === 'MultiPolygon') return { type: 'MultiPolygon', coordinates: g.arcs.map(p => p.map(a => this.anillo(a))) };
    return null;
  }

  /**
   * GeoJSON del mapa i, para MapLibre: formas (con su color), fronteras
   * interiores y puntos para los nombres (en todos los idiomas).
   */
  mapa(i, idiomas) {
    if (i < 0) return { formas: VACIO, lineas: VACIO, nombres: VACIO };
    if (this.cache.has(i)) return this.cache.get(i);
    const geometrias = this.objetos[this.instantaneas[i].objeto].geometries;
    const visibles = geometrias.map(g => !this.ocultas.has(g.id));

    const formas = [];
    geometrias.forEach((g, j) => {
      if (!visibles[j] || g.properties.n === undefined) return; // las tierras sin estado no se colorean
      const geometry = this.geometria(g);
      if (geometry) formas.push({ type: 'Feature', properties: { c: this.recoloreadas.get(g.id) ?? g.properties.c ?? 0 }, geometry });
    });

    // Fronteras interiores: arcos que separan dos formas distintas (no las costas, que son de una sola).
    const lados = new Map();
    geometrias.forEach((g, j) => {
      if (!g.arcs) return;
      const pila = [g.arcs];
      while (pila.length) {
        const x = pila.pop();
        if (typeof x === 'number') {
          const k = x >= 0 ? x : ~x;
          if (!lados.has(k)) lados.set(k, []);
          lados.get(k).push(j);
        } else pila.push(...x);
      }
    });
    const nitidas = [], difusas = [];
    for (const [k, js] of lados) {
      // Con un solo lado visible es costa (o el borde de una forma oculta o sustituida, que dibuja la sustituta).
      const lado = js.filter(j => visibles[j]).map(j => geometrias[j]);
      if (lado.length < 2) continue;
      // Dos trozos del mismo estado, o dos tierras sin estado: no es una frontera.
      if (new Set(lado.map(g => g.properties.n)).size < 2) continue;
      const exacta = lado.every(g => (g.properties.p || 1) >= 3); // nítida solo si lo es para todos sus lados
      (exacta ? nitidas : difusas).push(this.arco(k));
    }
    const lineas = { type: 'FeatureCollection', features: [
      { type: 'Feature', properties: { exacta: true }, geometry: { type: 'MultiLineString', coordinates: unirLineas(nitidas) } },
      { type: 'Feature', properties: { exacta: false }, geometry: { type: 'MultiLineString', coordinates: unirLineas(difusas) } },
    ] };

    // Un nombre por estado; si todas sus formas están ocultas o sustituidas, el nombre también se va.
    // Si alguna de sus formas está renombrada, el estado se escribe con ese nombre (en este mapa).
    const conForma = new Set(geometrias.filter((g, j) => visibles[j]).map(g => g.properties.n));
    const renombres = new Map(geometrias.filter(g => this.renombradas.has(g.id)).map(g => [g.properties.n, this.renombradas.get(g.id)]));
    const nombres = (this.etiquetas[this.instantaneas[i].objeto] || []).filter(([, , n]) => conForma.has(n)).map(([lon, lat, n, z, tam]) => ({
      type: 'Feature',
      properties: {
        z, tam,
        ...Object.fromEntries(idiomas.map(codigo => [`nombre_${codigo}`, this.nombres[n][COLUMNA[codigo] ?? 0]])),
        ...(renombres.get(n) || {}),
      },
      geometry: { type: 'Point', coordinates: [lon, lat] },
    }));

    const resultado = { formas: { type: 'FeatureCollection', features: formas }, lineas, nombres: { type: 'FeatureCollection', features: nombres } };
    this.cache.set(i, resultado);
    if (this.cache.size > 6) this.cache.delete(this.cache.keys().next().value);
    return resultado;
  }

  /**
   * Correcciones propias. `features`: las de base/propio/fronteras.geojson.
   * Se pueden poner antes o después de cargar las fronteras.
   */
  ponerPropias(features) {
    this.propiasCrudas = features || [];
    if (this.instantaneas) this.prepararPropias();
  }

  prepararPropias() {
    this.ocultas = new Set();
    this.renombradas = new Map(); // id de la capa base → nombres propios (sin cambiar su contorno)
    this.recoloreadas = new Map(); // id de la capa base → color propio
    this.propias = [];
    this.nombresPropios = [];
    this.avisos = []; // se ven en los ajustes, con los del resto de los datos
    this.cache.clear();
    const archivo = 'base/propio/fronteras.geojson';
    for (const f of this.propiasCrudas || []) {
      const p = f.properties || {};
      if (!p.id) continue;
      const deLaBase = this.mapaDeId.has(p.id);
      const nombresPropios = Object.fromEntries(Object.entries(p).filter(([c, v]) => c.startsWith('nombre_') && v));
      const color = /^\d+$/.test(String(p.color ?? '').trim()) ? Number(p.color) % PALETA.length : null;
      // Las formas nuevas no deberían llevar una id como las de la capa base («1500-castilla»):
      // si la lleva y no existe, casi seguro es una errata y la forma que se quería cambiar sigue igual.
      if (!deLaBase && /^\d+(ac)?-/.test(p.id)) {
        this.avisos.push(`${archivo}: «${p.id}» no es ninguna frontera de la capa base; ${p.ocultar === 'si' || !f.geometry ? 'no cambia nada' : 'se añade como forma nueva'}`);
      }
      if (deLaBase && !f.geometry && p.ocultar !== 'si') {
        // Sin geometría: solo cambia el nombre o el color, y la forma de la capa base se queda.
        if (Object.keys(nombresPropios).length) this.renombradas.set(p.id, nombresPropios);
        if (color !== null) this.recoloreadas.set(p.id, color);
        continue;
      }
      if (deLaBase) this.ocultas.add(p.id); // sustituida u oculta
      if (p.ocultar === 'si' || !f.geometry) continue;
      // Una sustituta sin fechas propias se ve lo mismo que la forma a la que sustituye.
      let [desde, hasta] = deLaBase ? this.rango(this.mapaDeId.get(p.id)) : [SIEMPRE_ANTES, SIEMPRE_DESPUES];
      try {
        if (p.desde) desde = periodo(leerFecha(String(p.desde)))[0];
        if (p.hasta) hasta = periodo(leerFecha(String(p.hasta)))[1];
      } catch (error) {
        this.avisos.push(`${archivo}: «${p.id}»: ${error.message}`);
        continue;
      }
      // Una sustituta sin nombres, color ni precisión propios conserva los de la forma a la que sustituye.
      const original = deLaBase ? this.formaDeId.get(p.id).properties : {};
      const nombres = Object.keys(nombresPropios).length || original.n === undefined ? nombresPropios : this.nombresDe(original.n);
      const c = color ?? original.c ?? colorDe(p.id);
      this.propias.push({
        type: 'Feature',
        properties: { id: p.id, desde, hasta, exacta: (Number(p.precision) || original.p || 3) >= 3, c },
        geometry: f.geometry,
      });
      const punto = Object.keys(nombres).length ? puntoParaNombre(f.geometry) : null;
      if (punto) {
        this.nombresPropios.push({
          type: 'Feature',
          // Todos los idiomas presentes (vacíos si faltan), para que el mapa elija el nombre como en las demás capas.
          properties: { desde, hasta, z: punto.z, tam: punto.tam, nombre_es: '', nombre_en: '', nombre_de: '', ...nombres },
          geometry: { type: 'Point', coordinates: punto.coordenadas },
        });
      }
    }
  }

  /** Los nombres de la capa base con el número n, como propiedades nombre_<idioma>. */
  nombresDe(n) {
    return Object.fromEntries(Object.entries(COLUMNA).map(([codigo, columna]) => [`nombre_${codigo}`, this.nombres[n][columna]]));
  }

  /** Formas propias (para su capa, que las filtra por año). */
  geojsonPropias() {
    return { type: 'FeatureCollection', features: this.propias };
  }

  /** Un punto con el nombre de cada forma propia, como los de la capa base. */
  geojsonNombresPropios() {
    return { type: 'FeatureCollection', features: this.nombresPropios };
  }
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

/** Área aproximada de un anillo en km² (las coordenadas en grados). */
function areaKm2(anillo) {
  let doble = 0, lat = 0;
  for (let i = 0; i < anillo.length - 1; i++) {
    doble += anillo[i][0] * anillo[i + 1][1] - anillo[i + 1][0] * anillo[i][1];
    lat += anillo[i][1];
  }
  return Math.abs(doble) / 2 * 111.32 ** 2 * Math.cos((lat / Math.max(anillo.length - 1, 1)) * Math.PI / 180);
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
 * tamaño (tam), como los calcula el importador para la capa base.
 */
export function puntoParaNombre(geometria) {
  const poligonos = geometria?.type === 'Polygon' ? [geometria.coordinates] : geometria?.type === 'MultiPolygon' ? geometria.coordinates : [];
  if (!poligonos.length) return null;
  const areas = poligonos.map(pol => areaKm2(pol[0]));
  const mayor = poligonos[areas.indexOf(Math.max(...areas))];
  const centro = centroide(mayor[0]);
  const valor = (x, y) => distanciaConSigno(x, y, mayor) - 0.15 * Math.hypot(x - centro[0], y - centro[1]);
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
  for (let candidata of rejilla(Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys), 24).slice(0, 3)) {
    for (let ronda = 0; ronda < 3; ronda++) {
      const [, x, y, dx, dy] = candidata;
      candidata = [candidata, ...rejilla(x - dx, x + dx, y - dy, y + dy, 8)].sort((a, b) => b[0] - a[0])[0];
    }
    if (candidata[0] > mejor[0]) mejor = candidata;
  }
  const lado = Math.sqrt(Math.max(Math.max(...areas), 1));
  return {
    coordenadas: [mejor[1], mejor[2]].map(v => Math.round(v * 1000) / 1000),
    z: Math.max(0, Math.min(7, Math.log2(4680 / lado))),
    tam: Math.round(Math.sqrt(areas.reduce((a, b) => a + b, 0))),
  };
}

/** Un color de la paleta para una forma propia, siempre el mismo para la misma id. */
function colorDe(id) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % PALETA.length;
}
