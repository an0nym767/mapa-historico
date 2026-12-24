/**
 * Las formas de un elemento (geometrias.geojson: sus manchas, áreas, líneas y
 * rutas) como filas sencillas, para cambiarlas en la app como lo demás: cada
 * propiedad es una celda de texto, y la geometría, otra («geometria», en
 * JSON). Así la instantánea del elemento (cambios.js) las compara y las junta
 * con las mismas reglas que sus páginas o sus fuentes.
 *
 * Aquí está también lo que se sabe de una forma sin tener que dibujarla: de
 * qué clase es, cuándo se ve y en qué momento pasa una ruta por cada punto.
 * Dibujarlas es cosa de dibujo.js, con las cuentas de trazos.js.
 */

import { leerFecha, periodo } from './fechas.js';

const lista = texto => (texto ? String(texto).split('|').map(s => s.trim()).filter(Boolean) : []);

/** Las celdas que en geometrias.geojson no son un texto, y cómo se escriben allí. */
const COMO_LISTA = { tiempos: JSON.parse, sustituye: lista };

// ── De un rasgo a una fila, y al revés ──────────────────────────────────────

const geometriaComoTexto = ({ type, coordinates }) => JSON.stringify({ type, coordinates });

/** Un rasgo de geometrias.geojson como fila: {id, desde, difusa…, geometria}, todo textos. (De qué elemento es, no: ya se sabe.) */
export function filaDeForma({ properties, geometry }) {
  const fila = {};
  for (const [c, v] of Object.entries(properties || {})) {
    if (c === 'elemento_id' || v === '' || v == null) continue;
    if (c === 'sustituye' && Array.isArray(v)) fila[c] = v.join('|');
    else fila[c] = typeof v === 'object' ? JSON.stringify(v) : String(v);
  }
  if (geometry) fila.geometria = geometriaComoTexto(geometry);
  return fila;
}

export const geometriaDe = fila => (fila.geometria ? JSON.parse(fila.geometria) : null);
export const tiemposDe = fila => (fila.tiempos ? JSON.parse(fila.tiempos) : null);
export const sustituyeDe = fila => lista(fila.sustituye);

const valorDe = (c, texto) => (COMO_LISTA[c] ? COMO_LISTA[c](texto) : texto);

/** El rasgo de geometrias.geojson de una fila. */
export function rasgoDeForma({ id, geometria, ...celdas }, elemento) {
  const properties = { id, elemento_id: elemento };
  for (const [c, v] of Object.entries(celdas)) if (v !== '' && v != null) properties[c] = valorDe(c, v);
  return { type: 'Feature', properties, geometry: geometria ? JSON.parse(geometria) : null };
}

/**
 * Los rasgos de un paquete (con su «accion») que llevan las formas de un
 * elemento de `antes` a `ahora`. En un cambio van solo las propiedades que
 * cambian (un «-» quita la que sobra) y la geometría, si es otra.
 */
export function rasgosEntre(elemento, antes, ahora) {
  const [viejas, nuevas] = [antes, ahora].map(l => new Map((l || []).map(f => [f.id, f])));
  const rasgos = [];
  for (const id of viejas.keys()) if (!nuevas.has(id)) rasgos.push({ type: 'Feature', properties: { accion: 'baja', id }, geometry: null });
  for (const [id, f] of nuevas) {
    const vieja = viejas.get(id);
    if (!vieja) {
      const { type, properties, geometry } = rasgoDeForma(f, elemento);
      rasgos.push({ type, properties: { accion: 'alta', ...properties }, geometry });
      continue;
    }
    const properties = {};
    for (const c of new Set([...Object.keys(vieja), ...Object.keys(f)])) {
      if (c !== 'geometria' && (vieja[c] || '') !== (f[c] || '')) properties[c] = f[c] ? valorDe(c, f[c]) : '-';
    }
    const geometry = (vieja.geometria || '') !== (f.geometria || '') ? geometriaDe(f) : null;
    if (geometry || Object.keys(properties).length) rasgos.push({ type: 'Feature', properties: { accion: 'cambio', id, ...properties }, geometry });
  }
  return rasgos;
}

