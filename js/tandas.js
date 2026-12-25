/**
 * Lo que hay que rehacer al mover el deslizador, por tandas.
 *
 * Al pasar por los siglos cambia algo en casi cada fotograma: elementos,
 * fronteras, lagos, el hielo, la costa… Rehacerlo cuesta mucho más de lo que
 * dura un fotograma, y si se pide todo en cuanto cambia, el hilo de MapLibre y
 * el principal no dan abasto: el mapa entero va a saltos y, al soltar el
 * deslizador, durante segundos sigue llegando lo de años que ya han pasado.
 *
 * Por tandas, en cambio: se pide lo del año en que está el deslizador, se espera
 * a que esté todo en el mapa y entonces se pide lo del año en que esté en ese
 * momento, sin pasar por los de en medio. Lo que no cuesta (la regla, la
 * opacidad de cada cosa) sigue cambiando en cada fotograma. Entre una tanda y la
 * siguiente se descansa un poco, más cuanto más ha costado, para que el
 * principal pueda con lo suyo. Al soltar el deslizador no se espera a nada, ni a
 * la tanda que haya en marcha: es de un año que ya no se quiere ver.
 *
 * Mientras se mueve, las tandas son «deprisa»: lo que admita hacerse más tosco y
 * más rápido (los biomas, las costas de la prehistoria) se hace así. La última
 * siempre es de las otras.
 */

const DESCANSO = 0.5;     // lo que se descansa después de una tanda, en partes de lo que ha durado
const DESCANSO_MAX = 250; // y como mucho, en ms
const QUIETO = 90;        // ms sin que cambie el año (y tres fotogramas: uno solo puede durar más): el deslizador ya no se mueve
const SEGUIDO = 200;      // y si cambia dos veces en menos de esto, es que se mueve (y no que se ha ido a un año)
const TOPE = 4000;        // ms: si algo no acaba de llegar, no se le espera más

export class Tandas {
  /**
   * @param {(deprisa: boolean) => void} hacer  pide todo lo que ha cambiado hasta el año de ahora
   * @param {(ms: number) => boolean} acabado  si ya está todo en el mapa, a los `ms` de pedirlo
   */
  constructor(hacer, acabado) {
    Object.assign(this, { hacer, acabado });
    this.enMarcha = false;
    this.falta = false; // si desde que empezó la última ha cambiado el año
    this.pedida = -Infinity; // cuándo cambió por última vez, y cuántos fotogramas van desde entonces
    this.fotogramas = 0;
    this.hechas = 0;    // cuántas se han acabado, y cuándo empezó la última de ellas: el mapa es el de entonces (medir.js)
    this.ultima = 0;
  }

  /** El año ha cambiado. */
  pedir() {
    const antes = this.pedida;
    this.pedida = performance.now();
    this.fotogramas = 0;
    this.falta = true;
    if (!this.enMarcha) this.empezar(this.pedida - antes < SEGUIDO);
  }

  empezar(deprisa) {
    this.enMarcha = true;
    this.falta = false;
    const inicio = performance.now();
    let acabo = 0;
    try { this.hacer(deprisa); } catch (error) { console.warn('Una tanda del deslizador ha fallado', error); }
    const mirar = () => {
      const ahora = performance.now(), quieto = ++this.fotogramas > 2 && ahora - this.pedida >= QUIETO;
      if ((this.falta || deprisa) && quieto) { this.empezar(false); return; }
      if (!acabo && (this.esta(ahora - inicio) || ahora - inicio > TOPE)) { acabo = ahora; this.hechas++; this.ultima = inicio; }
      if (acabo && !this.falta && !deprisa) { this.enMarcha = false; return; }
      if (acabo && this.falta && ahora - acabo >= Math.min(DESCANSO_MAX, (acabo - inicio) * DESCANSO)) this.empezar(true);
      else requestAnimationFrame(mirar);
    };
    requestAnimationFrame(mirar);
  }

  /** Si ya está. Mientras MapLibre rehace el mapa (al volver a la app en el móvil), preguntarle algo falla: aún no. */
  esta(ms) { try { return this.acabado(ms); } catch { return false; } }
}
