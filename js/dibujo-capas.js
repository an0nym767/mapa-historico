/**
 * Lo que pone el mapa mientras se dibuja una forma (dibujo.js): el color del
 * área que se está dibujando, en su sitio de siempre (debajo del mar, o encima
 * si es también de mar) y con su borde difuminado, y las otras formas del mismo
 * elemento, tenues, para no perder de vista a qué se pega.
 *
 * El borde del área, las líneas y los puntos van en otro canvas, encima
 * (dibujo-lienzo.js).
 */

import { suavizar } from './modelo.js';
import { hiloDeSiluetas, sePuede } from './siluetas.js';
import { Ultimo } from './ultimo.js';

const VACIO = { type: 'FeatureCollection', features: [] };
const coleccion = features => ({ type: 'FeatureCollection', features });
const PREFIJO = 'dibujo-';
const OPACIDAD_MANCHA = 0.45; // como la de una mancha del mapa (manchas.js), o algo más

export class CapasDibujo {
  /**
   * @param map  el mapa de MapLibre
   * @param {string} forma.color  el de la forma (#rrggbb)
   * @param {number} forma.km     lo que se difumina su borde; 0, nítida
   * @param {boolean} forma.mar   si cubre también mar
   */
  constructor(map, { color, km, mar }) {
    Object.assign(this, { map, color, km, antesDe: mar ? 'geo-area-mar' : 'geo-area' });
    this.ultima = new Ultimo(geometria => this.pintarMancha(geometria));
    this.url = null; // la de la imagen puesta
    const esArea = ['in', ['geometry-type'], ['literal', ['Polygon', 'MultiPolygon']]];
    map.addSource(`${PREFIJO}otras`, { type: 'geojson', data: VACIO });
    map.addSource(`${PREFIJO}area`, { type: 'geojson', data: VACIO });
    map.addLayer({ id: `${PREFIJO}otras-relleno`, type: 'fill', source: `${PREFIJO}otras`, filter: esArea, paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.16 } }, this.antesDe);
    map.addLayer({ id: `${PREFIJO}otras-linea`, type: 'line', source: `${PREFIJO}otras`, layout: { 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 1.6, 'line-opacity': 0.75, 'line-dasharray': [2, 2] } });
    map.addLayer({ id: `${PREFIJO}area`, type: 'fill', source: `${PREFIJO}area`, paint: { 'fill-color': color, 'fill-opacity': 0.3 } }, this.antesDe);
  }

  /** Las otras formas que se ven en este año: [{geometria, color}]. */
  ponerOtras(formas) {
    this.map.getSource(`${PREFIJO}otras`)?.setData(coleccion(formas.map(({ geometria, color }) => ({ type: 'Feature', properties: { color }, geometry: geometria }))));
  }

  /** El área como va quedando (null: aún nada). */
  poner(geometria) {
    // Una mancha es una imagen, menos si da la vuelta al mundo (ver manchas.js): entonces, un relleno.
    const comoImagen = geometria && this.km > 0 && sePuede(geometria, this.km);
    this.map.getSource(`${PREFIJO}area`)?.setData(geometria && !comoImagen ? coleccion([{ type: 'Feature', properties: {}, geometry: geometria }]) : VACIO);
    this.ultima.pedir(comoImagen ? geometria : null);
  }

  /** Si lo último que se ha dibujado ya está puesto. */
  get alDia() { return !this.ultima.enMarcha; }

  async pintarMancha(geometria) {
    const { map } = this, id = `${PREFIJO}mancha`;
    if (!geometria) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
      return;
    }
    const { blob, coordenadas } = await hiloDeSiluetas().encolar({ geometria: suavizar(geometria), color: this.color, km: this.km });
    await this.map.vuelta; // si ahora no hay mapa (ver Mapa.prepararVuelta)
    if (this.quitadas) return;
    const antes = this.url, url = (this.url = URL.createObjectURL(blob));
    if (map.getSource(id)) {
      map.getSource(id).updateImage({ url, coordinates: coordenadas });
      map.setLayoutProperty(id, 'visibility', 'visible');
    } else {
      map.addSource(id, { type: 'image', url, coordinates: coordenadas });
      map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': OPACIDAD_MANCHA, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, `${PREFIJO}area`);
    }
    if (antes) setTimeout(() => URL.revokeObjectURL(antes), 5000); // MapLibre puede estar leyéndola todavía
  }

  quitar() {
    this.quitadas = true;
    for (const id of ['otras-relleno', 'otras-linea', 'area', 'mancha']) if (this.map.getLayer(PREFIJO + id)) this.map.removeLayer(PREFIJO + id);
    for (const id of ['otras', 'area', 'mancha']) if (this.map.getSource(PREFIJO + id)) this.map.removeSource(PREFIJO + id);
    if (this.url) URL.revokeObjectURL(this.url);
  }
}
