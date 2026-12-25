/**
 * Qué signos lleva cada tesela (signos.js): los de los biomas (texturas.js) y
 * los de los oasis y los pantanos (terreno.js). Aquí solo están las cuentas, sin el mapa:
 * se hacen en otro hilo (signos-hilo.js), una vez por tesela, y sirven para
 * todos los años entre dos mapas del modelo: cada signo lleva los años en que
 * se ve, y la tarjeta gráfica enseña los que tocan (signos-capa.js).
 *
 * Cada punto toma el bioma que pinta paisaje-celdas.js ahí, con el mismo voto,
 * en los dos mapas del modelo entre los que está el año; entre uno y otro, cada
 * punto cambia en un año al azar, y los signos cambian poco a poco, como los
 * colores. Donde hay un área de bioma de los datos (areas-bioma.js), manda
 * ella en sus años, y donde hay un oasis o un pantano, sus signos y ninguno de
 * los biomas.
 */

import { Area } from './area.js';
import { SIN_GRUPO, grupoComun, grupoEn, prepararCeldas } from './paisaje-celdas.js';
import { avanceEn } from './parcelas.js';
import { azar, latDe, lonDe } from './rejilla.js';
import { CLASES, enZoom, nivelEntero, puntosDeTesela } from './signos.js';

const LEJOS = 1e9;            // un año que no llega nunca
const LADO = 8192;            // lo que mide una tesela en las coordenadas de MapLibre para las capas propias
const MAPAS_GUARDADOS = 6;    // mapas del modelo ya preparados que se guardan
export const CAMPOS = 8;      // números por signo: x, y, nivel, dibujo, giro (radianes), zoom mínimo, y los años desde y hasta
/** Las tandas de una tesela, cada una de una capa del mapa: los signos de los biomas y los de cada tipo de terreno. */
const TERRENO = ['oasis', 'pantano'];
export const TANDAS = ['texturas', ...TERRENO];

const cruza = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** Los datos con los que se calculan las teselas y las teselas mismas. */
export class Sembrador {
  constructor() {
    this.texturas = null;
    this.mapas = [];
    this.terreno = Object.fromEntries(TERRENO.map(tipo => [tipo, []]));
    this.celdas = new Map(); // número del mapa del modelo → sus celdas preparadas (las últimas)
  }

  /**
   * Lo que cambia, por partes:
   * - `texturas`: los biomas ({rejilla, grupoDe, grupoHielo, grupos, areas}) o null, sin ellas. `grupos`: uno por bioma,
   *   con su primer dibujo, sus `variantes`, su `densidad` (de 0 a 1), su `giro` máximo (grados) y, si fuera de los
   *   trópicos la primera variante es otra, cuál (`fuera`); null si no lleva signos.
   * - `mapas`: los dos mapas del modelo entre los que está el año ({paso, anio, codigos})
   * - `oasis` y `pantano`: ({geometria, desde, hasta, zmin, dibujo, variantes})
   */
  poner({ texturas, mapas, ...terreno }) {
    if (texturas !== undefined) {
      this.texturas = texturas && { ...texturas, areas: texturas.areas.map(a => new Area(a, a.grupo)) };
      this.celdas.clear();
    }
    if (mapas) this.mapas = mapas;
    for (const [tipo, lista] of Object.entries(terreno)) this.terreno[tipo] = lista.map(p => new Area({ ...p, pleno_desde: p.desde, pleno_hasta: p.hasta }, -1));
  }

  celdasDe({ paso, codigos }) {
    if (!this.celdas.has(paso)) {
      const { rejilla, grupoDe, grupoHielo } = this.texturas;
      this.celdas.set(paso, prepararCeldas(codigos, rejilla, grupoDe, grupoHielo));
      if (this.celdas.size > MAPAS_GUARDADOS) this.celdas.delete(this.celdas.keys().next().value);
    }
    return this.celdas.get(paso);
  }

  /** Los signos de una tesela: {signos: Float32Array (CAMPOS por signo), tandas: {nombre: [el primero, cuántos]}}. */
  tesela(z, x, y) {
    const lado = 2 ** z, caja = [x / lado, y / lado, (x + 1) / lado, (y + 1) / lado];
    const listas = Object.fromEntries(TANDAS.map(t => [t, []]));
    const poner = (tanda, p, dibujo, giro, zmin, desde, hasta) => {
      listas[tanda].push([(p.x - caja[0]) * lado * LADO, (p.y - caja[1]) * lado * LADO, p.n, dibujo, giro, zmin, desde, hasta]);
    };
    if (this.texturas && this.mapas.length) this.deLosBiomas(z, x, y, caja, (...signo) => poner('texturas', ...signo));
    for (const tipo of TERRENO) this.delTerreno(tipo, z, x, y, caja, poner);
    const signos = new Float32Array(CAMPOS * TANDAS.reduce((n, t) => n + listas[t].length, 0));
    const tandas = {};
    let k = 0;
    for (const tanda of TANDAS) {
      const lista = listas[tanda].sort((a, b) => a[1] - b[1]); // de norte a sur: los de abajo, encima
      tandas[tanda] = [k, lista.length];
      for (const signo of lista) signos.set(signo, CAMPOS * k++);
    }
    return { signos, tandas };
  }

