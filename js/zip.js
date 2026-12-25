/**
 * Lector y escritor mínimos de archivos .zip: para ver un paquete antes de
 * aplicarlo, y para hacer los paquetes de los elementos a mano y los
 * elementos exportados para Claude.
 *
 * El lector lee el directorio central del .zip y descomprime cada archivo con
 * DecompressionStream, que traen los navegadores modernos. Admite archivos
 * sin comprimir y comprimidos con «deflate», que es lo que generan Python,
 * Windows, macOS y Linux; no admite ZIP64 (más de 4 GB), ni cifrado. El
 * escritor comprime con CompressionStream si el navegador lo tiene y, si no,
 * guarda sin comprimir.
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
  const archivos = []; // [ruta, contenido o la promesa de tenerlo]: se descomprimen todos a la vez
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
    if (metodo === 0) archivos.push([nombre, datos.slice()]);
    else if (metodo === 8) archivos.push([nombre, inflar(datos)]);
    else throw new Error(`«${nombre}» usa una compresión no admitida`);
  }
  return new Map(await Promise.all(archivos.map(async ([nombre, datos]) => [nombre, await datos])));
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

// ── Escritura ───────────────────────────────────────────────────────────────

let tablaCrc = null;

/** CRC-32 (el de los .zip) de unos bytes. */
function crc32(datos) {
  if (!tablaCrc) {
    tablaCrc = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      tablaCrc[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < datos.length; i++) crc = tablaCrc[(crc ^ datos[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

async function desinflar(datos) {
  const flujo = new Blob([datos]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(flujo).arrayBuffer());
}

/**
 * Un .zip con estos archivos.
 * @param {Map<string, string|Uint8Array>} archivos  ruta dentro del .zip → contenido (el texto, en UTF-8)
 * @returns {Promise<Blob>}
 */
export async function escribirZip(archivos) {
  const codificador = new TextEncoder();
  const comprimir = typeof CompressionStream !== 'undefined';
  const partes = [], central = [];
  let posicion = 0;
  for (const [ruta, contenido] of archivos) {
    const nombre = codificador.encode(ruta);
    const datos = typeof contenido === 'string' ? codificador.encode(contenido) : contenido;
    const comprimido = comprimir ? await desinflar(datos) : datos;
    const metodo = comprimir && comprimido.length < datos.length ? 8 : 0;
    const guardado = metodo ? comprimido : datos;
    const crc = crc32(datos);
    // Cabecera local (30 bytes) y entrada del directorio central (46 bytes); nombres en UTF-8 (bit 11).
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, LOCAL, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, metodo, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, guardado.length, true);
    local.setUint32(22, datos.length, true);
    local.setUint16(26, nombre.length, true);
    const entrada = new DataView(new ArrayBuffer(46));
    entrada.setUint32(0, CENTRAL, true);
    entrada.setUint16(4, 20, true);
    entrada.setUint16(6, 20, true);
    entrada.setUint16(8, 0x0800, true);
    entrada.setUint16(10, metodo, true);
    entrada.setUint32(16, crc, true);
    entrada.setUint32(20, guardado.length, true);
    entrada.setUint32(24, datos.length, true);
    entrada.setUint16(28, nombre.length, true);
    entrada.setUint32(42, posicion, true);
    partes.push(local, nombre, guardado);
    central.push(entrada, nombre);
    posicion += 30 + nombre.length + guardado.length;
  }
  const tamanoCentral = central.reduce((suma, p) => suma + p.byteLength, 0);
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, FIN, true);
  fin.setUint16(8, archivos.size, true);
  fin.setUint16(10, archivos.size, true);
  fin.setUint32(12, tamanoCentral, true);
  fin.setUint32(16, posicion, true);
  return new Blob([...partes, ...central, fin], { type: 'application/zip' });
}
