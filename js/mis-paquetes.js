/**
 * Los paquetes que se han añadido solo a este dispositivo desde la vista
 * previa, sin subirlos al repositorio. Se guarda el .zip tal cual y, cada vez
 * que se cargan los datos, se aplican por encima en el orden en que se
 * añadieron, con el mismo motor que la vista previa (paquete.js). Los cambios
 * hechos a mano en la app (mis-cambios.js) van encima de ellos.
 *
 * Un paquete deja de hacer falta cuando los datos ya tienen lo que añade
 * (porque se subió, desde aquí o por otro lado): se quita solo. Si solo tienen
 * una parte, será otra versión suya y ya no se podría subir: no se aplica, y los
 * ajustes lo dicen. Dos paquetes que añaden lo mismo son también dos versiones
 * de uno: el nuevo sustituye al viejo.
 *
 * Van en su propia base de datos, como los cambios (cambios-almacen.js): ni
 * desconectar los datos ni volver a descargarlos los borra. Cada fuente de
 * datos («github:usuario/repo», «ejemplo»…) tiene los suyos:
 *
 *   {fuente, id, archivo: Blob, cuando, subido}   id: el nombre del archivo; subido: el que tiene en paquetes/entrada/
 */

import { baseDeDatos } from './almacen.js';
import { Aplicacion, aplicarPaquete, leerPaquete } from './paquete.js';

const { run } = baseDeDatos('mapa-historico-paquetes', { paquetes: ['fuente', 'id'] });
const almacen = {
  lista: fuente => run('paquetes', 'readonly', s => s.getAll(IDBKeyRange.bound([fuente], [fuente, []]))),
  guardar: paquete => run('paquetes', 'readwrite', s => s.put(paquete)),
  quitar: (fuente, id) => run('paquetes', 'readwrite', s => s.delete([fuente, id])),
};

/** Cómo está un paquete: aplicado, ya entero en los datos, en parte en ellos, o ilegible. */
export const [PUESTO, EN_LOS_DATOS, CHOCA, ILEGIBLE] = ['puesto', 'en_los_datos', 'choca', 'ilegible'];

const claves = leido => new Set(leido.altas.map(([donde, clave]) => `${donde}|${clave}`));

export class MisPaquetes {
  constructor() {
    this.fuente = null; // de qué datos son
    this.lista = [];
    this.leidos = new Map(); // id → lo que lleva dentro (leerPaquete), para no descomprimirlo cada vez
    this.estados = new Map(); // id → {estado, cabecera, problemas}, de la última vez que se pusieron
    this.elementos = new Map(); // id del elemento → {paquete, nuevo}: los que traen; nuevo, si aún no está en los datos
  }

  deId(id) { return this.lista.find(p => p.id === id) || null; }

  /** Lee los de una fuente de datos, si no son ya los que hay. */
  async abrir(fuente) {
    if (fuente === this.fuente) return;
    this.fuente = fuente;
    this.leidos.clear();
    this.lista = (await almacen.lista(fuente).catch(error => { console.warn('No se pueden leer los paquetes de este dispositivo', error); return []; }))
      .sort((a, b) => a.cuando - b.cuando);
  }

  async leer(p) {
    if (!this.leidos.has(p.id)) this.leidos.set(p.id, await leerPaquete(p.archivo, p.id));
    return this.leidos.get(p.id);
  }

