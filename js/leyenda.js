/**
 * La leyenda de los biomas (plegable, en la esquina de abajo a la derecha): cada
 * uno con una muestra de cómo se ve en el mapa, con el color que se pinta (el
 * suyo mezclado con el papel, ver paisaje.js) y, encima, lo que lleva al
 * acercarse: su signo (texturas.js) o, en los cultivos, unas parcelas.
 */

import { coloresDeParcelas } from './areas-bioma.js';
import { CLASES } from './signos.js';
import { signoDe } from './texturas.js';

const ANCHO = 52, ALTO = 32; // píxeles de una muestra: el doble de lo que mide en la pantalla, como los signos

/** Un trozo del mosaico de parcelas: [x, y, ancho, alto, tono]. */
const PARCELAS = [[0, 0, 19, 13, 0], [19, 0, 15, 13, 3], [34, 0, 18, 13, 1], [0, 13, 13, 19, 4], [13, 13, 17, 19, 2], [30, 13, 22, 9, 5], [30, 22, 22, 10, 0]];

/**
 * @param {{color: string, propio: string, textura: string}} bioma  el color pintado, el suyo y qué lleva encima
 * @param {boolean} conTexturas  si el mapa las lleva
 */
function muestra({ color, propio, textura }, conTexturas) {
  const lienzo = Object.assign(document.createElement('canvas'), { width: ANCHO, height: ALTO, className: 'muestra' });
  const c = lienzo.getContext('2d');
  c.fillStyle = color;
  c.fillRect(0, 0, ANCHO, ALTO);
  if (!conTexturas) return lienzo;
  if (textura === 'parcelas') {
    const { colores, bordes } = coloresDeParcelas(color);
    for (const [x, y, ancho, alto, tono] of PARCELAS) {
      c.fillStyle = colores[tono];
      c.strokeStyle = bordes[tono];
      c.fillRect(x, y, ancho, alto);
      c.strokeRect(x, y, ancho, alto);
    }
    return lienzo;
  }
  const signo = signoDe(textura, propio);
  if (signo) {
    // putImageData no mezcla: el signo, en su lienzo, y de ahí a la muestra.
    const suyo = Object.assign(document.createElement('canvas'), { width: signo.width, height: signo.height });
    suyo.getContext('2d').putImageData(signo, 0, 0);
    c.globalAlpha = CLASES.texturas.opacidad;
    c.drawImage(suyo, (ANCHO - signo.width) / 2, (ALTO - signo.height) / 2);
  }
  return lienzo;
}

/** Los contenidos de la leyenda. `biomas`: los de Paisaje.leyenda(). */
export function contenidoDeLeyenda(biomas, { titulo, nota, conTexturas }) {
  const resumen = Object.assign(document.createElement('summary'), { textContent: titulo });
  const lista = document.createElement('ul');
  for (const bioma of biomas) {
    const fila = document.createElement('li');
    fila.append(muestra(bioma, conTexturas), document.createTextNode(bioma.nombre));
    lista.append(fila);
  }
  return [resumen, lista, Object.assign(document.createElement('p'), { textContent: nota })];
}
