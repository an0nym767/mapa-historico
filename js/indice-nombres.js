/**
 * Los nombres de la capa base, para el buscador: los estados, los pueblos y las
 * culturas del mapa político, y los ríos y los lagos. Se hace en el hilo de las
 * fronteras (fronteras-hilo.js), que ya las tiene leídas, la primera vez que se
 * busca algo; al elegir uno, se le pide aquí dónde está.
 */

import { anioCercano, juntar, preparar } from './busqueda.js';
import { SIEMPRE_ANTES, SIEMPRE_DESPUES } from './tiempo.js';
import { CLASES } from './fronteras.js';
import { poligonosDe } from './recorte.js';

const IDIOMAS = ['es', 'en', 'de'];

/** Los nombres de un objeto con nombre_es, nombre_en…: {es, en…}, sin los vacíos. */
const nombresDe = fila => Object.fromEntries(Object.entries(fila).filter(([c, v]) => c.startsWith('nombre_') && v).map(([c, v]) => [c.slice(7), v]));
const claveDe = nombres => nombres.es || Object.values(nombres)[0] || '';

/** Lo que tiene nombre en el mapa político, junto lo que se llama igual (un estado son muchas piezas, una por cada vez que cambió). */
function delMapaPolitico(fronteras) {
  const porNombre = new Map();
  const apuntar = (nombres, clase, desde, hasta, tam) => {
    const clave = claveDe(nombres);
    if (!clave) return;
    if (!porNombre.has(clave)) porNombre.set(clave, { nombres, tramos: [], clases: new Map(), tam: 0 });
    const suyo = porNombre.get(clave);
    suyo.tramos.push([desde, hasta]);
    suyo.clases.set(clase, (suyo.clases.get(clase) || 0) + Math.min(hasta - desde, 1e4));
    suyo.tam = Math.max(suyo.tam, tam || 0);
  };
  for (const pieza of fronteras.piezas) {
    if (pieza.n === undefined || fronteras.ocultas.has(pieza.id)) continue;
    const [oeste, , este] = fronteras.cajaDePieza(pieza), [desde, hasta] = pieza.vista || [pieza.desde, pieza.hasta];
    if (oeste > este) continue; // no se ve nunca: la tapan otras
    apuntar(nombresDe({ ...fronteras.nombresDe(pieza.n), ...fronteras.renombradas.get(pieza.id) }), CLASES[fronteras.claseDe(pieza)], desde, hasta, pieza.tam);
  }
  for (const grupo of fronteras.agrupaciones) {
    if (!fronteras.ocultas.has(grupo.id)) apuntar(nombresDe({ ...fronteras.nombresDe(grupo.n), ...fronteras.renombradas.get(grupo.id) }), 'estado', grupo.desde, grupo.hasta, grupo.tam);
  }
  for (const { properties: { id, desde, hasta, clase } } of fronteras.propias) apuntar(nombresDe(fronteras.nombresDePropias.get(id) || {}), CLASES[clase], desde, hasta, 300);
  return [...porNombre].map(([clave, { nombres, tramos, clases, tam }]) => (
    { clase: [...clases].sort((a, b) => b[1] - a[1])[0][0], clave, nombres, periodos: juntar(tramos), peso: Math.min(1, tam / 3000), formas: preparar(nombres) }));
}

/** Los ríos y los lagos con nombre, por su id; y sus rasgos, que se quedan en `fronteras.aguas` para decir luego dónde están. */
async function lasAguas(fronteras) {
  const leer = archivo => fetch(`${fronteras.base}base/aguas/${archivo}.geojson`).then(r => (r.ok ? r.json() : null)).catch(() => null);
  const [rios, lagos] = await Promise.all(['rios', 'lagos'].map(leer));
  const salida = new Map();
  fronteras.aguas = new Map();
  for (const [clase, datos] of [['rio', rios], ['lago', lagos]]) {
    for (const rasgo of datos?.features || []) {
      const { id, desde = SIEMPRE_ANTES, hasta = SIEMPRE_DESPUES, rango = 9 } = rasgo.properties, nombres = nombresDe(rasgo.properties);
      if (!id || !claveDe(nombres)) continue;
      if (!salida.has(id)) {
        salida.set(id, { clase, clave: id, nombres, tramos: [], peso: 0 });
        fronteras.aguas.set(id, []);
      }
      const suyo = salida.get(id);
      suyo.tramos.push([desde, hasta]);
      suyo.peso = Math.max(suyo.peso, (10 - Math.min(9, rango)) / 20);
      fronteras.aguas.get(id).push({ desde, hasta, geometry: rasgo.geometry });
    }
  }
  return [...salida.values()].map(({ tramos, ...resto }) => ({ ...resto, periodos: juntar(tramos), formas: preparar(resto.nombres) }));
}