  /**
   * Los datos con los paquetes por encima.
   * @param {string[]} sin  las ids de los que no se ponen
   * @returns {Promise<{fuente, estados: Map, elementos: Map}>}
   */
  async capa(datos, sin = []) {
    const estados = new Map(), elementos = new Map(), base = new Aplicacion(datos);
    let fuente = datos;
    for (const p of this.lista.filter(x => !sin.includes(x.id))) {
      try {
        const leido = await this.leer(p), { cabecera } = leido, estan = await base.cuantasEstan(leido.altas);
        if (estan) { estados.set(p.id, { estado: estan === leido.altas.length ? EN_LOS_DATOS : CHOCA, cabecera, problemas: [] }); continue; }
        const r = await aplicarPaquete(leido, fuente);
        // Uno que no añade nada, solo cambia o borra, está ya en los datos si con él no cambian.
        if (!leido.altas.length && !r.problemas.length && !await r.cambiaAlgo()) { estados.set(p.id, { estado: EN_LOS_DATOS, cabecera, problemas: [] }); continue; }
        fuente = r.fuente;
        estados.set(p.id, { estado: PUESTO, cabecera, problemas: r.problemas });
        const nuevas = claves(leido);
        for (const { elemento } of r.tocados) {
          const nuevo = nuevas.has(`elementos|${elemento}`) || Boolean(elementos.get(elemento)?.nuevo);
          elementos.set(elemento, { paquete: p.id, nuevo });
        }
      } catch (error) {
        console.warn('Un paquete de este dispositivo no se puede leer', p.id, error);
        estados.set(p.id, { estado: ILEGIBLE, cabecera: {}, problemas: [error.message] });
      }
    }
    return { fuente, estados, elementos };
  }

  /** Lo mismo, y recuerda cómo ha quedado cada uno. Devuelve la fuente. */
  async poner(datos) {
    const { fuente, ...resto } = await this.capa(datos);
    Object.assign(this, resto);
    return fuente;
  }

  /** Después de poner(): quita los que los datos ya tienen enteros. Devuelve {id, cabecera} de cada uno. */
  async asentar() {
    const hechos = [...this.estados].filter(([, e]) => e.estado === EN_LOS_DATOS).map(([id, { cabecera }]) => ({ id, cabecera }));
    for (const { id } of hechos) await this.quitar(id);
    return hechos;
  }

  /** Los de aquí a los que sustituiría un paquete (leerPaquete): el que se llama igual y los que añaden algo de lo suyo. */
  async sustituidos(leido) {
    const suyas = claves(leido), ids = [];
    for (const p of this.lista) {
      const deEste = p.id === leido.nombre ? null : await this.leer(p).catch(() => null);
      if (p.id === leido.nombre || (deEste && [...claves(deEste)].some(c => suyas.has(c)))) ids.push(p.id);
    }
    return ids;
  }

  /** Guarda un paquete en el sitio de los que sustituye o, si no sustituye a ninguno, al final. */
  async anadir(archivo, sustituye = []) {
    const cuando = Math.min(Date.now(), ...sustituye.map(id => this.deId(id)?.cuando ?? Infinity));
    await this.apuntar({ id: archivo.name, archivo: new Blob([await archivo.arrayBuffer()], { type: 'application/zip' }), cuando }); // si no cabe, se quedan los de antes
    for (const id of sustituye.filter(x => x !== archivo.name)) await this.quitar(id);
  }

  async apuntar(paquete) {
    await almacen.guardar({ ...paquete, fuente: this.fuente });
    this.leidos.delete(paquete.id);
    this.lista = [...this.lista.filter(p => p.id !== paquete.id), paquete].sort((a, b) => a.cuando - b.cuando);
  }

  async quitar(id) {
    await almacen.quitar(this.fuente, id);
    this.leidos.delete(id);
    this.estados.delete(id);
    this.lista = this.lista.filter(p => p.id !== id);
  }

  /** Se ha subido con ese nombre a paquetes/entrada/: falta que la GitHub Action lo aplique. */
  async anotarSubido(id, nombre) { await this.apuntar({ ...this.deId(id), subido: nombre }); }

  /** Se ha rechazado, o no se sabe qué fue de él: vuelve a estar sin subir. */
  async olvidarSubidos(seOlvida) {
    for (const p of this.lista.filter(x => x.subido && seOlvida(x.subido))) await this.apuntar({ ...p, subido: '' });
  }

  /**
   * El paquete de aquí del que depende un cambio hecho en la app: el que trae
   * su elemento, o uno nuevo con el que se relaciona. Mientras no esté en el
   * repositorio, el cambio no se puede subir.
   */
  delQueDepende({ id, ahora }) {
    const suyo = this.elementos.get(id);
    if (suyo) return suyo.paquete;
    const otros = (ahora?.relaciones || []).flatMap(r => [r.origen, r.destino]);
    return otros.map(o => this.elementos.get(o)).find(e => e?.nuevo)?.paquete || null;
  }
}
