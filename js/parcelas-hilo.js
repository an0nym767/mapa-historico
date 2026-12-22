/**
 * Las teselas de las parcelas (parcelas.js) en otro hilo: cada una lleva unos
 * milisegundos, y al moverse por un mapa lleno de cultivos se piden muchas.
 *
 * Mensajes: {areas} con las de los datos, cada vez que cambian, y {z, x, y}
 * para cada tesela, de una en una; responde con {tesela} (un ArrayBuffer) o
 * {error}.
 */

import { teselaDeParcelas } from './parcelas.js';

let areas = [];

self.onmessage = ({ data }) => {
  if (data.areas) { areas = data.areas; return; }
  try {
    const { buffer } = teselaDeParcelas(areas, data.z, data.x, data.y);
    self.postMessage({ tesela: buffer }, [buffer]);
  } catch (error) {
    self.postMessage({ error: String(error?.message || error) });
  }
};
