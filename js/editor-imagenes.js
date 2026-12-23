/**
 * Una imagen del dispositivo, lista para tus datos: con el tamaño que pide el
 * esquema (1600 px de ancho como mucho, y mejor por debajo de 500 KB).
 *
 * Una foto se vuelve a guardar siempre: así pesa menos y pierde los datos que
 * lleva dentro (el sitio y la hora en que se hizo). Los dibujos pequeños en PNG
 * o GIF y los SVG se quedan como están.
 */

import { idDesdeTitulo } from './editor-datos.js';

const ANCHO_MAX = 1600, ALTO_MAX = 2400; // px
const BYTES_DIBUJO = 600_000; // un PNG o un GIF que pese menos no se toca
const CALIDADES = [0.88, 0.8, 0.7]; // JPEG: la primera que deje la foto por debajo de BYTES_FOTO
const BYTES_FOTO = 700_000;

/**
 * @param {File} archivo
 * @returns {Promise<{blob: Blob, extension: string}>}  lanza un Error si el navegador no sabe leerla
 */
export async function prepararImagen(archivo) {
  if (archivo.type === 'image/svg+xml' || /\.svg$/i.test(archivo.name)) return { blob: archivo, extension: 'svg' };
  const mapa = await createImageBitmap(archivo); // ya girada como dice la foto
  const dibujo = { 'image/png': 'png', 'image/gif': 'gif' }[archivo.type];
  const escala = Math.min(1, ANCHO_MAX / mapa.width, ALTO_MAX / mapa.height);
  if (dibujo && archivo.size <= BYTES_DIBUJO && (escala === 1 || dibujo === 'gif')) return { blob: archivo, extension: dibujo };

  const lienzo = Object.assign(document.createElement('canvas'), { width: Math.round(mapa.width * escala), height: Math.round(mapa.height * escala) });
  const ctx = lienzo.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  const pintar = fondo => {
    ctx.clearRect(0, 0, lienzo.width, lienzo.height);
    if (fondo) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, lienzo.width, lienzo.height); } // un JPEG no tiene partes transparentes
    ctx.drawImage(mapa, 0, 0, lienzo.width, lienzo.height);
  };
  const guardar = (tipo, calidad) => new Promise((listo, mal) => { lienzo.toBlob(b => (b ? listo(b) : mal(new Error('toBlob'))), tipo, calidad); });
  if (dibujo === 'png') {
    pintar(false);
    const blob = await guardar('image/png');
    if (blob.size <= BYTES_DIBUJO) return { blob, extension: 'png' };
  }
  pintar(true);
  let blob = null;
  for (const calidad of CALIDADES) {
    blob = await guardar('image/jpeg', calidad);
    if (blob.size <= BYTES_FOTO) break;
  }
  return { blob, extension: 'jpg' };
}

/** La ruta de una imagen nueva de un elemento, a partir del nombre de su archivo, que no esté ya usada. */
export function rutaDeImagen(id, nombre, extension, usadas) {
  const libres = new Set([...usadas].filter(r => r.startsWith(`imagenes/${id}/`)).map(r => r.slice(id.length + 10).replace(/\.[^.]*$/, '')));
  return `imagenes/${id}/${idDesdeTitulo(nombre.replace(/\.[^.]*$/, ''), libres, 'imagen')}.${extension}`;
}
