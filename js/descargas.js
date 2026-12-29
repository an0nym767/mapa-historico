/**
 * Tener el mapa entero en el dispositivo, para usarlo sin conexión.
 *
 * La app, las fronteras y lo demás que se ve siempre se guarda al instalarse;
 * las costas de la prehistoria, el relieve y los biomas, según se visitan o, de
 * una vez, con el botón de los ajustes. Quien descarga y guarda es el service
 * worker (sw.js): aquí se le pregunta qué falta y se le pide archivo a archivo.
 * Así se puede parar y seguir cuando se quiera, también otro día.
 *
 * Quien lo ha pedido una vez lo tiene siempre entero: si se cierra a medias o
 * una versión nueva trae algo cambiado, se completa solo al abrir la app (con
 * los datos del móvil, si el navegador lo dice, antes se pregunta).
 */

const CLAVE = 'mapa-historico.todo-aqui'; // 'si', cuando se ha pedido tenerlo todo en este dispositivo
const A_LA_VEZ = 6;
const PLAZOS = { falta: 10000, bajar: 180000 }; // ms que se espera la respuesta del service worker
/** De qué es cada archivo que puede faltar, por el principio de su ruta. */
const COSAS = [['base/costas/', 'costas'], ['base/relieve/', 'relieve'], ['base/biomas/', 'biomas']];

const quiereTodo = () => { try { return localStorage.getItem(CLAVE) === 'si'; } catch { return false; } };
const apuntar = si => { try { if (si) localStorage.setItem(CLAVE, 'si'); else localStorage.removeItem(CLAVE); } catch { /* sin almacenamiento: no se completará solo */ } };
const suma = lista => lista.reduce((total, [, bytes]) => total + bytes, 0);
/** Si descargar cuesta datos del móvil, hasta donde lo dice el navegador. */
const conDatosDelMovil = () => Boolean(navigator.connection?.saveData || navigator.connection?.type === 'cellular');

/** Le pide algo al service worker y espera su respuesta, un tiempo. Si entre tanto llega otro (una versión nueva), el de antes ya no contesta: `otro`. */
async function pedir(mensaje) {
  const quien = navigator.serviceWorker.controller || (await navigator.serviceWorker.getRegistration())?.active;
  if (!quien) throw new Error('aún no hay service worker');
  return new Promise((resolve, reject) => {
    const canal = new MessageChannel(), { serviceWorker } = navigator;
    const cambia = () => acabar(reject, Object.assign(new Error('ha llegado otro service worker'), { otro: true }));
    const acabar = (hacer, valor) => { clearTimeout(reloj); serviceWorker.removeEventListener('controllerchange', cambia); canal.port1.close(); hacer(valor); };
    const reloj = setTimeout(() => acabar(reject, new Error('el service worker no contesta')), PLAZOS[mensaje.tipo]);
    canal.port1.onmessage = ({ data }) => { if (data.error) acabar(reject, Object.assign(new Error(data.error), data)); else acabar(resolve, data); };
    serviceWorker.addEventListener('controllerchange', cambia);
    quien.postMessage(mensaje, [canal.port2]);
  });
}

export class Descargas {
  /**
   * @param {object} con
   * @param {(estado: object) => void} con.alCambiar  cada vez que cambia `estado`
   * @param {(cosa: string) => void} con.alFaltar  sin conexión, el mapa ha pedido algo que no está guardado: 'costas', 'relieve' o 'biomas' (una vez cada una)
   * @param {(cosas: Set<string>) => void} con.alVolver  ha vuelto la conexión: lo que entonces no se pudo ver
   * @param {(bytes: number) => void} con.alPreguntar  falta algo, y descargarlo costaría datos del móvil
   */
  constructor(con) {
    this.con = con;
    /** {fase, …}: 'mirando'; 'imposible' (el navegador no deja guardar); 'falta' ({bytes, error: 'red', 'servidor' o 'sitio', empezada}); 'bajando' ({hechos, total}); 'completo' ({ocupa}). */
    this.estado = { fase: 'serviceWorker' in navigator ? 'mirando' : 'imposible' };
    this.faltaban = new Set();
    navigator.serviceWorker?.addEventListener('message', ({ data }) => { if (data?.tipo === 'sin-red') this.sinRed(data.ruta); });
    window.addEventListener('online', () => this.volver());
  }

  poner(estado) {
    this.estado = estado;
    this.con.alCambiar(estado);
  }

  /** Pregunta qué falta por guardar. */
  async mirar() {
    if (['bajando', 'imposible'].includes(this.estado.fase)) return;
    this.poner(await this.loQueFalta(this.estado.error));
  }

  async loQueFalta(error) {
    try {
      const { falta, ocupa } = await pedir({ tipo: 'falta' });
      this.cola = falta;
      return falta.length ? { fase: 'falta', bytes: suma(falta), error, empezada: this.empezada } : { fase: 'completo', ocupa };
    } catch (sinRespuesta) {
      console.info('Descargas:', sinRespuesta.message);
      return { fase: 'mirando' }; // aún se está instalando, o es el de una versión anterior: se vuelve a mirar cuando cambie
    }
  }

  /** Descarga todo lo que falta, unos cuantos archivos a la vez, hasta que esté, se pare o no se pueda. */
  async empezar() {
    if (this.estado.fase === 'bajando') return;
    apuntar(true);
    const antes = await this.loQueFalta();
    if (antes.fase !== 'falta') { this.poner(antes); return; }
    const cola = [...this.cola], total = antes.bytes;
    let hechos = 0, error = '';
    Object.assign(this, { parado: false, empezada: true });
    this.poner({ fase: 'bajando', hechos, total });
    await Promise.all(Array.from({ length: A_LA_VEZ }, async () => {
      while (cola.length && !this.parado && !['red', 'sitio'].includes(error)) {
        const [ruta, bytes] = cola.shift();
        try {
          await pedir({ tipo: 'bajar', ruta });
          hechos += bytes;
          if (!this.parado) this.poner({ fase: 'bajando', hechos, total });
        } catch (fallo) {
          if (fallo.otro) { cola.push([ruta, bytes]); continue; } // se le pide al nuevo
          console.warn('Descargas:', fallo);
          error = fallo.sinSitio ? 'sitio' : fallo.estado ? 'servidor' : 'red'; // si el servidor no da uno, se sigue con los demás
        }
      }
    }));
    this.poner(await this.loQueFalta(this.parado ? '' : error));
  }

  /** Para la descarga; lo ya guardado se queda. No sigue hasta que se vuelva a pedir. */
  parar() {
    apuntar(false);
    this.parado = true;
  }

  /** Al abrir la app o al volver la conexión: si se quería todo y falta algo, lo descarga o, con los datos del móvil, pregunta. */
  async completar() {
    await this.mirar(); // siempre: así los ajustes ya lo saben al abrirse
    if (this.estado.fase !== 'falta' || !quiereTodo() || !navigator.onLine) return;
    if (conDatosDelMovil()) this.con.alPreguntar(this.estado.bytes);
    else await this.empezar();
  }

  sinRed(ruta) {
    const cosa = COSAS.find(([principio]) => ruta.startsWith(principio))?.[1];
    if (!cosa || this.faltaban.has(cosa)) return;
    this.faltaban.add(cosa);
    this.con.alFaltar(cosa);
  }

  volver() {
    if (this.faltaban.size) this.con.alVolver(this.faltaban);
    this.faltaban = new Set();
    this.completar();
  }
}
