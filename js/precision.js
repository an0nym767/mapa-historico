/**
 * Dos retoques a los shaders de MapLibre.
 *
 * **Precisión** (el de las capas raster: los biomas, una imagen de 2880 píxeles
 * de ancho para todo el mundo, y las manchas difusas). En el móvil, y no en el
 * escritorio, se veían en bloques al acercarse. El shader recibe la posición
 * dentro de la imagen con precisión media (`mediump`), que en las GPU de los
 * móviles es un número de 16 bits, con 11 cifras binarias: en una imagen de 2880
 * píxeles, esa posición solo puede caer cada 1,4 píxeles cerca del borde derecho
 * (cada 0,7 en el centro), así que el filtro lineal ya no suaviza y se ven
 * escalones del tamaño de un píxel de la imagen, unos 14 km. En el escritorio,
 * `mediump` es de 32 bits y no se nota. Las teselas normales son pequeñas (256 o
 * 512 píxeles) y tampoco lo notan. MapLibre ya lee con `highp` las teselas del
 * relieve (el shader `hillshade`); aquí se hace lo mismo con el raster.
 *
 * **Horizonte** (todos los que ponen algo en el globo). Al inclinar el mapa
 * mientras pasa de globo a plano (del zoom 5 al 6) salía a lo lejos un arco
 * blanco, sin biomas. En el globo, lo que queda detrás del horizonte se recorta;
 * durante el paso, MapLibre solo lo recorta en parte. Con las teselas apenas se
 * nota, porque no pide las que están detrás. Pero la imagen de los biomas es una
 * sola para todo el mundo y la dibuja entera: lo de la otra cara caía delante de
 * lo que sí se ve, y su mar, que es transparente, lo tapaba igual. Ahora el
 * horizonte recorta lo mismo durante el paso que en el globo, y a todas las capas
 * por la misma línea.
 *
 * Los dos, sin tocar la copia de MapLibre de vendor/: se cambia el texto de los
 * shaders cuando MapLibre se lo pasa a WebGL. Si una versión nueva cambia ese
 * texto, el retoque deja de aplicarse y se avisa en la consola (y lo detectan
 * las pruebas de la 0.13 y la 0.22).
 */

const RETOQUES = {
  precision: {
    firma: 'uniform sampler2D u_image0;uniform sampler2D u_image1;', // el shader de fragmentos raster
    de: 'in vec3 v_pos0;in vec3 v_pos1;',
    a: 'in highp vec3 v_pos0;in highp vec3 v_pos1;',
    sinEl: 'en el móvil, los biomas pueden verse en bloques al acercarse',
  },
  horizonte: {
    firma: 'vec4 interpolateProjection(vec2 posInTile', // los de vértices, con el globo; los del mapa plano no tienen horizonte
    de: 'result.xyw=mix(flatPosition.xyw,globePosition.xyw,u_projection_transition);',
    a: 'result.xyw=mix(flatPosition.xyw,globePosition.xyw,u_projection_transition);result.z=globeComputeClippingZ(elevatedPos)*result.w;',
    sinEl: 'con el mapa inclinado puede verse un arco sin biomas a lo lejos',
  },
};

const aplicados = new Set();

/** Los retoques que MapLibre ya ha compilado: 'precision' y 'horizonte' (para las pruebas). */
export const retoquesAplicados = () => [...aplicados];

/** Pone los retoques. Antes de crear el mapa; una vez basta. */
export function retocarShaders() {
  const proto = globalThis.WebGL2RenderingContext?.prototype;
  if (!proto || proto.shaderSource.retocado) return;
  const original = proto.shaderSource;
  const conRetoques = function (shader, fuente) {
    if (typeof fuente === 'string') {
      for (const [nombre, { firma, de, a, sinEl }] of Object.entries(RETOQUES)) {
        if (!fuente.includes(firma) || fuente.includes(a)) continue;
        if (fuente.includes(de)) {
          fuente = fuente.replace(de, a);
          aplicados.add(nombre);
        } else console.warn(`precision.js: un shader de MapLibre ha cambiado y no se ha podido retocar; ${sinEl}`);
      }
    }
    return original.call(this, shader, fuente);
  };
  conRetoques.retocado = true;
  proto.shaderSource = conRetoques;
}
