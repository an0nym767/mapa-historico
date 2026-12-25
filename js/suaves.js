/**
 * Áreas de borde suave: un color que se va difuminando en el borde, en lugar
 * de acabar en una línea. Así se pintan las áreas de bioma de los datos
 * (areas-bioma.js), que pasan poco a poco a la vegetación de alrededor, y los
 * oasis y los pantanos de la geografía de detalle (terreno.js).
 *
 * Como las manchas difusas de los elementos (manchas.js), cada área es una
 * imagen georreferenciada: su forma, pintada y desenfocada (siluetas.js). Cada
 * una se pinta, en otro hilo, la primera vez que hace falta.
 *
 * Una forma que cruza el antimeridiano no puede ser una imagen: quien la pinta
 * la deja con su borde de siempre (ver sePuede, en siluetas.js).
 */

import { hiloDeSiluetas, poligonosDe } from './siluetas.js';

const RAD = Math.PI / 180;
const GRADO = 111.32;       // km de un grado de latitud
const KM_MINIMO = 0.3, KM_MAXIMO = 25; // entre cuánto y cuánto se difumina un borde si no se dice

/** Lo ancha que es un área, de media (km): el doble de su superficie entre su perímetro (en una franja, su anchura). */
function anchuraMedia(geometria) {
  let superficie = 0, perimetro = 0;
  for (const poligono of poligonosDe(geometria)) {
    for (const [k, anillo] of poligono.entries()) {
      let s = 0;
      for (let i = 1; i < anillo.length; i++) {
        const [[x0, y0], [x1, y1]] = [anillo[i - 1], anillo[i]];
        const c = Math.cos((y0 + y1) / 2 * RAD);
        s += (x1 - x0) * c * (y0 + y1) / 2;
        perimetro += Math.hypot((x1 - x0) * c, y1 - y0);
      }
      superficie += (k ? -1 : 1) * Math.abs(s);
    }
  }
  return perimetro ? 2 * Math.max(0, superficie) / perimetro * GRADO : 0;
}

/**
 * Cuánto se difumina el borde de un área, en km (la desviación típica de la
 * campana; de lado a lado, la transición mide unas tres veces eso). Lo dice su
 * propiedad «difusa» («no»: nada) o, si no, sale de lo ancha que es: `parte` de
 * su anchura media, para que un valle estrecho no se quede pálido.
 */
export function kmDeBorde(geometria, difusa, parte) {
  if (String(difusa ?? '').trim() === 'no') return 0;
  const km = Number(String(difusa ?? '').replace(',', '.'));
  if (km > 0) return Math.min(km, 500);
  return Math.max(KM_MINIMO, Math.min(KM_MAXIMO, parte * anchuraMedia(geometria)));
}

export class Suaves {
  /**
   * @param map  el mapa de MapLibre
   * @param {string} prefijo  de las ids de sus fuentes y capas
   * @param {string} antesDe  capa debajo de la que van
   * @param {() => void} [alCambiar]  cuando hay imágenes nuevas en el mapa
   */
  constructor(map, prefijo, antesDe, alCambiar) {
    Object.assign(this, { map, prefijo, antesDe, alCambiar });
    this.areas = [];
    this.siguiente = 0;
  }

  /**
   * Las áreas que hay que pintar, de abajo arriba: {geometria, color, km, zmin
   * (desde qué zoom) y presencia: t => su opacidad en el año t (de 0 a 1)}.
   * Las que ya estaban (la misma geometría, color y difuminado) no se rehacen.
   */
  poner(areas) {
    const antes = this.areas;
    this.areas = areas.map(({ geometria, color, km, zmin = 0, presencia }) => {
      const k = antes.findIndex(a => a.geometria === geometria && a.color === color && a.km === km && a.zmin === zmin);
      const area = k < 0 ? { geometria, color, km, zmin, capa: null, url: null, opacidad: null } : antes.splice(k, 1)[0];
      return Object.assign(area, { presencia });
    });
    antes.forEach(a => this.quitar(a));
    // El orden de las capas es el de la lista.
    for (const area of this.areas) if (area.capa) this.map.moveLayer(area.capa, this.antesDe);
    this.actualizar(this.anio);
  }

  quitar(area) {
    if (area.capa) { this.map.removeLayer(area.capa); this.map.removeSource(area.capa); }
    if (area.url) URL.revokeObjectURL(area.url);
    area.capa = area.url = null;
  }

  /** ¿Está ya en el mapa la imagen de esta geometría? */
  lista(geometria) { return this.areas.some(a => a.geometria === geometria && a.capa); }

  /** El año del deslizador: la opacidad de cada una; las que se ven por primera vez se pintan. */
  actualizar(t) {
    this.anio = t;
    if (t === undefined) return;
    for (const area of this.areas) {
      const opacidad = Math.round(area.presencia(t) * 1000) / 1000;
      if (opacidad > 0 && !area.capa) area.falta = true;
      if (!area.capa || opacidad === area.opacidad) continue;
      area.opacidad = opacidad;
      this.map.setPaintProperty(area.capa, 'raster-opacity', opacidad);
      this.map.setLayoutProperty(area.capa, 'visibility', opacidad > 0 ? 'visible' : 'none');
    }
    this.pintar();
  }

  /** Pinta las que faltan, de una en una. */
  async pintar() {
    if (this.pintando) return;
    this.pintando = true;
    let nuevas = 0;
    try {
      for (let area; (area = this.areas.find(a => a.falta && !a.capa));) {
        area.falta = false;
        const { geometria, color, km } = area;
        const { blob, coordenadas } = await hiloDeSiluetas().encolar({ geometria, color, km });
        await this.map.vuelta; // si ahora no hay mapa (ver Mapa.prepararVuelta)
        const k = this.areas.indexOf(area);
        if (k < 0) continue; // entre tanto han cambiado los datos
        area.url = URL.createObjectURL(blob);
        area.capa = `${this.prefijo}-${this.siguiente++}`;
        area.opacidad = Math.round(area.presencia(this.anio) * 1000) / 1000;
        this.map.addSource(area.capa, { type: 'image', url: area.url, coordinates: coordenadas });
        const encima = this.areas.slice(k + 1).find(a => a.capa)?.capa || this.antesDe;
        this.map.addLayer({ id: area.capa, type: 'raster', source: area.capa, minzoom: area.zmin, layout: { visibility: area.opacidad > 0 ? 'visible' : 'none' },
                            paint: { 'raster-opacity': area.opacidad, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, encima);
        nuevas++;
      }
    } catch (error) {
      console.warn('Áreas de borde suave: no se pudo pintar una', error);
    } finally {
      this.pintando = false;
    }
    if (nuevas) this.alCambiar?.();
  }
}
