/**
 * El terreno verde de la geografía de detalle: los oasis y los pantanos o
 * marismas (tipo = oasis o pantano). Un color con el borde difuminado
 * (suaves.js), porque ninguno de los dos acaba en una línea, y encima sus
 * signos (signos.js), siempre enteros: en los oasis, palmeras, huertos y charcas;
 * en los pantanos, matas de juncos con un poco de agua. Se ven con cualquier
 * fondo, también sin los biomas; donde están, los biomas no ponen los suyos
 * (signos-teselas.js).
 *
 * Los pantanos van sobre los oasis, los dos sobre las depresiones de los datos,
 * y todo debajo de las áreas de los elementos, que se ven encima, y del agua:
 * los ríos, los lagos y el mar, los de la capa base y los de los datos. Así la
 * recortan: una marisma llega justo hasta la costa que
 * se ve en cada época, y los ríos que la cruzan se ven. Donde hoy hay mar, hace
 * falta una `tierra` o una zona de geografía que se lo quite (zonas-geografia.js).
 *
 * El polígono de cada uno está además en el mapa («geografia-oasis» y
 * «geografia-pantano»), invisible, para poder pulsarlo.
 */

import { Area } from './area.js';
import { cambiosDe } from './encuadre.js';
import { dibujarSigno } from './signos.js';
import { sePuede } from './siluetas.js';
import { Suaves, kmDeBorde } from './suaves.js';
import { filtroBase } from './tiempo.js';

/** La capa del estilo (mapa.js) donde acaba el terreno: el suyo va debajo, y las áreas de los elementos, encima. */
export const FIN_DEL_TERRENO = 'terreno-fin';

/**
 * Cómo es cada uno: sus signos (cuáles, cuántos distintos y cuánto se ve en
 * ellos el color del terreno; lo demás, tinta), cuánto se difumina el borde, en
 * partes de su anchura media (si no lo dice «difusa»; ver kmDeBorde), su
 * opacidad y la capa debajo de la que va (mapa.js). Su id es también la de sus
 * capas y la de su tanda de signos (CLASES, en signos.js).
 */
const TIPOS = {
  oasis: { signo: 'oasis', variantes: 5, tinta: 0.3, difuminado: 0.07, opacidad: 0.92, antesDe: 'geografia-pantano' },
  pantano: { signo: 'marisma', variantes: 4, tinta: 0.42, difuminado: 0.1, opacidad: 0.88, antesDe: FIN_DEL_TERRENO },
};
const VACIO = { type: 'FeatureCollection', features: [] };

export class Terreno {
  /**
   * @param {'oasis'|'pantano'} tipo
   * @param map  el mapa de MapLibre
   * @param signos  los del mapa (signos-capa.js)
   * @param relojes  los del mapa (relojes.js)
   */
  constructor(tipo, map, signos, relojes) {
    Object.assign(this, { tipo, map, signos, relojes }, TIPOS[tipo]);
    this.areas = [];
  }

  /**
   * Los de los datos (de modelo.geografia).
   * @param {{geometria, desde, hasta, zoom, difusa}[]} lista
   * @param {string} color  #rrggbb (config/ajustes.csv, geografia.color_oasis y geografia.color_pantano)
   */
  poner(lista, color) {
    if (!lista.length && !this.areas.length) return;
    const areas = this.areas = lista.map(({ geometria, desde, hasta, zoom, difusa }) => {
      const km = kmDeBorde(geometria, difusa, this.difuminado);
      return new Area({ geometria, desde, pleno_desde: desde, pleno_hasta: hasta, hasta, zmin: zoom, km: sePuede(geometria, km) ? km : 0 }, -1);
    });
    this.crearCapas();
    if (color !== this.color) this.pintarDe(color);
    this.relojes.conCambios(this.tipo, cambiosDe(areas.map(a => ({ properties: a, geometry: a.geometria }))));
    this.suaves.poner(areas.filter(a => a.km).map(a => ({ geometria: a.geometria, color, km: a.km, zmin: a.zmin, presencia: t => a.parte(t) * this.opacidad })));
    // Los que no tienen imagen («difusa = no», o que cruzan el antimeridiano), con un borde nítido.
    this.map.getSource(this.tipo).setData({ type: 'FeatureCollection', features: areas.filter(a => !a.km)
      .map(a => ({ type: 'Feature', geometry: a.geometria, properties: { desde: a.desde, hasta: a.hasta, zmin: a.zmin } })) });
    this.signos.poner(this.tipo, () => areas.map(({ geometria, desde, hasta, zmin }) => ({ geometria, desde, hasta, zmin, dibujo: this.dibujo, variantes: this.variantes })));
    this.actualizar(this.anio);
  }

  crearCapas() {
    if (this.suaves) return;
    const { map, tipo, antesDe } = this;
    map.addSource(tipo, { type: 'geojson', data: VACIO });
    map.addLayer({ id: tipo, type: 'fill', source: tipo, paint: { 'fill-opacity': this.opacidad }, filter: ['all', filtroBase(tipo), ['>=', ['zoom'], ['get', 'zmin']]] }, antesDe);
    this.signos.capa(`${tipo}-signos`, tipo, tipo, antesDe);
    this.suaves = new Suaves(map, `${tipo}-suave`, tipo);
  }

  pintarDe(color) {
    this.color = color;
    this.map.setPaintProperty(this.tipo, 'fill-color', color);
    this.dibujo = this.signos.ponerDibujos(this.tipo, Array.from({ length: this.variantes }, (_, v) => dibujarSigno(this.signo, v, color, this.tinta)));
  }

  /** El año del deslizador. (Los signos y los de borde nítido lo llevan ellos.) */
  actualizar(t) {
    this.anio = t;
    this.suaves?.actualizar(t);
  }
}
