/**
 * Pinta los mapas de biomas (ver paisaje.js y paisaje-celdas.js) fuera del
 * hilo principal: cada uno lleva unos millones de píxeles y pararía el mapa un
 * momento.
 *
 * Mensajes: {tipo: 'datos', ...} una vez, con la rejilla, los datos y los
 * colores; {tipo: 'pintar', clave, paso, ancho, alto} para cada mapa, que
 * devuelve la imagen lista para la tarjeta gráfica ({clave, imagen}, un
 * ImageBitmap) o, si este navegador no puede hacerla fuera del hilo principal,
 * sus píxeles ({clave, pixeles}); si algo falla, {clave, error}.
 */

import { desenfocar, pintarMapa, posicionesMercator, prepararCeldas } from './paisaje-celdas.js';

let rejilla = null, datos = null, grupoDe = null, grupoHielo = null, colorDe = null, norte = 0, sur = 0;
const posicionesDe = new Map(); // ancho → posicionesMercator()

self.onmessage = async ({ data }) => {
  if (data.tipo === 'datos') {
    ({ rejilla, datos, grupoDe, grupoHielo, colorDe, norte, sur } = data);
    return;
  }
  const { clave } = data;
  try {
    const pixeles = pintar(data), imagen = await comoImagen(pixeles, data);
    if (imagen) self.postMessage({ clave, imagen }, [imagen]);
    else self.postMessage({ clave, pixeles }, [pixeles.buffer]);
  } catch (error) {
    self.postMessage({ clave, error: String(error) });
  }
};

function pintar({ paso, ancho, alto }) {
  const { filas, columnas } = rejilla;
  if (!posicionesDe.has(ancho)) posicionesDe.set(ancho, posicionesMercator(rejilla, ancho, alto, norte, sur));
  const celdas = prepararCeldas(datos.subarray(paso * filas * columnas, (paso + 1) * filas * columnas), rejilla, grupoDe, grupoHielo);
  return desenfocar(pintarMapa(celdas, rejilla, posicionesDe.get(ancho), colorDe), ancho, alto);
}

/** Los píxeles como imagen, o null si aquí no se puede. */
async function comoImagen(pixeles, { ancho, alto }) {
  try {
    return await createImageBitmap(new ImageData(new Uint8ClampedArray(pixeles.buffer), ancho, alto), { premultiplyAlpha: 'premultiply' });
  } catch (error) {
    console.warn('Biomas: no se pudo hacer la imagen en este hilo; se hace en el principal', error);
    return null;
  }
}