/** Un GeoJSON con un rasgo por línea, que se puede leer. */
export const comoGeoJson = rasgos => `{"type": "FeatureCollection", "features": [\n${rasgos.map(r => JSON.stringify(r)).join(',\n')}\n]}\n`;

// ── Qué es y cuándo se ve ───────────────────────────────────────────────────

export const esArea = fila => /^\{"type":"(Multi)?Polygon"/.test(fila.geometria || '');

/** La clase de una forma: 'difusa' (una mancha), 'area' (de borde nítido), 'ruta' (con fechas) o 'linea'. */
export function claseDe(fila) {
  if (esArea(fila)) return fila.difusa && fila.difusa !== 'no' ? 'difusa' : 'area';
  return fila.tiempos ? 'ruta' : 'linea';
}

/** Si el esquema 12 no la entiende: una ruta con puntos sin fecha, o una forma que sigue más allá de los 180°. */
export function esDeEsquema13(fila) {
  if ((tiemposDe(fila) || []).some(t => !t)) return true;
  const fuera = c => (typeof c[0] === 'number' ? Math.abs(c[0]) > 180 : c.some(fuera));
  return fuera(geometriaDe(fila)?.coordinates || []);
}

const RAD = Math.PI / 180;
/** Los kilómetros entre dos puntos [lon, lat]. */
export function kmEntre([lon1, lat1], [lon2, lat2]) {
  const a = Math.sin((lat2 - lat1) * RAD / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin((lon2 - lon1) * RAD / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Lo que impide saber cuándo pasa una ruta por sus puntos: {punto, motivo}, con
 * el motivo 'fecha' (no se entiende), 'falta' (el primero y el último la
 * necesitan) u 'orden' (es anterior a la de un punto de antes). null si está bien.
 */
export function problemaDeRuta(tiempos) {
  let antes = -Infinity;
  for (const [punto, t] of tiempos.entries()) {
    if (!t) {
      if (punto === 0 || punto === tiempos.length - 1) return { punto, motivo: 'falta' };
      continue;
    }
    let momento;
    try { [momento] = periodo(leerFecha(String(t))); } catch { return { punto, motivo: 'fecha' }; }
    if (momento < antes) return { punto, motivo: 'orden' };
    antes = momento;
  }
  return null;
}
const MOTIVOS = { fecha: 'hay una fecha mal escrita', falta: 'el primer punto y el último necesitan fecha', orden: 'las fechas deben ir en orden' };

/**
 * El momento (año decimal) en que una ruta pasa por cada punto. `tiempos` trae
 * la fecha de los que la tienen; los demás ('' o null: puntos que solo dan
 * forma al recorrido) se calculan a paso constante entre los dos con fecha que
 * tienen a los lados. Lanza un Error si no se puede (ver problemaDeRuta).
 */
export function momentosDeRuta(puntos, tiempos) {
  if (!Array.isArray(tiempos) || tiempos.length !== puntos.length || puntos.length < 2) throw new Error('«tiempos» necesita una línea simple con una fecha (o nada) por vértice');
  const problema = problemaDeRuta(tiempos);
  if (problema) throw new Error(`«tiempos», punto ${problema.punto + 1}: ${MOTIVOS[problema.motivo]}`);
  const momentos = tiempos.map(t => (t ? periodo(leerFecha(String(t)))[0] : null));
  let previo = 0;
  for (let i = 1; i < momentos.length; i++) {
    if (momentos[i] === null) continue;
    // Los de en medio, según el camino que llevan hecho (si no se mueve, a partes iguales).
    const pasos = [];
    for (let k = previo + 1; k <= i; k++) pasos.push(kmEntre(puntos[k - 1], puntos[k]));
    const total = pasos.reduce((a, b) => a + b, 0);
    let hecho = 0;
    for (let k = previo + 1; k < i; k++) {
      hecho += total > 0 ? pasos[k - previo - 1] / total : 1 / pasos.length;
      momentos[k] = momentos[previo] + hecho * (momentos[i] - momentos[previo]);
    }
    previo = i;
  }
  return momentos;
}
