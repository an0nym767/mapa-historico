/**
 * Arma las fronteras (fronteras.js) fuera del hilo principal. Ver
 * fronteras-cliente.js, que es quien habla con este hilo.
 *
 * Mensajes (cada uno con un número `id`, que vuelve en la respuesta):
 * - {tipo: 'cargar', base} → {tipo: 'listo', cortes}: los años en que cambia algo.
 * - {tipo: 'propias', features, sustituciones} → {propias, nombresPropios, avisos, cortes, nombresSustituidas}: las
 *   correcciones del repositorio de datos y las manchas que sustituyen formas (que añaden cortes).
 * - {tipo: 'mapa', t, idiomas, urls} → {formas, lineas, nombres}: el GeoJSON del año t; con `urls`, como
 *   direcciones de blobs que MapLibre lee en su propio hilo (así no pasan por el principal).
 * Si algo falla: {tipo: 'error', id, mensaje}.
 */

import { Fronteras } from './fronteras.js';

const GUARDAR_BLOBS = 3; // juegos de blobs que se dejan vivos: MapLibre puede no haberlos leído aún
let fronteras = null;
const blobs = [];

/** El GeoJSON como dirección de un blob (se sueltan los de hace más de GUARDAR_BLOBS mapas). */
function comoUrls(datos) {
  const urls = {};
  for (const [clave, geojson] of Object.entries(datos)) {
    urls[clave] = URL.createObjectURL(new Blob([JSON.stringify(geojson)], { type: 'application/json' }));
  }
  blobs.push(Object.values(urls));
  while (blobs.length > GUARDAR_BLOBS) blobs.shift().forEach(url => URL.revokeObjectURL(url));
  return urls;
}

self.onmessage = async ({ data }) => {
  const { id, tipo } = data;
  try {
    if (tipo === 'cargar') {
      fronteras = new Fronteras(data.base);
      await fronteras.cargar();
      self.postMessage({ id, tipo: 'listo', cortes: fronteras.cortes, avisos: fronteras.avisos });
    } else if (tipo === 'propias') {
      fronteras.ponerPropias(data.features, data.sustituciones);
      self.postMessage({
        id, tipo, propias: fronteras.geojsonPropias(), nombresPropios: fronteras.geojsonNombresPropios(), avisos: fronteras.avisos,
        cortes: fronteras.cortes, nombresSustituidas: fronteras.nombresSustituidas,
      });
    } else if (tipo === 'mapa') {
      const { formas, lineas, nombres } = fronteras.mapa(data.t, data.idiomas);
      const datos = { formas, lineas, nombres };
      self.postMessage({ id, tipo, epoca: fronteras.epoca(data.t), datos: data.urls ? comoUrls(datos) : datos });
    }
  } catch (error) {
    self.postMessage({ id, tipo: 'error', mensaje: String(error?.stack || error) });
  }
};
