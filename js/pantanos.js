/**
 * Los pantanos y las marismas de la geografía de detalle (tipo = pantano): un
 * verde con el borde difuminado (suaves.js), porque una marisma no acaba en una
 * línea, y encima matas de juncos con un poco de agua (signos.js), siempre
 * enteras. Se ven con cualquier fondo, también sin los biomas; donde están, los
 * biomas no ponen sus signos (signos-teselas.js).
 *
 * Van sobre los oasis y las depresiones de los datos, y debajo de toda el agua:
 * los ríos, los lagos y el mar, los de la capa base y los de los datos. Así la
 * recortan: una marisma llega justo hasta la costa que se ve en cada época, y
 * los ríos que la cruzan se ven. Donde hoy hay mar, hace falta una `tierra` o
 * una zona de geografía que se lo quite (zonas-geografia.js).
 *
 * El polígono de cada uno está además en la capa «geografia-pantano» del mapa,
 * invisible, para poder pulsarlo.
 */

import { Area } from './area.js';
import { cambiosDe } from './encuadre.js';
import { dibujarSigno } from './signos.js';
import { sePuede } from './siluetas.js';
import { Suaves, kmDeBorde } from './suaves.js';
import { filtroBase } from './tiempo.js';

const ANTES_DE = 'rios-grandes'; // la capa debajo de la que van: la primera de los ríos (mapa.js)
const OPACIDAD = 0.88;
/** Cuánto se difumina el borde, en partes de la anchura media (si no lo dice «difusa»; ver kmDeBorde). */
const DIFUMINADO = 0.1;
/** Los signos: cuántos distintos y cuánto se ve en ellos el color del pantano (lo demás, tinta). */
const VARIANTES = 4, TINTA = 0.42;
const VACIO = { type: 'FeatureCollection', features: [] };

export class Pantanos {
  /**
   * @param map  el mapa de MapLibre
   * @param signos  los del mapa (signos-capa.js)
   * @param relojes  los del mapa (relojes.js)
   */
  constructor(map, signos, relojes) {
    Object.assign(this, { map, signos, relojes });
    this.areas = [];
  }

  /**
   * Los pantanos de los datos (de modelo.geografia).
   * @param {{geometria, desde, hasta, zoom, difusa}[]} lista
   * @param {string} color  #rrggbb (config/ajustes.csv, geografia.color_pantano)
   */
  poner(lista, color) {
    if (!lista.length && !this.areas.length) return;
    const areas = this.areas = lista.map(({ geometria, desde, hasta, zoom, difusa }) => {
      const km = kmDeBorde(geometria, difusa, DIFUMINADO);
      return new Area({ geometria, desde, pleno_desde: desde, pleno_hasta: hasta, hasta, zmin: zoom, km: sePuede(geometria, km) ? km : 0 }, -1);
    });
    this.crearCapas();
    if (color !== this.color) this.pintarDe(color);
    this.relojes.conCambios('pantanos', cambiosDe(areas.map(a => ({ properties: a, geometry: a.geometria }))));
    this.suaves.poner(areas.filter(a => a.km).map(a => ({ geometria: a.geometria, color, km: a.km, zmin: a.zmin, presencia: t => a.parte(t) * OPACIDAD })));
    // Los que no tienen imagen («difusa = no», o que cruzan el antimeridiano), con un borde nítido.
    this.map.getSource('pantanos').setData({ type: 'FeatureCollection', features: areas.filter(a => !a.km)
      .map(a => ({ type: 'Feature', geometry: a.geometria, properties: { desde: a.desde, hasta: a.hasta, zmin: a.zmin } })) });
    this.signos.poner('pantanos', () => areas.map(({ geometria, desde, hasta, zmin }) => ({ geometria, desde, hasta, zmin, dibujo: this.dibujo, variantes: VARIANTES })));
    this.actualizar(this.anio);
  }

  crearCapas() {
    if (this.suaves) return;
    const { map } = this;
    map.addSource('pantanos', { type: 'geojson', data: VACIO });
    map.addLayer({ id: 'pantanos', type: 'fill', source: 'pantanos', paint: { 'fill-opacity': OPACIDAD }, filter: ['all', filtroBase('pantanos'), ['>=', ['zoom'], ['get', 'zmin']]] }, ANTES_DE);
    this.signos.capa('pantanos-signos', 'marismas', 'marismas', ANTES_DE);
    this.suaves = new Suaves(map, 'pantano-suave', 'pantanos');
  }

  pintarDe(color) {
    this.color = color;
    this.map.setPaintProperty('pantanos', 'fill-color', color);
    this.dibujo = this.signos.ponerDibujos('marismas', Array.from({ length: VARIANTES }, (_, v) => dibujarSigno('marisma', v, color, TINTA)));
  }

  /** El año del deslizador. (Los signos y los de borde nítido lo llevan ellos.) */
  actualizar(t) {
    this.anio = t;
    this.suaves?.actualizar(t);
  }
}
