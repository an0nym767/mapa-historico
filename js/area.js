/**
 * Un área de los datos lista para las cuentas (un área de bioma, un pantano):
 * sus polígonos en Mercator (el mundo de 0 a 1, rejilla.js), su caja y sus
 * bordes por franjas, para saber deprisa si un punto está dentro, y sus años.
 */

import { PASOS } from './parcelas.js';
import { mercX, mercY } from './rejilla.js';

const superficie = anillo => {
  let a = 0;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) a += anillo[j][0] * anillo[i][1] - anillo[i][0] * anillo[j][1];
  return a / 2;
};

export class Area {
  /**
   * @param datos  {geometria (Polygon o MultiPolygon), desde, pleno_desde, pleno_hasta, hasta…}: lo que traiga se queda en el área
   * @param {number} grupo  la posición de su bioma en Paisaje.grupos (-1: no lleva signos)
   */
  constructor(datos, grupo) {
    Object.assign(this, datos);
    this.grupo = grupo;
    const { type, coordinates } = datos.geometria;
    // Sin repetir el primer punto y con los agujeros al revés que los exteriores, como los quiere parcelas.js.
    this.poligonos = (type === 'Polygon' ? [coordinates] : coordinates).map(p => p.map((anillo, k) => {
      const puntos = anillo.slice(0, -1).map(([lon, lat]) => [mercX(lon), mercY(lat)]);
      return (superficie(puntos) > 0) === (k === 0) ? puntos : puntos.reverse();
    }));
    const puntos = this.poligonos.flatMap(p => p[0]);
    const extremos = k => puntos.reduce(([a, b], p) => [Math.min(a, p[k]), Math.max(b, p[k])], [Infinity, -Infinity]);
    const [[x0, x1], [y0, y1]] = [extremos(0), extremos(1)];
    this.caja = [x0, y0, x1, y1];
    // Los lados repartidos en franjas de norte a sur: para saber si un punto está dentro solo se miran los de la suya.
    const lados = this.poligonos.flat().flatMap(a => a.map((p, i) => [p, a[(i + 1) % a.length]]));
    this.altura = (y1 - y0) / Math.max(1, Math.min(512, Math.ceil(lados.length / 4))) || 1;
    this.franjas = [];
    for (const lado of lados) {
      const [a, b] = lado[0][1] < lado[1][1] ? lado : [lado[1], lado[0]];
      for (let f = this.franja(a[1]); f <= this.franja(b[1]); f++) (this.franjas[f] ??= []).push(lado);
    }
  }

  franja(y) { return Math.floor((y - this.caja[1]) / this.altura); }

  /** ¿Cae el punto en su caja, o a menos de `m` de ella? */
  cerca(x, y, m = 0) {
    const [x0, y0, x1, y1] = this.caja;
    return x >= x0 - m && x <= x1 + m && y >= y0 - m && y <= y1 + m;
  }

  /** ¿Está dentro el punto (x, y), en Mercator? */
  contiene(x, y) {
    if (!this.cerca(x, y)) return false;
    let dentro = false;
    for (const [a, b] of this.franjas[this.franja(y)] || []) {
      if ((a[1] > y) !== (b[1] > y) && x < a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0])) dentro = !dentro;
    }
    return dentro;
  }

  /** Unos cuantos puntos de dentro, en una cuadrícula de n × n en su caja: para saber encima de qué está. */
  muestra(n = 14) {
    const [x0, y0, x1, y1] = this.caja;
    const puntos = Array.from({ length: n * n }, (_, k) => [x0 + (k % n + 0.5) / n * (x1 - x0), y0 + (Math.floor(k / n) + 0.5) / n * (y1 - y0)]);
    const dentro = puntos.filter(([x, y]) => this.contiene(x, y));
    return dentro.length ? dentro : [this.poligonos[0][0][0]]; // una muy delgada: una esquina
  }

  /** Los años [d, h) en que ocupa el sitio al que llega en el momento `u` de su expansión (de 0 a 1; los últimos en llegar, los primeros en irse). */
  anios(u) {
    return [this.pleno_desde > this.desde ? this.desde + u * (this.pleno_desde - this.desde) : this.desde,
            this.hasta > this.pleno_hasta ? this.hasta - u * (this.hasta - this.pleno_hasta) : this.hasta];
  }

  /** ¿Se extiende o se retira poco a poco alguna vez? */
  get cambia() { return this.pleno_desde > this.desde || this.hasta > this.pleno_hasta; }

  /** La parte de su forma que ocupa en el año t (de 0 a 1). */
  parte(t) {
    if (t < this.desde || t >= this.hasta) return 0;
    if (t < this.pleno_desde) return (t - this.desde) / (this.pleno_desde - this.desde);
    return t > this.pleno_hasta ? (this.hasta - t) / (this.hasta - this.pleno_hasta) : 1;
  }

  /** ¿Se ven en el año t las parcelas de ese paso de la expansión? */
  seVe(paso, t) {
    const [d, h] = this.anios((paso + 0.5) / PASOS);
    return d <= t && t < h;
  }
}
