/**
 * Los pantanos y las marismas de la geografía de detalle (tipo = pantano): un
 * verde con el borde difuminado (suaves.js), porque una marisma no acaba en una
 * línea, y encima matas de juncos con un poco de agua (signos.js), siempre
 * enteras. Se ven con cualquier fondo, también sin los biomas; donde están, los
 * biomas no ponen sus signos (signos-teselas.js).
 *
 * Van debajo de los ríos, los lagos y el mar de la capa base, que así los
 * recortan: una marisma llega justo hasta la costa de cada época y los ríos
 * que la cruzan se ven. Los que no pueden ir ahí van encima, con el resto de
 * la geografía de detalle: los que están en un oasis o en una tierra de los
 * datos (los taparían) y los que están donde hoy hay mar.
 *
 * El polígono de cada uno está además en la capa «geografia-pantano» del mapa,
 * invisible, para poder pulsarlo.
 */

import { Area } from './area.js';
import { poligonoEnCaja, poligonosDe } from './recorte.js';
import { latDe, lonDe } from './rejilla.js';
import { dibujarSigno } from './signos.js';
import { sePuede } from './siluetas.js';
import { Suaves, kmDeBorde } from './suaves.js';
import { filtroBase } from './tiempo.js';

/** Los dos sitios en los que puede ir un pantano: el final de las ids de sus capas y la capa debajo de la que van. */
const SITIOS = [{ encima: false, final: '', antesDe: 'lagos' }, { encima: true, final: '-encima', antesDe: 'geografia-lago' }];
const OPACIDAD = 0.88;
/** Cuánto se difumina el borde, en partes de la anchura media (si no lo dice «difusa»; ver kmDeBorde). */
const DIFUMINADO = 0.1;
/** Los signos: cuántos distintos y cuánto se ve en ellos el color del pantano (lo demás, tinta). */
const VARIANTES = 4, TINTA = 0.42;
const VACIO = { type: 'FeatureCollection', features: [] };

export class Pantanos {
  /**
   * @param map  el mapa de MapLibre
   * @param {string} base  URL de la app
   * @param signos  los del mapa (signos-capa.js)
   * @param relojes  los del mapa (relojes.js)
   */
  constructor(map, base, signos, relojes) {
    Object.assign(this, { map, base, signos, relojes });
    this.areas = [];
    this.enTierra = new WeakMap(); // geometría → si está más en la tierra de hoy que en el mar
  }

  /**
   * Los pantanos de los datos (de modelo.geografia).
   * @param {{geometria, desde, hasta, zoom, difusa}[]} lista
   * @param {string} color  #rrggbb (config/ajustes.csv, geografia.color_pantano)
   * @param {object[]} fondos  las geometrías de los datos que los taparían si fueran debajo (oasis y tierra)
   */
  async poner(lista, color, fondos) {
    if (!lista.length && !this.areas.length) return;
    const areas = this.areas = lista.map(({ geometria, desde, hasta, zoom, difusa }) => {
      const km = kmDeBorde(geometria, difusa, DIFUMINADO);
      return new Area({ geometria, desde, pleno_desde: desde, pleno_hasta: hasta, hasta, zmin: zoom, km: sePuede(geometria, km) ? km : 0 }, -1);
    });
    const deFondo = fondos.map(geometria => new Area({ geometria }, -1));
    for (const area of areas) area.encima = await this.vaEncima(area, deFondo);
    this.tierra = null; // ya no hace falta
    if (this.areas !== areas) return; // entre tanto han cambiado los datos
    this.crearCapas();
    if (color !== this.color) this.pintarDe(color);
    this.relojes.conFechas('pantanos', areas.flatMap(a => [a.desde, a.hasta]));
    for (const { encima, final } of SITIOS) {
      const suyas = areas.filter(a => a.encima === encima);
      this.suaves[final].poner(suyas.filter(a => a.km).map(a => ({ geometria: a.geometria, color, km: a.km, zmin: a.zmin, presencia: t => a.parte(t) * OPACIDAD })));
      // Los que no tienen imagen («difusa = no», o que cruzan el antimeridiano), con un borde nítido.
      this.map.getSource(`pantanos${final}`).setData({ type: 'FeatureCollection', features: suyas.filter(a => !a.km)
        .map(a => ({ type: 'Feature', geometry: a.geometria, properties: { desde: a.desde, hasta: a.hasta, zmin: a.zmin } })) });
    }
    this.signos.poner('pantanos', () => areas.map(({ geometria, desde, hasta, zmin, encima }) => ({ geometria, desde, hasta, zmin, encima, dibujo: this.dibujo, variantes: VARIANTES })));
    this.actualizar(this.anio);
  }

  /** ¿Va encima del mar y de los ríos? (Ver arriba.) */
  async vaEncima(area, fondos) {
    const puntos = area.muestra();
    const cuantos = fondo => puntos.filter(([x, y]) => fondo.contiene(x, y)).length;
    if (fondos.some(fondo => cuantos(fondo) > 0.1 * puntos.length)) return true;
    if (!this.enTierra.has(area.geometria)) {
      const [oeste, norte, este, sur] = [lonDe(area.caja[0]), latDe(area.caja[1]), lonDe(area.caja[2]), latDe(area.caja[3])];
      this.tierra ??= fetch(new URL('base/fisica/tierra.geojson', this.base)).then(r => (r.ok ? r.json() : Promise.reject(new Error(`tierra.geojson: ${r.status}`))))
        .catch(error => { console.warn('Pantanos: sin la costa', error); return null; });
      const tierra = await this.tierra;
      if (!tierra) return false;
      const poligonos = tierra.features.flatMap(f => poligonosDe(poligonoEnCaja(f.geometry, [oeste, sur, este, norte])));
      this.enTierra.set(area.geometria, poligonos.length > 0 && 2 * cuantos(new Area({ geometria: { type: 'MultiPolygon', coordinates: poligonos } }, -1)) >= puntos.length);
    }
    return !this.enTierra.get(area.geometria);
  }

  crearCapas() {
    if (this.suaves) return;
    const { map } = this;
    this.suaves = {};
    for (const { final, antesDe } of SITIOS) {
      map.addSource(`pantanos${final}`, { type: 'geojson', data: VACIO });
      map.addLayer({ id: `pantanos${final}`, type: 'fill', source: `pantanos${final}`, paint: { 'fill-opacity': OPACIDAD },
                     filter: ['all', filtroBase('pantanos'), ['>=', ['zoom'], ['get', 'zmin']]] }, antesDe);
      this.signos.capa(`pantanos-signos${final}`, 'marismas', `marismas${final}`, antesDe);
      this.suaves[final] = new Suaves(map, `pantano-suave${final}`, `pantanos${final}`);
    }
  }

  pintarDe(color) {
    this.color = color;
    for (const { final } of SITIOS) this.map.setPaintProperty(`pantanos${final}`, 'fill-color', color);
    this.dibujo = this.signos.ponerDibujos('marismas', Array.from({ length: VARIANTES }, (_, v) => dibujarSigno('marisma', v, color, TINTA)));
  }

  /** El año del deslizador. (Los signos y los de borde nítido lo llevan ellos.) */
  actualizar(t) {
    this.anio = t;
    for (const suaves of Object.values(this.suaves || {})) suaves.actualizar(t);
  }
}
