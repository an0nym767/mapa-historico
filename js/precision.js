/**
 * Precisión del shader raster de MapLibre en los móviles.
 *
 * Las imágenes georreferenciadas del mapa (los biomas, una imagen de 2880
 * píxeles de ancho para todo el mundo, y las manchas difusas) se veían en
 * bloques al acercarse en el móvil, y no en el escritorio. El shader con el
 * que MapLibre pinta las capas raster recibe la posición dentro de la imagen
 * con precisión media (`mediump`), que en las GPU de los móviles es un número
 * de 16 bits, con 11 cifras binarias: en una imagen de 2880 píxeles, esa
 * posición solo puede caer cada 1,4 píxeles cerca del borde derecho (cada 0,7
 * en el centro), así que el filtro lineal ya no suaviza y se ven escalones del
 * tamaño de un píxel de la imagen, unos 14 km. En el escritorio, `mediump` es
 * de 32 bits y no se nota. Las teselas normales son pequeñas (256 o 512
 * píxeles) y tampoco lo notan.
 *
 * MapLibre ya lee con `highp` las teselas del relieve (el shader `hillshade`);
 * aquí se hace lo mismo con el raster: cuando MapLibre pasa a WebGL el texto
 * del shader, se cambia la declaración de sus dos posiciones. Sin tocar la
 * copia de MapLibre de vendor/, así que vale también después de actualizarla;
 * si una versión nueva cambia ese texto, el cambio deja de aplicarse y se
 * avisa en la consola (y lo detecta la prueba de la 0.13).
 */

const FIRMA = 'uniform sampler2D u_image0;uniform sampler2D u_image1;'; // el shader de fragmentos raster
const MEDIA = 'in vec3 v_pos0;in vec3 v_pos1;';
const ALTA = 'in highp vec3 v_pos0;in highp vec3 v_pos1;';

let aplicada = false;

/** Si MapLibre ya ha compilado su shader raster con las posiciones en highp (para las pruebas). */
export function rasterEnHighp() {
  return aplicada;
}

/** Hace que el shader raster de MapLibre lea las imágenes con precisión alta. Antes de crear el mapa; una vez basta. */
export function usarHighpEnRaster() {
  const proto = globalThis.WebGL2RenderingContext?.prototype;
  if (!proto || proto.shaderSource.highpEnRaster) return;
  const original = proto.shaderSource;
  const conHighp = function (shader, fuente) {
    if (typeof fuente === 'string' && fuente.includes(FIRMA)) {
      if (fuente.includes(MEDIA)) {
        fuente = fuente.replace(MEDIA, ALTA);
        aplicada = true;
      } else if (!fuente.includes(ALTA)) {
        console.warn('precision.js: el shader raster de MapLibre ha cambiado y no se ha podido pasar a highp; en el móvil, los biomas pueden verse en bloques al acercarse');
      }
    }
    return original.call(this, shader, fuente);
  };
  conHighp.highpEnRaster = true;
  proto.shaderSource = conHighp;
}