  deLosBiomas(z, x, y, caja, poner) {
    const { rejilla, grupos } = this.texturas;
    const { separacion, sitio } = CLASES.texturas;
    const [mapaA, mapaB] = [this.mapas[0], this.mapas[1] || this.mapas[0]];
    const [celdasA, celdasB] = [this.celdasDe(mapaA), this.celdasDe(mapaB)];
    // Casi siempre toda la tesela cae en un mismo bioma: así no hay que votar punto a punto.
    const lugar = [lonDe(caja[0]), latDe(caja[1]), lonDe(caja[2]), latDe(caja[3])];
    const [comunA, comunB] = [grupoComun(celdasA, rejilla, lugar), grupoComun(celdasB, rejilla, lugar)];
    const margen = sitio / 512 / 2 ** z;
    // Las áreas que tapan en sus años lo de debajo: las de bioma, los oasis y los pantanos (que llevan sus propios signos).
    const areas = [this.texturas.areas, ...Object.values(this.terreno)].flat().filter(a => cruza(a.caja, [caja[0] - margen, caja[1] - margen, caja[2] + margen, caja[3] + margen]));

    const ponerUno = (p, g, desde, hasta) => {
      const grupo = grupos[g];
      if (!grupo || azar(p.n, p.i, p.j, 3 + g) >= grupo.densidad) return;
      let v = Math.floor(azar(p.n, p.i, p.j, 5) * grupo.variantes);
      if (v === 0 && grupo.fuera && Math.abs(latDe(p.y)) > 23.5) v = grupo.fuera;
      const giro = grupo.giro ? Math.round((azar(p.n, p.i, p.j, 6) * 2 - 1) * grupo.giro) * Math.PI / 180 : 0;
      poner(p, grupo.dibujo + v, giro, 0, desde, hasta);
    };
    puntosDeTesela(z, x, y, separacion, null, p => {
      const gA = comunA ?? grupoEn(celdasA, rejilla, lonDe(p.x), latDe(p.y));
      const gB = comunB ?? (celdasB === celdasA ? gA : grupoEn(celdasB, rejilla, lonDe(p.x), latDe(p.y)));
      // Entre los dos mapas, cada punto cambia de signo en un año al azar.
      const cambio = gA === gB ? LEJOS : mapaA.anio + azar(p.n, p.i, p.j, 4) * (mapaB.anio - mapaA.anio);
      let tramos = [[gA, -LEJOS, cambio], [gB, cambio, LEJOS]].filter(([g, d, h]) => g !== SIN_GRUPO && d < h);
      // Las áreas tapan también lo que cae en su borde; los signos de cada una, donde caben enteros.
      const m = sitioDe(p, z, sitio, separacion);
      for (const area of areas) {
        if (!area.cerca(p.x, p.y, m)) continue;
        const dentro = area.contiene(p.x, p.y);
        const rodeado = [area.contiene(p.x - m, p.y), area.contiene(p.x + m, p.y), area.contiene(p.x, p.y - m), area.contiene(p.x, p.y + m)];
        if (!dentro && !rodeado.some(Boolean)) continue;
        // En los cultivos, un poco antes: la parcela que hay ahí llega entera, y no a la vez que su punto.
        const [d, h] = area.anios(area.cambia ? Math.max(0, avanceEn(p.x, p.y) - (area.parcelas ? 0.07 : 0)) : 0);
        tramos = tramos.flatMap(([g, a, b]) => [[g, a, Math.min(b, d)], [g, Math.max(a, h), b]].filter(([, u, v]) => u < v));
        if (area.grupo >= 0 && dentro && rodeado.every(Boolean)) tramos.push([area.grupo, d, h]);
      }
      for (const [g, d, h] of tramos) if (d <= mapaB.anio && h >= mapaA.anio) ponerUno(p, g, d, h);
    });
  }

  /** En los oasis o en los pantanos, en cada punto que cae dentro con sitio a los lados. */
  delTerreno(tipo, z, x, y, caja, poner) {
    const { separacion, sitio } = CLASES[tipo];
    for (const area of this.terreno[tipo]) {
      if (!cruza(area.caja, caja)) continue;
      puntosDeTesela(z, x, y, separacion, area.caja, p => {
        const m = sitioDe(p, z, sitio, separacion);
        if (![[0, 0], [-m, 0], [m, 0], [0, -m], [0, m]].every(([dx, dy]) => area.contiene(p.x + dx, p.y + dy))) return;
        poner(tipo, p, area.dibujo + Math.floor(azar(p.n, p.i, p.j, 8) * area.variantes), 0, area.zmin || 0, area.desde, area.hasta);
      });
    }
  }
}

/** Los píxeles `sitio` en unidades del mundo, al zoom en que se empieza a ver el punto con esta tesela (de su zoom al siguiente). */
function sitioDe(p, z, sitio, separacion) {
  return enZoom(sitio, z) / 512 / 2 ** Math.min(z + 1, Math.max(z, p.n - 1 - nivelEntero(separacion, z)));
}

const sembrador = new Sembrador();

/**
 * Lo que hace el hilo con cada mensaje (también en el hilo principal, si el
 * navegador no puede con otro; ver hilo.js): {datos} no lleva respuesta;
 * {z, x, y} devuelve los signos de esa tesela.
 */
export function atender({ datos, z, x, y }) {
  if (datos) { sembrador.poner(datos); return undefined; }
  return sembrador.tesela(z, x, y);
}
