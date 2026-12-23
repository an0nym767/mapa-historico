/**
 * Lo que la app añade a los hilos de MapLibre: se carga dentro de ellos con
 * importScriptInWorkers (ver Mapa.iniciar), para que lean ellos mismos lo que
 * si no pasaría por el hilo principal, el que mueve el mapa.
 *
 * - Los GeoJSON que la app les pasa como blobs: los de las fronteras de cada
 *   año (varios MB), las costas de la prehistoria y las zonas de geografía.
 *   MapLibre no sabe qué es una dirección «blob:» y se la pide al principal: ahí
 *   se leía el JSON, se copiaba para el hilo y, además, volvía una copia entera
 *   de los datos, que MapLibre guarda para quien llame a getData(). Tres pasadas
 *   de varios MB en cada cambio de frontera.
 * - Los ríos de la capa base, en curva (curvas.js): «curvas://» y su dirección.
 *
 * Con `features` sin enumerar, los datos se usan igual en el hilo, pero a la
 * vuelta solo va el objeto vacío. Si el navegador no deja leer aquí los blobs,
 * MapLibre da un error y la app pasa a darle el GeoJSON tal cual (ver el
 * manejador de errores de mapa.js); y si esto no llega a cargarse, lo hace todo
 * el principal, como antes.
 */

import { leerEnCurva } from './curvas.js';

async function leer(direccion, control) {
  const respuesta = await fetch(direccion, { signal: control?.signal });
  if (!respuesta.ok) throw new Error(`${direccion}: ${respuesta.status}`);
  return respuesta.json();
}

const sinVuelta = datos => {
  if (datos?.features) Object.defineProperty(datos, 'features', { enumerable: false });
  return { data: datos };
};

if (self.addProtocol) {
  for (const protocolo of ['blob:http', 'blob:https']) self.addProtocol(protocolo, async ({ url }, control) => sinVuelta(await leer(url, control)));
  self.addProtocol('curvas', async ({ url }, control) => sinVuelta(await leerEnCurva(url, control?.signal)));
}
