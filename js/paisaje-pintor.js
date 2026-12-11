/**
 * Pinta los mapas de biomas (ver paisaje.js y paisaje-celdas.js) fuera del
 * hilo principal: cada uno lleva unos millones de píxeles y pararía el mapa un
 * momento.
 *
 * Mensajes: {tipo: 'datos', ...} una vez, con la rejilla, los datos y los
 * colores; {tipo: 'pintar', paso, turno} para cada mapa, que devuelve sus
 * píxeles.
 */

import { pintarMapa, posicionesMercator, prepararCeldas } from './paisaje-celdas.js';

let rejilla = null, datos = null, grupoDe = null, grupoHielo = null, colorDe = null, posiciones = null;

self.onmessage = ({ data }) => {
  if (data.tipo === 'datos') {
    ({ rejilla, datos, grupoDe, grupoHielo, colorDe } = data);
    posiciones = posicionesMercator(rejilla, data.ancho, data.alto, data.norte, data.sur);
    return;
  }
  if (data.tipo === 'pintar') {
    const { filas, columnas } = rejilla;
    const celdas = prepararCeldas(datos.subarray(data.paso * filas * columnas, (data.paso + 1) * filas * columnas), rejilla, grupoDe, grupoHielo);
    const pixeles = pintarMapa(celdas, rejilla, posiciones, colorDe);
    self.postMessage({ paso: data.paso, turno: data.turno, pixeles }, [pixeles.buffer]);
  }
};
