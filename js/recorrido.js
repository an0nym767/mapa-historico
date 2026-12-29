/**
 * El recorrido por los elementos: los que se han ido abriendo, en orden, para
 * volver al de antes y otra vez al siguiente (Z y Mayúsculas+Z, o las flechas de
 * arriba del panel). Va como el historial de un navegador: si se vuelve atrás y
 * se abre otro, lo que había por delante se olvida.
 *
 * De cada uno se guarda cómo se dejó: su página, por dónde se iba leyendo, el
 * año del deslizador y lo que se veía del mapa. Dura lo que dura la app abierta.
 */

const MAXIMO = 100;

export class Recorrido {
  /**
   * @param {object} con
   * @param {(antes: object) => object|null} con.leer  cómo está ahora el elemento abierto (null si no hay ninguno); `antes`,
   *   lo que se guardó de él la última vez
   * @param {(paso: object) => void} con.poner  abre un elemento como se dejó ({id, …lo de leer})
   * @param {(id: string) => boolean} con.existe  si sigue estando (se puede haber borrado u ocultado)
   */
  constructor({ leer, poner, existe }) {
    Object.assign(this, { leer, poner, existe, pasos: [], k: -1 });
  }

  /** Apunta cómo está el elemento abierto, antes de dejarlo. */
  apuntar() {
    const paso = this.pasos[this.k];
    if (paso) Object.assign(paso, this.leer(paso));
  }

  /** Se va a abrir un elemento (el mismo, otra vez, no cuenta). */
  abrir(id) {
    this.apuntar();
    if (this.pasos[this.k]?.id === id) return;
    this.pasos = [...this.pasos.slice(Math.max(0, this.k + 2 - MAXIMO), this.k + 1), { id }];
    this.k = this.pasos.length - 1;
  }

  /** Dónde está el anterior (-1) o el siguiente (1) que sigue estando, o -1 si no hay. */
  siguiente(sentido) {
    let k = this.k + sentido;
    while (this.pasos[k] && !this.existe(this.pasos[k].id)) k += sentido;
    return this.pasos[k] ? k : -1;
  }

  /** El elemento al que se iría, o null. */
  hay(sentido) { return this.pasos[this.siguiente(sentido)]?.id ?? null; }

  /** Va al anterior o al siguiente. Con el panel cerrado, atrás es el último que se vio. */
  ir(sentido, abierto = true) {
    if (!abierto && sentido < 0 && this.pasos[this.k] && this.existe(this.pasos[this.k].id)) { this.poner(this.pasos[this.k]); return true; }
    const k = this.siguiente(sentido);
    if (k < 0) return false;
    this.apuntar();
    this.k = k;
    this.poner(this.pasos[k]);
    return true;
  }
}