/**
 * Todo lo que tiene nombre en la capa base.
 * @returns {Promise<object[]>}  de cada cosa: `clase` (una de CLASES, 'rio' o 'lago'), `clave` (con la que se pide su
 *   sitio), `nombres` por idioma, `formas` (busqueda.js), `periodos` y `peso`, su importancia, de 0 a 1
 */
export async function indiceDeBase(fronteras) {
  return [...delMapaPolitico(fronteras), ...await lasAguas(fronteras)];
}

const COORDENADAS = { MultiPolygon: 'Polygon', MultiLineString: 'LineString', MultiPoint: 'Point' };
/** Varias geometrías del mismo estilo, en una; null, si no hay ninguna. */
function enUna(geometrias) {
  const partes = geometrias.flatMap(({ type, coordinates }) => (COORDENADAS[type] ? coordinates.map(c => [COORDENADAS[type], c]) : [[type, coordinates]]));
  const tipo = partes[0]?.[0];
  return tipo ? { type: `Multi${tipo}`, coordinates: partes.filter(([suyo]) => suyo === tipo).map(([, c]) => c) } : null;
}

/**
 * El año al que hay que ir desde t para ver algo: t, si entonces existe; si no,
 * el más cercano en que mide al menos la mitad de lo que llegó a medir. En su
 * último año, de un imperio puede quedar un rincón.
 * @param {{desde: number, hasta: number, tam: number}[]} partes  las suyas, con lo que mide cada una (un lado, en km)
 */
export function anioParaVer(partes, t) {
  if (!partes.length || partes.some(({ desde, hasta }) => desde <= t && t < hasta)) return t;
  const cortes = [...new Set(partes.flatMap(({ desde, hasta }) => [desde, hasta]))].sort((a, b) => a - b);
  const tramos = cortes.slice(1).map((fin, i) => [cortes[i], fin, partes.reduce((suma, p) => suma + (p.desde <= cortes[i] && fin <= p.hasta ? (p.tam || 1) ** 2 : 0), 0)]).filter(x => x[2]);
  const mayor = Math.max(...tramos.map(x => x[2]));
  return anioCercano(tramos.filter(x => x[2] >= mayor / 2), t);
}

/**
 * Dónde está algo del índice en el año t o, si entonces no existe, en el más
 * cercano en que se ve bien: {anio (ese), geometria, punto (el de su nombre),
 * tam}, lo que haya.
 */
export function sitioDeBase(fronteras, clave, cuando) {
  let t = cuando;
  const ahora = ({ desde, hasta }) => desde <= t && t < hasta;
  const agua = fronteras.aguas?.get(clave);
  if (agua) {
    t = anioParaVer(agua, t);
    return { anio: t, geometria: enUna(agua.filter(ahora).map(x => x.geometry)) };
  }
  const deNombre = (id, n) => claveDe(nombresDe({ ...(n === undefined ? {} : fronteras.nombresDe(n)), ...fronteras.renombradas.get(id) })) === clave;
  const suyas = fronteras.piezas.filter(p => p.n !== undefined && !fronteras.ocultas.has(p.id) && deNombre(p.id, p.n));
  const propias = fronteras.propias.filter(f => claveDe(nombresDe(fronteras.nombresDePropias.get(f.properties.id) || {})) === clave);
  const grupos = fronteras.agrupaciones.filter(g => !fronteras.ocultas.has(g.id) && deNombre(g.id, g.n));
  t = anioParaVer([
    ...suyas.filter(p => !p.vista || p.vista[0] < p.vista[1]).map(p => ({ desde: p.vista?.[0] ?? p.desde, hasta: p.vista?.[1] ?? p.hasta, tam: p.tam })),
    ...propias.map(({ properties: { desde, hasta } }) => ({ desde, hasta, tam: 300 })), ...grupos,
  ], t);
  const geometrias = [...suyas.filter(p => ahora(p) && !fronteras.quitada(p.id, t)).map(p => fronteras.geometria(p, t)), ...propias.filter(f => ahora(f.properties)).map(f => f.geometry)]
    .filter(g => g && poligonosDe(g).length);
  if (geometrias.length) return { anio: t, geometria: enUna(geometrias) };
  // Solo el nombre de una agrupación (Cliopatria): dónde se escribe, y lo que mide.
  const grupo = grupos.find(ahora);
  return grupo ? { anio: t, punto: [grupo.lon, grupo.lat], tam: grupo.tam } : { anio: t };
}
