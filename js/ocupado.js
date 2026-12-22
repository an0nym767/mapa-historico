/**
 * Lo que la app está cargando o preparando ahora, para el indicador del
 * deslizador: cada trabajo avisa al empezar y al acabar con su nombre
 * ('fronteras', 'biomas', 'costa', 'mapa'…), y quien escucha recibe la lista
 * de lo que sigue en marcha. Un mismo nombre puede estar en marcha varias
 * veces a la vez: cuenta hasta que acaban todas.
 */

const enMarcha = new Map(); // nombre → cuántas veces está en marcha
const oyentes = new Set();

function avisar() {
  const lista = [...enMarcha.keys()];
  for (const oyente of oyentes) oyente(lista);
}

export function empezar(nombre) {
  enMarcha.set(nombre, (enMarcha.get(nombre) || 0) + 1);
  avisar();
}

export function terminar(nombre) {
  const quedan = (enMarcha.get(nombre) || 0) - 1;
  if (quedan > 0) enMarcha.set(nombre, quedan);
  else enMarcha.delete(nombre);
  avisar();
}

/** Marca `nombre` en marcha mientras dura la promesa; devuelve lo que devuelva ella. */
export async function mientras(nombre, promesa) {
  empezar(nombre);
  try {
    return await promesa;
  } finally {
    terminar(nombre);
  }
}

/** Lo que está en marcha ahora (sus nombres). */
export function enCurso() {
  return [...enMarcha.keys()];
}

/** Llama a `oyente(lista)` cada vez que algo empieza o acaba; devuelve la función que deja de escuchar. */
export function escuchar(oyente) {
  oyentes.add(oyente);
  return () => oyentes.delete(oyente);
}
