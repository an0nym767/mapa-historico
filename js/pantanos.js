/**
 * Los pantanos y las marismas de la geografía de detalle (tipo = pantano): un
 * verde con el borde difuminado (suaves.js), porque una marisma no acaba en una
 * línea, y encima matas de juncos con un poco de agua (signos.js), siempre
 * enteras. Se ven con cualquier fondo, también sin los biomas; donde están, los
 * biomas no ponen sus signos (texturas.js).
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
import { azar, latDe, lonDe } from './rejilla.js';
import { dibujarSigno, opacidadDeSignos, puntosEnVista } from './signos.js';
import { Suaves, kmDeBorde, sePuede } from './suaves.js';
import { Ultimo } from './ultimo.js';

/** Los dos sitios en los que puede ir un pantano: el final de las ids de sus capas y la capa debajo de la que van. */
const SITIOS = [{ encima: false, final: '', antesDe: 'lagos' }, { encima: true, final: '-encima', antesDe: 'geografia-lago' }];
const OPACIDAD = 0.88;
/** Cuánto se difumina el borde, en partes de la anchura media (si no lo dice «difusa»; ver kmDeBorde). */
const DIFUMINADO = 0.1;
/** Los signos: su separación en la pantalla (píxeles; ver puntosEnVista), entre qué zooms aparecen, su opacidad y el sitio que piden a los lados. */
const SEPARACION = 28, DESDE = 5.2, HASTA = 6.4, OPACIDAD_SIGNOS = 0.85, SITIO = 7;
const VARIANTES = 4, TINTA = 0.42; // cuánto se ve en ellos el color del pantano (lo demás, tinta)
const CADA = 250; // cada cuánto, como mucho, se rehacen los signos mientras el mapa se mueve (ms)
const VACIO = { type: 'FeatureCollection', features: [] };

export class Pantanos {
  /**
   * @param map  el mapa de MapLibre
   * @param {string} base  URL de la app
   */
  constructor(map, base) {
    Object.assign(this, { map, base });
    this.areas = [];
    this.enTierra = new WeakMap(); // geometría → si está más en la tierra de hoy que en el mar
    this.puntos = new Ultimo(() => this.ponerSignos(), '');
    const pedir = () => { if (this.areas.length) this.puntos.pedir(); };
    let ultimaVez = 0;
    map.on('move', () => { const ahora = performance.now(); if (ahora - ultimaVez > CADA) { ultimaVez = ahora; pedir(); } });
    map.on('moveend', pedir);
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
    for (const { encima, final } of SITIOS) {
      const suyas = areas.filter(a => a.encima === encima);
      this.suaves[final].poner(suyas.filter(a => a.km).map(a => ({ geometria: a.geometria, color, km: a.km, zmin: a.zmin, presencia: t => a.parte(t) * OPACIDAD })));
      // Los que no tienen imagen («difusa = no», o que cruzan el antimeridiano), con un borde nítido.
      this.map.getSource(`pantanos${final}`).setData({ type: 'FeatureCollection', features: suyas.filter(a => !a.km)
        .map(a => ({ type: 'Feature', geometry: a.geometria, properties: { d: a.desde, h: a.hasta, zmin: a.zmin } })) });
    }
    this.actualizar(this.anio);
    this.puntos.pedir();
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
    map.addSource('pantanos-signos', { type: 'geojson', data: VACIO, buffer: 32 });
    const visible = ['>=', ['zoom'], ['get', 'zmin']];
    for (const { encima, final, antesDe } of SITIOS) {
      map.addSource(`pantanos${final}`, { type: 'geojson', data: VACIO });
      map.addLayer({ id: `pantanos${final}`, type: 'fill', source: `pantanos${final}`, paint: { 'fill-opacity': OPACIDAD },
                     filter: ['all', ['<=', ['get', 'd'], ['global-state', 'anio']], ['<', ['global-state', 'anio'], ['get', 'h']], visible] }, antesDe);
      map.addLayer({
        id: `pantanos-signos${final}`, type: 'symbol', source: 'pantanos-signos', minzoom: DESDE - 0.2, filter: ['all', ['==', ['get', 'encima'], encima], visible],
        layout: { 'icon-image': ['concat', 'pantano-', ['to-string', ['get', 'v']]], 'icon-allow-overlap': true, 'icon-ignore-placement': true,
                  'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.8, 9, 1, 13, 1.2] },
        paint: { 'icon-opacity': opacidadDeSignos(SEPARACION, DESDE, HASTA, OPACIDAD_SIGNOS) },
      }, antesDe);
      this.suaves[final] = new Suaves(map, `pantano-suave${final}`, `pantanos${final}`);
    }
  }

  pintarDe(color) {
    this.color = color;
    for (const { final } of SITIOS) this.map.setPaintProperty(`pantanos${final}`, 'fill-color', color);
    for (let v = 0; v < VARIANTES; v++) {
      const signo = dibujarSigno('marisma', v, color, TINTA);
      if (this.map.hasImage(`pantano-${v}`)) this.map.updateImage(`pantano-${v}`, signo);
      else this.map.addImage(`pantano-${v}`, signo, { pixelRatio: 2 });
    }
  }

  /** El año del deslizador. (Los signos y los de borde nítido lo leen ellos, del estado del mapa.) */
  actualizar(t) {
    this.anio = t;
    for (const suaves of Object.values(this.suaves || {})) suaves.actualizar(t);
  }

  /** Los signos de la vista: en cada punto que cae dentro de un pantano, con sitio a los lados. */
  ponerSignos() {
    const zoom = this.map.getZoom(), fuente = this.map.getSource('pantanos-signos');
    if (!fuente) return;
    const rasgos = [];
    if (zoom >= DESDE - 0.2) {
      const sitio = SITIO / (512 * 2 ** zoom);
      puntosEnVista(this.map, SEPARACION, (p, vuelta) => {
        for (const area of this.areas) {
          if (![[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]].every(([dx, dy]) => area.contiene(p.x + dx * sitio, p.y + dy * sitio))) continue;
          rasgos.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lonDe(p.x + vuelta), latDe(p.y)] },
                        properties: { n: p.n, d: area.desde, h: area.hasta, zmin: area.zmin, encima: area.encima, v: Math.floor(azar(p.n, p.i, p.j, 8) * VARIANTES) } });
        }
      });
    }
    fuente.setData({ type: 'FeatureCollection', features: rasgos });
  }
}
