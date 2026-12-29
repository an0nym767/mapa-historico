/**
 * Un hilo al que se le piden trabajos de uno en uno: las teselas de las
 * parcelas (parcelas-hilo.js), las de los signos (signos-hilo.js), las del
 * relieve detallado (relieve-hilo.js), las manchas y los bordes suaves
 * (siluetas-hilo.js) y las costas de la prehistoria (costas-hilo.js). De uno en
 * uno, para que lo que mientras tanto deja de hacer falta no llegue a hacerse.
 *
 * El módulo del hilo solo llama a la función `atender` de sus cuentas. Si el
 * navegador no puede con otro hilo, o el hilo falla, la misma función se llama
 * aquí, en el principal: más lento, pero sale lo mismo.
 */

import { deOtroHilo, enPlano } from './fallos.js';

export class Hilo {
  /**
   * @param {URL} url  el módulo del hilo
   * @param {(mensaje: object) => object|undefined|Promise<object>} atender  lo que hace el hilo con cada mensaje
   * @param {string} nombre  para los avisos de la consola
   * @param {boolean} [opciones.pinta]  si el hilo usa un canvas: donde no los hay fuera de la página, se hace en el principal
   */
  constructor(url, atender, nombre, { pinta = false } = {}) {
    Object.assign(this, { atender, nombre, trabajo: null, datos: [], hilo: null });
    if (pinta && typeof OffscreenCanvas !== 'function') return;
    try {
      this.hilo = new Worker(url, { type: 'module' });
      this.hilo.onmessage = ({ data }) => {
        const { trabajo } = this;
        this.trabajo = null;
        if (!trabajo) console.warn(`${nombre}: el otro hilo no ha podido con los datos`, data?.error);
        else if (data?.error) trabajo.reject(deOtroHilo(data.error));
        else trabajo.resolve(data);
      };
      this.hilo.onerror = error => this.sinHilo(error);
    } catch (error) {
      this.sinHilo(error);
    }
  }

  /** Desde ahora, en el hilo principal: con los datos que ya tenía el otro y, si estaba en ello, el trabajo a medias. */
  sinHilo(error) {
    console.warn(`${this.nombre}: sin otro hilo; se calcula en el principal`, error);
    this.hilo?.terminate();
    this.hilo = null;
    for (const { mensaje } of this.datos) this.atender(mensaje);
    const { trabajo } = this;
    this.trabajo = null;
    if (trabajo) this.hacer(trabajo.mensaje).then(trabajo.resolve, trabajo.reject);
  }

  /**
   * Un mensaje con los datos de los trabajos siguientes (no lleva respuesta).
   * @param {string} [clase]  si los datos van por partes, cuál es: la nueva sustituye a la anterior
   */
  mandar(mensaje, clase = '') {
    this.datos = [...this.datos.filter(d => d.clase !== clase), { clase, mensaje }];
    if (this.hilo) this.hilo.postMessage(mensaje); else this.atender(mensaje);
  }

  get ocupado() { return Boolean(this.trabajo); }

  /** Un trabajo: la promesa de su respuesta. Hasta que acaba no se puede pedir otro (ver ocupado). */
  async hacer(mensaje) {
    if (this.trabajo) throw new Error(`${this.nombre}: el hilo ya está con otro trabajo`);
    if (!this.hilo) return this.atender(mensaje);
    return new Promise((resolve, reject) => {
      this.trabajo = { mensaje, resolve, reject };
      this.hilo.postMessage(mensaje);
    });
  }

  /**
   * Un trabajo que espera su turno: cuando acaben los que se han encolado antes.
   * @param {AbortSignal} [senal]  si para entonces ya no hace falta, no se hace (lanza su motivo)
   */
  encolar(mensaje, senal) {
    this.cola = (this.cola || Promise.resolve()).catch(() => {}).then(() => { senal?.throwIfAborted(); return this.hacer(mensaje); });
    return this.cola;
  }
}

/** Lo que hace el módulo de un hilo: pasar los mensajes a `atender` y devolver sus respuestas (`pasar`: lo que se pasa sin copiar). */
export function atenderMensajes(atender, pasar = () => []) {
  self.onmessage = async ({ data }) => {
    try {
      const respuesta = await atender(data);
      if (respuesta !== undefined) self.postMessage(respuesta, pasar(respuesta));
    } catch (error) {
      self.postMessage({ error: enPlano(error) || String(error) });
    }
  };
}
