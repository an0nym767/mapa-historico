/**
 * Un dibujo pequeño (SVG) de unas formas del mapa: para reconocerlas en el
 * editor y para ver cómo ha cambiado una (comparar.js).
 */

import { mercX, mercY } from './rejilla.js';
import { poligonosDe } from './recorte.js';

const MARGEN = 7, CERCA = 0.6; // px: el hueco alrededor, y a cuánto dos puntos son el mismo

/**
 * @param {{geometria: object, color: string, como?: 'mancha'|'area'|'linea'|'ruta'|'antes'|'tenue'}[]} formas  de abajo
 *   arriba. Se encuadran todas menos las tenues, de las que se ve lo que caiga dentro; «antes» es la versión anterior.
 * @returns {string} el SVG, o '' si no hay nada que dibujar
 */
export function miniatura(formas, { ancho = 112, alto = 84 } = {}) {
  const tiras = ({ type, coordinates }) => (type === 'LineString' ? [coordinates] : type === 'MultiLineString' ? coordinates : poligonosDe({ type, coordinates }).flat());
  const hechas = formas.filter(f => f.geometria).map(f => ({ ...f, cerrada: f.geometria.type.endsWith('Polygon'), tiras: tiras(f.geometria).map(t => t.map(([lon, lat]) => [mercX(lon), mercY(lat)])) }));
  const puntos = hechas.filter(f => f.como !== 'tenue').flatMap(f => f.tiras.flat());
  if (!puntos.length) return '';
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of puntos) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const escala = Math.min((ancho - 2 * MARGEN) / Math.max(1e-9, x1 - x0), (alto - 2 * MARGEN) / Math.max(1e-9, y1 - y0));
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const camino = ({ tiras: ts, cerrada }) => ts.map(t => {
    let salida = '', [px, py] = [Infinity, Infinity];
    t.forEach(([x, y], i) => {
      const [a, b] = [(x - cx) * escala + ancho / 2, (y - cy) * escala + alto / 2];
      if (i && i < t.length - 1 && Math.abs(a - px) + Math.abs(b - py) < CERCA) return;
      salida += `${i ? 'L' : 'M'}${a.toFixed(1)} ${b.toFixed(1)}`;
      [px, py] = [a, b];
    });
    return salida + (cerrada ? 'Z' : '');
  }).join('');
  const trazo = f => {
    const color = /^#[0-9a-f]{6}$/i.test(f.color) ? f.color : '#7a6a58', d = camino(f);
    if (f.como === 'antes') return `<path d="${d}" fill="none" stroke="#6b5a47" stroke-width="1.4" stroke-dasharray="3 2.5"/>`;
    if (f.como === 'tenue') return `<path d="${d}" fill="${f.cerrada ? color : 'none'}" fill-opacity=".12" stroke="${color}" stroke-opacity=".3" stroke-width="1"/>`;
    if (!f.cerrada) return `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.4"${f.como === 'ruta' ? ' stroke-dasharray="4 3"' : ''}/>`;
    return f.como === 'mancha' ? `<path d="${d}" fill="${color}" fill-opacity=".5" fill-rule="evenodd" stroke="none" style="filter:blur(1.6px)"/>`
      : `<path d="${d}" fill="${color}" fill-opacity=".35" fill-rule="evenodd" stroke="${color}" stroke-width="1.3"/>`;
  };
  return `<svg class="miniatura" viewBox="0 0 ${ancho} ${alto}" aria-hidden="true">${hechas.map(trazo).join('')}</svg>`;
}
