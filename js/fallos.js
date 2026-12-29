/**
 * Lo que no cuadra al leer los datos o un paquete: por qué no vale una fecha,
 * una fila o un .zip. Quien lo encuentra dice cuál es el texto, por su clave de
 * config/interfaz.csv, y sus datos; se escribe al leerlo, en el idioma que
 * tenga la app entonces. Así vale también lo que encuentra otro hilo, que no
 * tiene los textos, y lo que ya estaba en pantalla al cambiar de idioma.
 *
 * Un dato puede ser otro fallo: en «elementos.csv, fila 3: mes no válido en
 * “1500-13”» hay dos, la fila y la fecha.
 */

let cfg = null; // la configuración de la app (config.js), con sus textos y su idioma

/** Desde ahora, los fallos se escriben con los textos de esta configuración. */
export const hablarCon = configuracion => { cfg = configuracion; };

/** Un fallo, solo con su clave y sus datos: así puede pasar a otro hilo. De cualquier otro error, su mensaje. */
export const enPlano = cosa => (cosa?.clave ? { clave: cosa.clave, datos: cosa.datos } : cosa instanceof Error ? cosa.message : cosa);
const planos = datos => Object.fromEntries(Object.entries(datos).map(([nombre, dato]) => [nombre, enPlano(dato)]));

function escrito({ clave, datos }) {
  const suyos = Object.fromEntries(Object.entries(datos).map(([nombre, dato]) => [nombre, dato?.clave ? escrito(dato) : dato]));
  return cfg ? cfg.t(clave, suyos) : `${clave} ${JSON.stringify(suyos)}`;
}

/** Un error con uno de esos textos: throw new Fallo('dato.mes', { fecha }). */
export class Fallo extends Error {
  constructor(clave, datos = {}) {
    super(clave);
    Object.assign(this, { clave, datos: planos(datos) });
    Object.defineProperty(this, 'message', { get: () => escrito(this) });
  }
}

/** Un aviso: lo mismo, pero no se lanza, se apunta en una lista. Como texto (String(aviso)), lo que dice. */
export class Aviso {
  constructor(clave, datos = {}) { Object.assign(this, { clave, datos: planos(datos) }); }

  toString() { return escrito(this); }
}

/** Lo que otro hilo ha pasado con enPlano, otra vez como error. */
export const deOtroHilo = plano => (plano?.clave ? new Fallo(plano.clave, plano.datos) : new Error(plano));
