import { empezar, terminar } from './ocupado.js';

/**
 * «Manda lo último»: hace un trabajo (asíncrono) de uno en uno y siempre con
 * lo último que se ha pedido.
 *
 * Al mover el deslizador se piden muchos años seguidos. Si cada capa pesada
 * (fronteras, costas, biomas) se pusiera a preparar cada uno de ellos, en un
 * equipo lento se quedaría preparando años que ya han pasado mientras el
 * deslizador está en otro, y el mapa seguiría cambiando después de soltarlo.
 * Con esto, mientras un trabajo está en marcha los pedidos solo se apuntan;
 * al acabar, se hace uno con el último pedido (los de en medio, nunca). Un
 * equipo rápido acaba antes del siguiente pedido y lo hace todo; uno lento se
 * salta lo que no le da tiempo.
 */
export class Ultimo {
  /**
   * @param {(valor: any) => Promise<void>|void} trabajo
   * @param {string} [nombre]  si se da, mientras trabaja sale en el indicador de carga del deslizador (ocupado.js)
   */
  constructor(trabajo, nombre = '') {
    this.trabajo = trabajo;
    this.nombre = nombre;
    this.enMarcha = false;
    this.hayPedido = false;
    this.valor = undefined;
  }

  /**
   * Pide hacer el trabajo con `valor` (cuando le toque: ahora o al acabar el que está en marcha).
   * @returns {Promise}  se cumple cuando ya no queda nada pedido
   */
  pedir(valor) {
    this.valor = valor;
    this.hayPedido = true;
    if (!this.enMarcha) this.marcha = this.seguir();
    return this.marcha;
  }

  async seguir() {
    this.enMarcha = true;
    if (this.nombre) empezar(this.nombre);
    while (this.hayPedido) {
      this.hayPedido = false;
      try {
        await this.trabajo(this.valor);
      } catch (error) {
        console.error(error);
      }
    }
    this.enMarcha = false;
    if (this.nombre) terminar(this.nombre);
  }
}
