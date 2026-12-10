/**
 * Manchas difusas: las áreas de los elementos con «difusa» (un imperio sin
 * fronteras claras, una zona de influencia) se dibujan como una imagen
 * desenfocada, no como un polígono con borde.
 *
 * Para cada área se pinta su forma en un canvas (en la proyección de
 * Mercator, la de las imágenes de MapLibre), se desenfoca con un filtro del
 * navegador tanto como pida el área (en km: «difusa = si» son 30; «difusa =
 * 80», 80) y se pone en el mapa como una imagen georreferenciada, debajo del
 * mar si es de tierra (así el mar la recorta por la costa) o encima si es
 * también de mar. El polígono sigue en su capa, invisible, para poder
 * pulsarlo, resaltarlo y escribir su nombre. La opacidad de la imagen se
 * calcula aquí con las mismas fórmulas que las expresiones de tiempo.js,
 * porque las capas de imagen no pueden leer las propiedades de cada área.
 *
 * Las áreas que cruzan el antimeridiano (180°) se quedan como antes (relleno
 * suave y borde difuminado): una imagen no puede dar la vuelta al mundo.
 */

import { opacidadEn } from './tiempo.js';

/** Difuminado de «difusa = si», en km. */
export const DIFUSA_MEDIA = 30;
/** Opacidad de la mancha donde está más concentrada (en su interior, lejos del borde). */
const OPACIDAD = 0.4;
/** Lado mayor de la imagen, en píxeles: de sobra para algo que está desenfocado. */
const LADO = 1024;

const RAD = Math.PI / 180;
const mercator = lat => Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2));

/** «difusa» de un área → km de difuminado, o 0 si no es difusa. */
export function kmDifusa(valor) {
  if (valor === 'si' || valor === true) return DIFUSA_MEDIA;
  const km = Number(String(valor ?? '').replace(',', '.'));
  return Number.isFinite(km) && km > 0 ? Math.min(km, 500) : 0;
}

/**
 * La imagen desenfocada de una forma: {url, coordenadas} para una fuente de
 * tipo 'image' de MapLibre, o null si la forma cruza el antimeridiano.
 */
export function imagenMancha(geometria, color, km) {
  const poligonos = geometria.type === 'Polygon' ? [geometria.coordinates] : geometria.type === 'MultiPolygon' ? geometria.coordinates : [];
  if (!poligonos.length) return null;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const pol of poligonos) for (const [x, y] of pol[0]) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  // Margen de 3 veces el difuminado, para que el desvanecido no se corte en el borde de la imagen.
  const margen = 3 * km;
  const latMedia = (y0 + y1) / 2;
  x0 -= margen / (111.32 * Math.cos(latMedia * RAD)); x1 += margen / (111.32 * Math.cos(latMedia * RAD));
  y0 = Math.max(-84, y0 - margen / 111.32); y1 = Math.min(84, y1 + margen / 111.32);
  if (x0 < -180 || x1 > 180 || x1 - x0 > 180) return null;

  const ancho = (x1 - x0) * RAD, alto = mercator(y1) - mercator(y0);
  const w = Math.max(64, Math.round(ancho >= alto ? LADO : LADO * ancho / alto));
  const h = Math.max(64, Math.round(alto >= ancho ? LADO : LADO * alto / ancho));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const kmPorPixel = (x1 - x0) * 111.32 * Math.cos(latMedia * RAD) / w;
  ctx.filter = `blur(${(km / kmPorPixel).toFixed(2)}px)`;
  ctx.fillStyle = color;
  ctx.beginPath();
  for (const pol of poligonos) {
    for (const anillo of pol) {
      anillo.forEach(([lon, lat], i) => {
        const x = (lon - x0) / (x1 - x0) * w, y = (mercator(y1) - mercator(lat)) / alto * h;
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      });
      ctx.closePath();
    }
  }
  ctx.fill('evenodd');
  return { url: canvas.toDataURL('image/png'), coordenadas: [[x0, y1], [x1, y1], [x1, y0], [x0, y0]] };
}

/** El fundido de una geometría con fechas propias (factorGeometria de tiempo.js). */
function factorGeometria(t, p) {
  const fundido = Math.max(1e-9, p.gFundido);
  const limitar = x => Math.max(0, Math.min(1, x));
  return limitar((t - (p.gDesde - p.gFundido / 2)) / fundido) * limitar((p.gHasta + p.gFundido / 2 - t) / fundido);
}

export class Manchas {
  /** @param map el mapa de MapLibre */
  constructor(map) {
    this.map = map;
    this.manchas = []; // {capa, fuente, props, opacidad}
  }

  /**
   * Pone las manchas de las áreas difusas (features de geojsonGeometrias con
   * forma 'difusa' y su «difusa» en km). Marca con properties.imagen = true las
   * que tienen imagen, para que su polígono no se pinte (solo se pulse).
   * @param {object[]} features
   * @param {{tierra: string, mar: string}} antesDe  capas debajo de las que van las de tierra y las de mar
   */
  poner(features, antesDe) {
    this.quitar();
    features.forEach((f, i) => {
      if (f.properties.forma !== 'difusa' || f.geometry.type === 'Point') return;
      const imagen = imagenMancha(f.geometry, f.properties.color, f.properties.difusa);
      if (!imagen) return;
      const fuente = `mancha-${i}`, capa = `mancha-${i}`;
      this.map.addSource(fuente, { type: 'image', url: imagen.url, coordinates: imagen.coordenadas });
      this.map.addLayer({ id: capa, type: 'raster', source: fuente, paint: { 'raster-opacity': 0, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } },
        f.properties.mar ? antesDe.mar : antesDe.tierra);
      this.manchas.push({ capa, fuente, props: f.properties, opacidad: 0 });
      f.properties.imagen = true;
    });
  }

  quitar() {
    for (const { capa, fuente } of this.manchas) {
      if (this.map.getLayer(capa)) this.map.removeLayer(capa);
      if (this.map.getSource(fuente)) this.map.removeSource(fuente);
    }
    this.manchas = [];
  }

  /** La opacidad de cada mancha en el año t (con el margen del deslizador). */
  actualizar(t, margen) {
    for (const mancha of this.manchas) {
      const p = mancha.props;
      const opacidad = OPACIDAD * opacidadEn(t, { vDesde: p.vDesde, nInicio: p.nInicio, nFin: p.nFin, vHasta: p.vHasta }, margen) * factorGeometria(t, p);
      if (Math.abs(opacidad - mancha.opacidad) < 0.004) continue;
      mancha.opacidad = opacidad;
      this.map.setPaintProperty(mancha.capa, 'raster-opacity', opacidad);
      this.map.setLayoutProperty(mancha.capa, 'visibility', opacidad > 0 ? 'visible' : 'none');
    }
  }
}
