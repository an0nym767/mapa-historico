/**
 * El recorrido por los elementos: los que se han ido abriendo, en orden, para
 * volver al de antes y otra vez al siguiente (Z y Mayúsculas+Z, o las flechas de
 * arriba del panel). Va como el historial de un navegador: si se vuelve atrás y
 * se abre otro, lo que había por delante se olvida.
 *
 * De cada uno se guarda su página, por dónde se iba leyendo, el año y el mapa,
 * como estaban al dejarlo. Pero a un elemento sin enlaces se va a mano, moviendo
 * el mapa y el deslizador con el panel del anterior aún abierto: al dejar ese, lo
 * que hay en la pantalla es ya el sitio del nuevo. Por eso el año y el mapa solo
 * se apuntan si aún se le ve; si no, se quedan los de cuando se llegó a él. (Hasta
 * la 0.22 se apuntaban siempre, y al volver cambiaba el panel y nada más.)
 *
 * Un enlace a una forma del mismo elemento también cuenta, como un paso suyo:
 * volver de ahí deja el mapa como estaba. Dura lo que dura la app abierta.
 */

const MAXIMO = 100;

export class Recorrido {
  /**
   * @param {object} con
   * @param {(paso: object) => object|null} con.leer  cómo está ahora el elemento de un paso: {pagina, lectura, anio, vista,
   *   aLaVista: si se le ve}; null si no es el que está abierto
   * @param {(paso: object) => void} con.poner  abre un elemento como se dejó ({id, …lo de leer}; sin `vista`, si no llegó a vérsele)
   * @param {(id: string) => boolean} con.existe  si sigue estando (se puede haber borrado u ocultado)
   */
  constructor({ leer, poner, existe }) {
    Object.assign(this, { leer, poner, existe, pasos: [], k: -1 });
  }

  /** El paso en el que se está. */
  get paso() { return this.pasos[this.k]; }

  /** Apunta cómo está el elemento abierto, al llegar a él y antes de dejarlo. Al llegar a una forma suya vale lo que se ve, sea lo que sea. */
  apuntar(llegada = false) {
    const { paso } = this, ahora = paso && this.leer(paso);
    if (!ahora) return;
    const { aLaVista, anio, vista, ...lectura } = ahora;
    Object.assign(paso, lectura, aLaVista || (llegada && paso.salto) ? { anio, vista } : null);
  }

  anadir(paso) {
    this.pasos = [...this.pasos.slice(Math.max(0, this.k + 2 - MAXIMO), this.k + 1), paso];
    this.k = this.pasos.length - 1;
  }

  /** Se va a abrir un elemento (el mismo, otra vez, no cuenta). */
  abrir(id) {
    this.apuntar();
    if (this.paso?.id !== id) this.anadir({ id });
  }

  /**
   * Se va a ir a una forma del elemento abierto por un enlace de su texto. Varios seguidos son un solo paso: se vuelve al
   * mapa de antes del primero, con el texto por donde se iba en el último.
   */
  saltar() {
    this.apuntar();
    const { paso } = this, antes = this.pasos[this.k - 1];
    if (!paso) return;
    if (!paso.salto) this.anadir({ ...paso, salto: true });
    else if (antes?.id === paso.id) Object.assign(antes, { pagina: paso.pagina, lectura: paso.lectura });
  }

  /** Dónde está el anterior (-1) o el siguiente (1) que sigue estando, o -1 si no hay. */
  siguiente(sentido) {
    let k = this.k + sentido;
    while (this.pasos[k] && !this.existe(this.pasos[k].id)) k += sentido;
    return this.pasos[k] ? k : -1;
  }

  /** El elemento al que se iría, o null. */
  hay(sentido) { return this.pasos[this.siguiente(sentido)]?.id ?? null; }

  /** Va al anterior o al siguiente; false si no hay. Con el panel cerrado, atrás es el último que se vio. */
  ir(sentido, abierto = true) {
    if (!abierto && sentido < 0 && this.paso && this.existe(this.paso.id)) { this.poner(this.paso); return true; }
    const k = this.siguiente(sentido);
    if (k < 0) return false;
    this.apuntar();
    this.k = k;
    this.poner(this.paso);
    return true;
  }
}
