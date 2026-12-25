/**
 * Los cambios de este dispositivo, juntos: los lee de donde se guardan
 * (cambios-almacen.js), los pone por encima de los datos (cambios.js), los pone
 * al día cuando los datos cambian y recuerda cuáles se han subido y aún no se
 * han aplicado. Lo que se pregunta y se avisa lo hace app.js.
 */

import { aplicarCapa, asentar, conSalidas, fusionar, iguales } from './cambios.js';
import { almacenCambios } from './cambios-almacen.js';

const MAX_EXPORTADOS = 3; // versiones descargadas que se recuerdan de cada cambio

/** Solo las imágenes que usa una instantánea. */
const imagenesDe = (archivos, inst) => Object.fromEntries(Object.entries(archivos).filter(([ruta]) => inst.imagenes.some(i => i.archivo === ruta)));

export class MisCambios {
  constructor() {
    this.fuente = null; // de qué datos son: «github:usuario/repo», «ejemplo»…
    this.lista = [];
    this.estados = new Map(); // id → {datos, resultado, choques, absorbido}, de la última vez que se pusieron
  }

  deId(id) { return this.lista.find(c => c.id === id) || null; }

  /** Lee los de una fuente de datos, si no son ya los que hay. */
  async abrir(fuente) {
    if (fuente === this.fuente) return;
    this.fuente = fuente;
    this.estados = new Map();
    this.lista = await almacenCambios.lista(fuente).catch(error => { console.warn('No se pueden leer los cambios de este dispositivo', error); return []; });
  }

  /**
   * Los datos con los cambios por encima.
   * @param {object} [aProbar]  un cambio sin guardar, que se ve en lugar del suyo (para «Ver en el mapa»)
   */
  async poner(datos, idiomas, aProbar = null) {
    const lista = aProbar ? [...this.lista.filter(c => c.id !== aProbar.id), aProbar] : this.lista;
    const { fuente, estados } = await aplicarCapa(datos, lista, idiomas);
    this.estados = estados;
    return fuente;
  }

  /**
   * Después de poner(), con los datos de verdad: quita los que los datos ya
   * tienen y pone al día los demás. Devuelve los que ha quitado. `cuales`: de
   * qué elementos (sin decirlo, de todos).
   */
  async asentar(cuales = () => true) {
    const hechos = [];
    for (const c of this.lista.filter(x => cuales(x.id))) {
      const alDia = asentar(c, this.estados.get(c.id));
      if (alDia === c) continue;
      if (alDia) await this.apuntar(alDia);
      else { await this.quitar(c.id); hechos.push(c); }
    }
    return hechos;
  }

  async apuntar(cambio) {
    await almacenCambios.guardar(this.fuente, cambio);
    const k = this.lista.findIndex(c => c.id === cambio.id);
    if (k < 0) this.lista.push(cambio); else this.lista[k] = cambio;
  }

  async quitar(id) {
    await almacenCambios.quitar(this.fuente, id);
    this.lista = this.lista.filter(c => c.id !== id);
  }

  /**
   * Guarda un elemento como ha quedado en el editor.
   * @param inicio   como estaba al abrirlo (null si es nuevo)
   * @param ahora    como ha quedado
   * @param visible  como se ve ahora en este dispositivo (null si no está): si ha cambiado mientras se escribía
   *   (una sincronización), se juntan los dos
   * @param {(choques, instantaneas) => Promise<Map|null>} decidir  pregunta lo que haga falta
   * @returns {Promise<boolean>} false si no se llegó a decidir
   */
  async guardar({ inicio, ahora, archivos = {}, visible, decidir }) {
    const id = ahora.fila.id;
    let queda = ahora;
    if (inicio && !iguales(inicio, visible)) {
      const cambio = { base: inicio, ahora, archivos: { ...this.deId(id)?.archivos, ...archivos } };
      const { choques, resultado } = fusionar(cambio, visible);
      const elegido = choques.length ? await decidir(choques, [ahora, visible]) : null;
      if (choques.length && !elegido) return false;
      queda = elegido ? fusionar(cambio, visible, elegido).resultado : resultado;
      if (!queda) { await this.quitar(id); return true; } // borrado en los datos, y aquí también
    }
    const previo = this.deId(id);
    const base = previo ? previo.base : inicio ? visible : null;
    if (base && iguales(base, queda)) await this.quitar(id);
    else {
      const cuando = Date.now();
      await this.apuntar({ ...previo, id, base, ahora: queda, archivos: imagenesDe({ ...previo?.archivos, ...archivos }, queda), creado: previo?.creado ?? cuando, cambiado: cuando });
    }
    return true;
  }

  /** Aplica lo que se ha elegido en los choques de un elemento. */
  async decidir(id, elecciones) {
    const c = this.deId(id), { datos } = this.estados.get(id);
    const { resultado, absorbido } = fusionar(conSalidas(c), datos, elecciones);
    if (absorbido) await this.quitar(id);
    else await this.apuntar({ ...c, base: datos, ahora: resultado, archivos: imagenesDe(c.archivos || {}, resultado), cambiado: Date.now() });
  }

  /** Recuerda que estos cambios se han subido en el paquete `nombre`, que la GitHub Action aún tiene que aplicar. */
  async anotarEnviados(nombre, quedan) {
    for (const [id, ahora] of quedan) await this.apuntar({ ...this.deId(id), enviado: { nombre, cuando: Date.now(), base: this.estados.get(id)?.datos ?? null, ahora } });
  }

  /** El paquete se ha rechazado (o no se sabe qué fue de él): sus cambios vuelven a estar sin subir. */
  async olvidarEnviados(seOlvida) {
    for (const c of this.lista.filter(x => x.enviado && seOlvida(x.enviado.nombre))) {
      const { enviado, ...resto } = c;
      await this.apuntar(resto);
    }
  }

  /** Recuerda la versión que se ha descargado en un archivo: si llega a los datos por ahí, es la tuya. */
  async anotarExportados(ids) {
    for (const id of ids) { const c = this.deId(id); await this.apuntar({ ...c, exportados: [...(c.exportados || []), c.ahora].slice(-MAX_EXPORTADOS) }); }
  }

  /**
   * Añade los cambios que vienen de otro dispositivo (leerCambios).
   * @param {(id) => Promise<object|null>} visible  un elemento como se ve ahora aquí
   * @returns {Promise<string[]>} las ids de los que se han añadido
   */
  async anadir(nuevos, visible, decidir) {
    const puestos = [];
    for (const n of nuevos) {
      // Si aquí también se ha cambiado ese elemento, se juntan los dos como si el de fuera se acabara de escribir.
      const hecho = this.deId(n.id)
        ? await this.guardar({ inicio: n.base || { ...n.ahora, fila: { id: n.id }, paneles: [], textos: {}, relaciones: [], fuentes: [], imagenes: [] }, ahora: n.ahora, archivos: n.archivos, visible: await visible(n.id), decidir: (c, i) => decidir(c, i, n) })
        : await this.apuntar({ id: n.id, base: n.base, ahora: n.ahora, archivos: n.archivos, creado: n.creado ?? Date.now(), cambiado: Date.now() }).then(() => true);
      if (hecho) puestos.push(n.id);
    }
    return puestos;
  }
}
