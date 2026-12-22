/**
 * Lo que comparten las texturas (texturas.js) y las parcelas (parcelas.js),
 * que ponen cosas al azar pero siempre en el mismo sitio del mundo: la
 * proyección de Mercator con el mundo de 0 a 1 (x hacia el este desde 180° O;
 * y hacia el sur desde 85° N) y números al azar que dependen solo de sus
 * argumentos.
 */

const RAD = Math.PI / 180;

export const mercX = lon => (lon + 180) / 360;
export const mercY = lat => (1 - Math.log(Math.tan(Math.PI / 4 + Math.max(-85.05, Math.min(85.05, lat)) * RAD / 2)) / Math.PI) / 2;
export const lonDe = x => x * 360 - 180;
export const latDe = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD;

/** Un número entre 0 y 1 al azar, pero siempre el mismo para los mismos (n, i, j, s). */
export function azar(n, i, j, s) {
  let h = Math.imul(n + 0x632be5ab, 0x85ebca6b) ^ Math.imul(i, 0xc2b2ae35) ^ Math.imul(j + 0x5bd1e995, 0x27d4eb2f) ^ Math.imul(s, 0x165667b1);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12; h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
