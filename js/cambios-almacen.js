/**
 * Dónde se guardan, en este dispositivo, los cambios sin subir (js/cambios.js)
 * y lo que hay a medias en el editor.
 *
 * Van en una base de datos aparte de la copia del repositorio (almacen.js),
 * que se puede vaciar y volver a descargar: esto no está en ningún otro sitio,
 * así que ni desconectar los datos ni cambiar de repositorio lo borra. Cada
 * fuente de datos («github:usuario/repo», «ejemplo»…) tiene los suyos.
 *
 *   cambio:   {fuente, id, base, ahora, archivos: {ruta: Blob}, creado, cambiado,
 *              enviado: {nombre, cuando, base, ahora}, exportados: [instantánea…]}
 *   borrador: {fuente, id, inicio, ahora, archivos, idioma, pestana, panel, cuando}
 */

import { baseDeDatos } from './almacen.js';

const { run } = baseDeDatos('mapa-historico-cambios', { cambios: ['fuente', 'id'], borradores: ['fuente', 'id'] });

/** Todas las claves [fuente, id] de una fuente: una lista va detrás de cualquier texto. */
const deFuente = fuente => IDBKeyRange.bound([fuente], [fuente, []]);

const almacen = nombre => ({
  /** Los de una fuente de datos. */
  lista: fuente => run(nombre, 'readonly', s => s.getAll(deFuente(fuente))),
  leer: (fuente, id) => run(nombre, 'readonly', s => s.get([fuente, id])),
  guardar: (fuente, valor) => run(nombre, 'readwrite', s => s.put({ ...valor, fuente })),
  quitar: (fuente, id) => run(nombre, 'readwrite', s => s.delete([fuente, id])),
});

export const almacenCambios = almacen('cambios');
export const almacenBorradores = almacen('borradores');
