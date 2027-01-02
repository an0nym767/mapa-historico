/**
 * Las fuentes del mapa, en el botón ⓘ de la esquina. Cuáles son lo lleva la cuenta
 * MapLibre (cada fuente de datos trae la suya), pero las escribe todas seguidas,
 * separadas por « | », a lo ancho de la pantalla. En cuanto las pone, aquí se pasan
 * a una lista, una por línea; el tamaño de la caja es cosa de app.css.
 */

const ENTRE = ' | ';

/** Lo que hay en la caja, en una lista. De cada una, en negrita, de qué es: lo que va antes de los dos puntos. */
function enLista(caja) {
  const lista = document.createElement('ul');
  let fila = null;
  const otra = () => { fila = document.createElement('li'); lista.append(fila); };
  otra();
  for (const nodo of [...caja.childNodes]) {
    if (nodo.nodeType !== Node.TEXT_NODE) { fila.append(nodo); continue; }
    nodo.data.split(ENTRE).forEach((texto, k) => { if (k) otra(); if (texto) fila.append(texto); });
  }
  lista.normalize(); // los textos seguidos, en uno
  for (const li of lista.children) {
    const [, que] = /^\s*([^:]+:)/.exec(li.firstChild?.data || '') || [];
    if (!que) continue;
    li.firstChild.data = li.firstChild.data.slice(li.firstChild.data.indexOf(que) + que.length);
    li.prepend(Object.assign(document.createElement('b'), { textContent: que }));
  }
  caja.replaceChildren(lista);
}

/**
 * Pone los créditos en lista cada vez que MapLibre los escribe.
 * @param {HTMLElement} control  el suyo (.maplibregl-ctrl-attrib)
 * @param {() => void} alCambiar  cuando la caja cambia de tamaño: al abrirla, al cerrarla o si salen otras fuentes
 * @returns {() => void} para dejar de hacerlo
 */
export function creditosEnLista(control, alCambiar) {
  const caja = control.querySelector('.maplibregl-ctrl-attrib-inner');
  const mirar = () => { if (caja.hasChildNodes() && caja.firstChild.nodeName !== 'UL') enLista(caja); };
  const escritos = new MutationObserver(mirar), medidas = new ResizeObserver(alCambiar);
  escritos.observe(caja, { childList: true });
  medidas.observe(control);
  mirar();
  return () => { escritos.disconnect(); medidas.disconnect(); };
}
