/**
 * Las cuentas de las zonas de geografía (zonas.js) en otro hilo: restar las
 * zonas al mar del mundo, que tiene unos 60 000 vértices, lleva de 0,1 a
 * 0,5 s, y en el principal pararía el mapa.
 *
 * Mensaje: {id, zonas: [geometría…], capas: {nombre: fuente}, curvas}, donde cada
 * fuente es la dirección de un GeoJSON (los de base/, o los blobs del mar de
 * cada época que arma costas.js) o el GeoJSON mismo; con `curvas`, lo que queda
 * se pone en curva (los ríos; curvas.js). Respuesta: {id, capas:
 * {nombre: texto del GeoJSON recortado}} o {id, error}. Los GeoJSON leídos se
 * guardan (los últimos), porque las mismas capas se recortan una y otra vez
 * al mover el deslizador.
 */

import { enCurva } from './curvas.js';
import { prepararZonas, restarColeccion } from './zonas.js';

const GUARDADOS = 6;
const leidos = new Map(); // dirección → GeoJSON

async function leer(fuente) {
  if (typeof fuente !== 'string') return fuente;
  if (leidos.has(fuente)) return leidos.get(fuente);
  const r = await fetch(fuente);
  if (!r.ok) throw new Error(`${fuente}: ${r.status}`);
  const datos = await r.json();
  leidos.set(fuente, datos);
  if (leidos.size > GUARDADOS) leidos.delete(leidos.keys().next().value);
  return datos;
}

self.onmessage = async ({ data }) => {
  try {
    const z = prepararZonas(data.zonas);
    const capas = {};
    for (const [nombre, fuente] of Object.entries(data.capas)) {
      const resto = restarColeccion(await leer(fuente), z);
      capas[nombre] = JSON.stringify(data.curvas ? enCurva(resto) : resto);
    }
    self.postMessage({ id: data.id, capas });
  } catch (error) {
    self.postMessage({ id: data.id, error: String(error?.message || error) });
  }
};
