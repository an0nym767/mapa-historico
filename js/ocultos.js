/**
 * Elementos ocultos en este dispositivo.
 *
 * Siguen en tus datos y en tus otros dispositivos, pero aquí no se ven: ni en
 * el mapa ni en el deslizador, y los enlaces de otros textos a ellos se leen
 * como texto normal. Cada dispositivo guarda su lista (en localStorage), una
 * por fuente de datos (tu repositorio o los ejemplos), así que sobrevive a las
 * sincronizaciones: lo que se baja del repositorio se vuelve a filtrar. Se
 * vuelven a mostrar desde los ajustes.
 *
 * La app trabaja con dos modelos: el completo, tal como está en los datos (el
 * índice para Claude sale de él), y el visible, sin los ocultos (todo lo
 * demás).
 */

const CLAVE = 'mapa-historico.ocultos';

function todos() {
  try {
    return JSON.parse(localStorage.getItem(CLAVE)) || {};
  } catch {
    return {};
  }
}

/** Las ids ocultas en este dispositivo para una fuente de datos («github:usuario/repo», «ejemplo»…). */
export function leerOcultos(fuente) {
  return new Set(todos()[fuente] || []);
}

export function guardarOcultos(fuente, ids) {
  const lista = todos();
  if (ids.size) lista[fuente] = [...ids];
  else delete lista[fuente];
  localStorage.setItem(CLAVE, JSON.stringify(lista));
}

/**
 * El modelo sin los elementos ocultos: sin ellos, sin sus formas y sin las
 * relaciones de los demás con ellos. Los elementos que no cambian son los
 * mismos objetos; el resto del modelo (lugares, geografía, avisos…), también.
 */
export function soloVisibles(modelo, ocultos) {
  if (!ocultos.size) return modelo;
  const elementos = new Map();
  for (const [id, elemento] of modelo.elementos) {
    if (ocultos.has(id)) continue;
    const relaciones = elemento.relaciones.filter(r => !ocultos.has(r.otro));
    elementos.set(id, relaciones.length === elemento.relaciones.length ? elemento : { ...elemento, relaciones });
  }
  const formas = new Map([...modelo.formas].filter(([, f]) => elementos.has(f.elemento.id)));
  return { ...modelo, elementos, formas };
}
