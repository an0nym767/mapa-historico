/**
 * «+3»: los elementos que tocan en este año y caen en pantalla, pero que
 * MapLibre no ha dibujado porque su símbolo chocaba con el de otro más
 * importante (los de más impacto se colocan primero, ver la capa 'elementos'
 * en mapa.js). Cada uno se apunta al elemento dibujado más cercano, que lleva
 * un distintivo con cuántos hay a su alrededor; al pulsarlo, el mapa se acerca
 * hasta que se separan.
 *
 * Se calcula cuando el mapa se queda quieto ('idle') después de moverse, de
 * cambiar de año o de cambiar los datos: qué símbolos ha dibujado lo dice
 * MapLibre (queryRenderedFeatures), y cuáles tocaban, el modelo con la misma
 * fórmula que el filtro de la capa (opacidadEn).
 */

import { enPantalla } from './horizonte.js';
import { opacidadEn } from './tiempo.js';

/** Un elemento escondido más lejos que esto (en píxeles) de cualquier elemento dibujado no se cuenta. */
const RADIO = 56;
/** Opacidad desde la que un elemento cuenta como «se vería» (en su gestación y su repercusión se va encendiendo). */
const VISIBLE = 0.35;
/** Píxeles entre dos símbolos para que MapLibre dibuje los dos (más o menos: los iconos miden de 20 a 34). */
export const SEPARACION = 44;

const RAD = Math.PI / 180;

/** Distancia en grados entre dos puntos [lon, lat] (para no contar lo que queda detrás del globo). */
function grados([lon1, lat1], [lon2, lat2]) {
  const s = Math.sin((lat2 - lat1) * RAD / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin((lon2 - lon1) * RAD / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(s))) / RAD;
}

/**
 * Los distintivos para la vista actual: una FeatureCollection con un punto
 * por elemento dibujado que tiene escondidos a su alrededor ({id, n, impacto,
 * dmin: la menor distancia en píxeles a uno de ellos}). `vistos`: las ids de los
 * que hay ahora en el mapa; mientras se mueve el deslizador, uno que ya toca
 * puede no haber llegado, y no está escondido detrás de nadie.
 */
export function calcularCercanos(map, modelo, anio, margen, vistos) {
  const lienzo = map.getCanvas();
  const ancho = lienzo.clientWidth, alto = lienzo.clientHeight;
  const centro = map.getCenter().toArray();
  const dibujados = new Map();
  for (const f of map.queryRenderedFeatures({ layers: ['elementos'] })) {
    if (dibujados.has(f.properties.id)) continue;
    const el = modelo.elementos.get(f.properties.id);
    if (!el || opacidadEn(anio, el.span, margen) < 0.6) continue; // uno que casi no se ve no lleva distintivo
    dibujados.set(el.id, { el, p: map.project([el.lon, el.lat]), n: 0, dmin: Infinity, otros: [] });
  }
  if (!dibujados.size) return { type: 'FeatureCollection', features: [] };
  const lista = [...dibujados.values()];
  for (const el of modelo.elementos.values()) {
    if (dibujados.has(el.id) || !vistos.has(el.id) || opacidadEn(anio, el.span, margen) < VISIBLE) continue;
    if (grados(centro, [el.lon, el.lat]) > 80) continue; // en el globo, al otro lado
    const p = map.project([el.lon, el.lat]);
    if (p.x < 0 || p.y < 0 || p.x > ancho || p.y > alto || !enPantalla(map, [el.lon, el.lat])) continue; // enPantalla: y no detrás de la cámara
    let mejor = null, distancia = RADIO;
    for (const d of lista) {
      const dist = Math.hypot(d.p.x - p.x, d.p.y - p.y);
      if (dist < distancia) { distancia = dist; mejor = d; }
    }
    if (!mejor) continue;
    mejor.n++;
    mejor.dmin = Math.min(mejor.dmin, distancia);
    mejor.otros.push([el.lon, el.lat]);
  }
  return {
    type: 'FeatureCollection',
    features: lista.filter(d => d.n).map(d => ({
      type: 'Feature',
      // Las posiciones de los escondidos, como texto (MapLibre no guarda listas en las propiedades de las teselas).
      properties: { id: d.el.id, n: d.n, impacto: d.el.impacto, dmin: Math.max(1, Math.round(d.dmin * 10) / 10), otros: JSON.stringify(d.otros) },
      geometry: { type: 'Point', coordinates: [d.el.lon, d.el.lat] },
    })),
  };
}

/** El zoom al que se separan los símbolos que estaban a `dmin` píxeles (con un poco de holgura), sin pasar de 18. */
export function zoomParaSeparar(zoom, dmin) {
  return Math.min(18, zoom + Math.min(5, Math.log2(SEPARACION / Math.max(2, dmin)) + 0.4));
}

/**
 * Adónde va el mapa al pulsar un distintivo: el elemento y los que tenía
 * escondidos, encuadrados (sin acercarse más de lo que hace falta para
 * separar los dos más juntos). Si siguen chocando algunos, llevarán su propio
 * distintivo, y se puede volver a pulsar.
 */
export function camaraParaCercanos(map, centro, otros, dmin, relleno = { top: 80, bottom: 150, left: 80, right: 80 }) {
  const puntos = [centro, ...otros];
  const xs = puntos.map(q => q[0]), ys = puntos.map(q => q[1]);
  const zoom = map.getZoom();
  const maximo = zoomParaSeparar(zoom, dmin);
  const camara = otros.length ? map.cameraForBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: relleno, maxZoom: maximo }) : null;
  // Pulsar siempre acerca algo, aunque los escondidos estén tan repartidos que ya caben en la pantalla.
  if (!camara || camara.zoom < zoom + 1) return { center: centro, zoom: Math.min(maximo, zoom + 1.5) };
  return camara;
}

/** El distintivo: un círculo oscuro con borde blanco (la cifra va encima, en la capa de texto). */
export function imagenDistintivo(pixelRatio = 2) {
  const lado = 20 * pixelRatio;
  const lienzo = document.createElement('canvas');
  lienzo.width = lienzo.height = lado;
  const g = lienzo.getContext('2d');
  g.beginPath();
  g.arc(lado / 2, lado / 2, lado / 2 - 1.6 * pixelRatio, 0, 2 * Math.PI);
  g.fillStyle = '#5b4632';
  g.fill();
  g.lineWidth = 1.6 * pixelRatio;
  g.strokeStyle = '#fbf7ee';
  g.stroke();
  return { datos: g.getImageData(0, 0, lado, lado), pixelRatio };
}
