/**
 * Lector mínimo de archivos .zip, para ver un paquete antes de aplicarlo.
 *
 * Lee el directorio central del .zip y descomprime cada archivo con
 * DecompressionStream, que traen los navegadores modernos. Admite archivos
 * sin comprimir y comprimidos con «deflate», que es lo que generan Python,
 * Windows, macOS y Linux; no admite ZIP64 (más de 4 GB), ni cifrado.
 */

const LOCAL = 0x04034b50, CENTRAL = 0x02014b50, FIN = 0x06054b50;

/**
 * @param {ArrayBuffer} buffer
 * @returns {Promise<Map<string, Uint8Array>>} ruta dentro del .zip → contenido
 */
export async function leerZip(buffer) {
  const vista = new DataView(buffer);
  // El registro final está en los últimos 22 bytes, más un comentario opcional de hasta 64 KB.
  let fin = -1;
  for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 22 - 65535); i--) {
    if (vista.getUint32(i, true) === FIN) { fin = i; break; }
  }
  if (fin < 0) throw new Error('no es un archivo .zip');
  const total = vista.getUint16(fin + 10, true);
  let posicion = vista.getUint32(fin + 16, true);
  if (posicion === 0xffffffff) throw new Error('.zip demasiado grande (ZIP64)');

  const decodificador = new TextDecoder();
  const archivos = new Map();
  for (let n = 0; n < total; n++) {
    if (vista.getUint32(posicion, true) !== CENTRAL) throw new Error('.zip dañado');
    const metodo = vista.getUint16(posicion + 10, true);
    const comprimido = vista.getUint32(posicion + 20, true);
    const largoNombre = vista.getUint16(posicion + 28, true);
    const largoExtra = vista.getUint16(posicion + 30, true);
    const largoComentario = vista.getUint16(posicion + 32, true);
    const local = vista.getUint32(posicion + 42, true);
    const nombre = decodificador.decode(new Uint8Array(buffer, posicion + 46, largoNombre));
    posicion += 46 + largoNombre + largoExtra + largoComentario;
    if (nombre.endsWith('/')) continue; // carpeta

    if (vista.getUint32(local, true) !== LOCAL) throw new Error('.zip dañado');
    const inicio = local + 30 + vista.getUint16(local + 26, true) + vista.getUint16(local + 28, true);
    const datos = new Uint8Array(buffer, inicio, comprimido);
    if (metodo === 0) archivos.set(nombre, datos.slice());
    else if (metodo === 8) archivos.set(nombre, await inflar(datos));
    else throw new Error(`«${nombre}» usa una compresión no admitida`);
  }
  return archivos;
}

async function inflar(datos) {
  const flujo = new Blob([datos]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(flujo).arrayBuffer());
}

/**
 * Los archivos de un paquete, sin la carpeta que los envuelve (si todos van
 * dentro de una sola) y sin los archivos ocultos que añaden algunos sistemas.
 */
export function sinCarpetaRaiz(archivos) {
  const utiles = [...archivos].filter(([ruta]) => !ruta.split('/').some(parte => parte.startsWith('.') || parte === '__MACOSX'));
  const primeras = new Set(utiles.map(([ruta]) => ruta.split('/')[0]));
  if (primeras.size === 1 && utiles.every(([ruta]) => ruta.includes('/'))) {
    return new Map(utiles.map(([ruta, datos]) => [ruta.slice(ruta.indexOf('/') + 1), datos]));
  }
  return new Map(utiles);
}
