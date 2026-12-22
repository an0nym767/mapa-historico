/**
 * «Su área, solo al seleccionarlo»: lo que se eligió en este dispositivo, en
 * el panel de un elemento, para sus áreas y manchas. Con «sí», solo se ven
 * mientras el elemento está seleccionado (su panel abierto) o resaltadas desde
 * un enlace; con «no», siempre en sus años. Manda sobre lo que digan sus
 * áreas en los datos (`solo_seleccion`, en geometrias.geojson). Como los
 * ocultos (ocultos.js), cada dispositivo guarda lo suyo en localStorage, por
 * fuente de datos.
 */

const CLAVE = 'mapa-historico.solo-seleccion';

function todos() {
  try {
    return JSON.parse(localStorage.getItem(CLAVE)) || {};
  } catch {
    return {};
  }
}

/** Lo elegido para una fuente de datos («github:usuario/repo», «ejemplo»…): id del elemento → true o false. */
export function leerSoloSeleccion(fuente) {
  return new Map(Object.entries(todos()[fuente] || {}));
}

/** Elige para un elemento (true o false), o con null vuelve a lo que digan sus datos. */
export function ponerSoloSeleccion(fuente, id, valor) {
  const lista = todos();
  const deFuente = lista[fuente] || {};
  if (valor === null) delete deFuente[id];
  else deFuente[id] = !!valor;
  if (Object.keys(deFuente).length) lista[fuente] = deFuente;
  else delete lista[fuente];
  try {
    localStorage.setItem(CLAVE, JSON.stringify(lista));
  } catch {
    /* sin almacenamiento: vale para esta sesión */
  }
}
