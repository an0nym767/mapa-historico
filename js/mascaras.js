/**
 * Menos órdenes de dibujo en cada fotograma.
 *
 * MapLibre recorta lo que pinta en cada tesela con una máscara (en el «stencil»
 * de la tarjeta gráfica). Las dibuja, una por tesela, cada vez que la capa
 * siguiente es de otra fuente: dos veces por fotograma, y el doble en el globo.
 * También cuando la capa no tiene nada en esas teselas, que aquí es lo normal:
 * de unas noventa capas encendidas, unas sesenta están vacías en cada sitio y
 * cada año (las rutas, el hielo, los canales…). Con una zona detallada, tres
 * de cada cuatro órdenes de dibujo eran máscaras.
 *
 * Aquí, la máscara que pide una capa se queda apuntada, y se dibuja cuando la
 * primera de sus teselas la va a usar; si no pinta nada, nunca. Lo que se ve es
 * lo mismo. Sin tocar la copia de MapLibre de vendor/ (como precision.js): se
 * cambian dos funciones de la clase que lleva el estado de cada fotograma, al
 * pintar el primero. Si una versión nueva las cambia, esto deja de aplicarse,
 * se avisa en la consola y el mapa va como iba (lo detecta la prueba de la
 * 0.17.4).
 */

let aplicado = false;

/** ¿Se dibujan las máscaras solo cuando hacen falta? (Para las pruebas y el informe de rendimiento.) */
export const mascarasAplazadas = () => aplicado;

function aplazar(clase) {
  const { renderTileClippingMasks: dibujar, stencilModeForClipping: usar } = clase;
  if (typeof dibujar !== 'function' || typeof usar !== 'function') {
    console.warn('mascaras.js: MapLibre ha cambiado y las máscaras se dibujan siempre; el mapa irá algo más lento');
    return;
  }
  clase.renderTileClippingMasks = function (capa, teselas) { this.mascaraPedida = [capa, teselas]; };
  clase.stencilModeForClipping = function (tesela) {
    const pedida = this.mascaraPedida;
    if (pedida) {
      this.mascaraPedida = null;
      dibujar.apply(this, pedida); // si ya están puestas las de su fuente, no hace nada
    }
    return usar.call(this, tesela);
  };
  aplicado = true;
}

/** @param map  el mapa de MapLibre, recién creado */
export function aplazarMascaras(map) {
  const { painter } = map, original = painter?.renderLayer;
  if (aplicado || typeof original !== 'function') return;
  // El estado del fotograma es uno de los datos con los que se pinta cada capa: con la primera basta para llegar a su clase.
  painter.renderLayer = function (...datos) {
    delete this.renderLayer;
    aplazar(Object.getPrototypeOf(datos.find(d => typeof d?.renderTileClippingMasks === 'function') || {}));
    return original.apply(this, datos);
  };
}
