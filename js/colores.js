/** Cuentas con colores #rrggbb. */

/** Sus tres canales, de 0 a 255. */
export const canalesDe = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));

/** Mezcla de dos colores: `parte` del primero (de 0 a 1) y el resto del segundo. */
export function mezclar(color, otro, parte) {
  const [x, y] = [canalesDe(color), canalesDe(otro)];
  return `#${x.map((v, i) => Math.round(v * parte + y[i] * (1 - parte)).toString(16).padStart(2, '0')).join('')}`;
}
