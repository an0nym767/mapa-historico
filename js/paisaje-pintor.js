/**
 * Pinta los mapas de biomas (ver paisaje.js y paisaje-celdas.js) fuera del
 * hilo principal: cada uno lleva unos millones de píxeles y pararía el mapa un
 * momento.
 *
 * Mensajes: {tipo: 'datos', ...} una vez, con la rejilla, los datos y los
 * colores; {tipo: 'pintar', paso} para cada mapa, que devuelve la imagen ya
 * en PNG ({paso, png}) o, si este navegador no puede hacer el PNG fuera del
 * hilo principal (sin OffscreenCanvas), sus píxeles ({paso, pixeles}).
 */

import { desenfocar, pintarMapa, posicionesMercator, prepararCeldas } from './paisaje-celdas.js';

let rejilla = null, datos = null, grupoDe = null, grupoHielo = null, colorDe = null, posiciones = null;
const conPng = typeof OffscreenCanvas !== 'undefined' && 'convertToBlob' in OffscreenCanvas.prototype;

self.onmessage = async ({ data }) => {
  if (data.tipo === 'datos') {
    ({ rejilla, datos, grupoDe, grupoHielo, colorDe } = data);
    posiciones = posicionesMercator(rejilla, data.ancho, data.alto, data.norte, data.sur);
    return;
  }
  if (data.tipo === 'pintar') {
    const { filas, columnas } = rejilla;
    const celdas = prepararCeldas(datos.subarray(data.paso * filas * columnas, (data.paso + 1) * filas * columnas), rejilla, grupoDe, grupoHielo);
    const pixeles = desenfocar(pintarMapa(celdas, rejilla, posiciones, colorDe), posiciones.ancho, posiciones.alto);
    if (conPng) {
      try {
        const canvas = new OffscreenCanvas(posiciones.ancho, posiciones.alto);
        canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixeles.buffer), posiciones.ancho, posiciones.alto), 0, 0);
        self.postMessage({ paso: data.paso, png: await canvas.convertToBlob({ type: 'image/png' }) });
        return;
      } catch (error) {
        console.warn('Biomas: no se pudo hacer el PNG en este hilo; se hace en el principal', error);
      }
    }
    self.postMessage({ paso: data.paso, pixeles }, [pixeles.buffer]);
  }
};
