/**
 * Arma las fronteras (fronteras.js) fuera del hilo principal. Ver
 * fronteras-cliente.js, que es quien habla con este hilo.
 *
 * Mensajes (cada uno con un número `id`, que vuelve en la respuesta):
 * - {tipo: 'cargar', base} → {tipo: 'listo', cortes, cambios}: los años en que cambia algo, y dónde.
 * - {tipo: 'propias', features, sustituciones} → {propias, nombresPropios, avisos, cortes, cambios, nombresSustituidas}: las
 *   correcciones del repositorio de datos y las manchas que sustituyen formas (que añaden cortes).
 * - {tipo: 'mapa', t, idiomas, urls} → {datos: {formas, lineas, nombres}, trama}: el GeoJSON del año t; con `urls`, como
 *   direcciones de blobs que MapLibre lee en su propio hilo (así no pasan por el principal). Y la versión de la trama de lo
 *   que no era un estado (Fronteras.tramaDe).
 * - {tipo: 'tesela', version, z, x, y, estilo, escala} → {tesela}: una de esa trama, como ImageBitmap.
 * - {tipo: 'zona', caja, desde, hasta} → {formas}: las formas de una caja en esos años, para exportarlas.
 * - {tipo: 'estado', punto, t} → {estado}: el que se ve en un punto, para copiar su forma.
 * - {tipo: 'sin-estado', punto, t} → {lugar}: qué había en un punto en el que no hay un estado (Fronteras.sinEstadoEn); si lo hay, null.
 * - {tipo: 'nombres', patrones} → {nombres}: los de las formas de cada patrón de `sustituye`.
 * - {tipo: 'indice'} → {indice}: todo lo que tiene nombre en la capa base, para el buscador (indice-nombres.js).
 * - {tipo: 'sitio', clave, t} → {sitio}: dónde está algo de ese índice en el año t, o en el más cercano en que se ve bien.
 * Si algo falla: {tipo: 'error', id, mensaje}.
 */

import { enPlano } from './fallos.js';
import { Fronteras } from './fronteras.js';
import { indiceDeBase, sitioDeBase } from './indice-nombres.js';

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
      self.postMessage({ id, tipo: 'listo', cortes: fronteras.cortes, cambios: fronteras.cambios, avisos: fronteras.avisos.map(enPlano) });
    } else if (tipo === 'propias') {
      await fronteras.ponerPropias(data.features, data.sustituciones); // con la tierra, si hace falta (ver cargarTierra)
      self.postMessage({
        id, tipo, propias: fronteras.geojsonPropias(), nombresPropios: fronteras.geojsonNombresPropios(), avisos: fronteras.avisos.map(enPlano),
        cortes: fronteras.cortes, cambios: fronteras.cambios, nombresSustituidas: fronteras.nombresSustituidas,
      });
    } else if (tipo === 'mapa') {
      const { formas, lineas, nombres, trama } = fronteras.mapa(data.t, data.idiomas);
      const datos = { formas, lineas, nombres };
      self.postMessage({ id, tipo, epoca: fronteras.epoca(data.t), datos: data.urls ? comoUrls(datos) : datos, trama });
    } else if (tipo === 'tesela') {
      const tesela = await fronteras.tesela(data);
      self.postMessage({ id, tipo, tesela }, [tesela]);
    } else if (tipo === 'zona') {
      self.postMessage({ id, tipo, formas: fronteras.zona(data.caja, data.desde, data.hasta) });
    } else if (tipo === 'estado') {
      self.postMessage({ id, tipo, estado: fronteras.estadoEn(data.punto, data.t) });
    } else if (tipo === 'sin-estado') {
      self.postMessage({ id, tipo, lugar: fronteras.sinEstadoEn(data.punto, data.t) });
    } else if (tipo === 'nombres') {
      self.postMessage({ id, tipo, nombres: fronteras.nombresDePatrones(data.patrones) });
    } else if (tipo === 'indice') {
      self.postMessage({ id, tipo, indice: await indiceDeBase(fronteras) });
    } else if (tipo === 'sitio') {
      self.postMessage({ id, tipo, sitio: sitioDeBase(fronteras, data.clave, data.t) });
    }
  } catch (error) {
    self.postMessage({ id, tipo: 'error', mensaje: String(error?.stack || error) });
  }
};
