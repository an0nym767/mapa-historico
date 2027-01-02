/**
 * Dónde van las etiquetas de las formas pequeñas: una tumba, un edificio, las
 * casas de un barrio.
 *
 * La de una forma grande (una mancha, un estado) va siempre en su punto más
 * ancho; si no cabe, se sale un poco, y se entiende igual. Pero una tumba mide
 * de lejos menos que su nombre, que la taparía. La etiqueta de una forma pequeña
 * va dentro si cabe y, si no, fuera y pegada a ella: debajo; si ahí choca con un
 * icono, un nombre u otra etiqueta, encima, a la derecha o a la izquierda. Si
 * puede ser, donde no tape la forma de al lado, que parecería la suya.
 *
 * El sitio se busca cuando el mapa se queda quieto ('idle'), porque qué
 * símbolos hay alrededor lo dice MapLibre. Fuera, la etiqueta se ata al borde de
 * la forma, así que al acercarse o alejarse sigue pegada a él. Si no hay ningún
 * sitio libre se queda debajo, y MapLibre, que coloca antes los iconos y los
 * nombres, no la dibuja. Y mientras la forma misma no se distingue, su etiqueta
 * tampoco sale: «casas» encima de medio Egipto no dice nada.
 */

import { puntoParaNombre } from './fronteras.js';
import { cajaDe, poligonosDe, puntoEnPoligonos } from './recorte.js';
import { mercX, mercY } from './rejilla.js';

/** Las formas de menos de estos km de lado son pequeñas. */
const PEQUENA_KM = 5;
/** Lo que tiene que medir en la pantalla (en píxeles) una forma pequeña para que salga su etiqueta. */
const SE_DISTINGUE = 12;
/** Cómo se escriben (los mismos valores van en la capa: ver mapa.js): el tamaño y, en emes, el ancho máximo, la separación entre letras y entre líneas. */
export const LETRA = { tamano: 12, ancho: 9, separacion: 0.12, linea: 1.2 };
/** Lo que se separa del borde de la forma, en emes. */
export const HUECO = 0.35;
/** Los sitios de fuera, por orden de preferencia: qué lado de la etiqueta toca la forma (el `text-anchor` de MapLibre). */
const FUERA = ['top', 'bottom', 'left', 'right'];

/** La caja [oeste, sur, este, norte] de una forma entera, con todas sus piezas. */
const cajaEntera = poligonos => cajaDe(poligonos.map(([borde]) => borde));

/** Si una forma es pequeña: su etiqueta se coloca aquí. Cuenta entera, con todas sus piezas. */
export function esPequena(geometria) {
  const poligonos = poligonosDe(geometria);
  if (!poligonos.length) return false;
  const [x0, y0, x1, y1] = cajaEntera(poligonos);
  return Math.max((x1 - x0) * Math.cos(((y0 + y1) / 2) * Math.PI / 180), y1 - y0) * 111.32 < PEQUENA_KM;
}

/** El sitio de una etiqueta mientras no se sabe qué hay alrededor: debajo de la forma, en el centro. */
export function sitioInicial(geometria) {
  const [x0, y0, x1] = cajaEntera(poligonosDe(geometria));
  return { ancla: 'top', punto: [(x0 + x1) / 2, y0] };
}

const seTocan = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/** Si un rectángulo pisa un anillo (los dos, en píxeles): un vértice de uno cae dentro del otro, o un punto de sus lados o de su centro. */
function pisa([x0, y0, x1, y1], anillo) {
  if (!seTocan([x0, y0, x1, y1], cajaDe([anillo]))) return false;
  if (anillo.some(([x, y]) => x > x0 && x < x1 && y > y0 && y < y1)) return true;
  for (let i = 0; i <= 8; i++) {
    for (let j = 0; j <= 2; j++) if (puntoEnPoligonos(x0 + ((x1 - x0) * i) / 8, y0 + ((y1 - y0) * j) / 2, [[anillo]])) return true;
  }
  return false;
}

export class Etiquetas {
  /**
   * @param map  el mapa de MapLibre
   * @param {{fuente: string, capa: string, vecinas: string[]}} donde  la fuente y la capa de las etiquetas, y las capas con
   *   las que no deben chocar
   */
  constructor(map, { fuente, capa, vecinas }) {
    Object.assign(this, { map, fuente, capa, vecinas });
    this.suyas = new Map();  // clave del rasgo de la etiqueta → {poligonos, area, centro, texto, ve}
    this.puestas = new Map(); // clave → {ancla, punto}: dónde están ahora
    this.anchos = new Map(); // palabra → lo que mide
  }

  /**
   * Los rasgos de la fuente, antes de ponerlos en el mapa: apunta las etiquetas
   * de las formas pequeñas (`pequena`: su forma) y las deja donde estaban.
   * `texto(properties)`: lo que dice una etiqueta en el idioma de ahora.
   */
  preparar(features, texto) {
    this.texto = texto;
    const antes = this.puestas;
    this.suyas = new Map();
    this.puestas = new Map();
    for (const f of features) {
      if (!f.pequena) continue;
      const { clave } = f.properties, poligonos = poligonosDe(f.pequena), caja = cajaEntera(poligonos), [x0, y0, x1, y1] = caja;
      // Dentro: en el punto más lejos del borde o, si son varias piezas, en el centro de todas.
      const centro = poligonos.length > 1 ? [(x0 + x1) / 2, (y0 + y1) / 2] : puntoParaNombre(f.pequena).coordenadas;
      this.suyas.set(clave, { poligonos, caja, area: (x1 - x0) * (y1 - y0), centro, properties: f.properties });
      const sitio = antes.get(clave) || sitioInicial(f.pequena);
      this.puestas.set(clave, sitio);
      const lado = 512 * Math.max(1e-9, mercX(x1) - mercX(x0), mercY(y0) - mercY(y1)); // en píxeles, en el zoom 0
      // orden: las de las grandes (0), antes; después, de mayor a menor. zoom_min: desde el que se distingue (lo mira el filtro de la capa).
      Object.assign(f.properties, { ancla: sitio.ancla, orden: 1 - (x1 - x0) * (y1 - y0), zoom_min: Math.log2(SE_DISTINGUE / lado) });
      f.geometry = { type: 'Point', coordinates: sitio.punto };
      delete f.pequena;
    }
  }

  /** Lo que mide una palabra en píxeles. */
  ancho(palabra) {
    if (!this.anchos.has(palabra)) {
      this.lienzo ??= Object.assign(document.createElement('canvas').getContext('2d'), { font: `italic ${LETRA.tamano}px "Noto Sans", sans-serif` });
      this.anchos.set(palabra, this.lienzo.measureText(palabra).width + palabra.length * LETRA.separacion * LETRA.tamano);
    }
    return this.anchos.get(palabra);
  }

  /** Lo que ocupa una etiqueta, [ancho, alto] en píxeles, partida en líneas como lo hace MapLibre. */
  medida(texto) {
    const maximo = LETRA.ancho * LETRA.tamano;
    let lineas = 1, linea = 0, ancho = 0;
    for (const palabra of texto.toLocaleUpperCase().split(/\s+/)) {
      const suyo = this.ancho(palabra), espacio = linea ? this.ancho(' ') : 0;
      if (linea && linea + espacio + suyo > maximo) { lineas++; linea = suyo; } else linea += espacio + suyo;
      ancho = Math.max(ancho, linea);
    }
    return [ancho, lineas * LETRA.linea * LETRA.tamano];
  }

  /**
   * Busca el sitio de cada etiqueta que se ve, de la forma mayor a la menor, y
   * mueve las que cambian. `ve(properties)`: si su forma se ve en este año.
   */
  colocar(ve) {
    const { map } = this, lienzo = map.getCanvas(), pantalla = [0, 0, lienzo.clientWidth, lienzo.clientHeight];
    const vecinas = this.vecinas.filter(capa => map.getLayer(capa));
    const cambian = [], ocupado = [];
    const limites = map.getBounds(), [o, s, e, n] = [limites.getWest(), limites.getSouth(), limites.getEast(), limites.getNorth()];
    const aLaVista = [...this.suyas].filter(([, { caja, properties }]) => caja[0] < e && caja[2] > o && caja[1] < n && caja[3] > s && ve(properties));
    // Las formas en la pantalla. Lo que queda al sur de la vista se lleva a su borde: con el mapa inclinado puede estar detrás
    // de la cámara, y MapLibre lo pondría en el sitio de otra cosa.
    const anillosDe = new Map(aLaVista.map(([clave, { poligonos }]) => [clave, poligonos.map(([borde]) => borde.map(([lon, lat]) => { const { x, y } = map.project([lon, Math.max(lat, s)]); return [x, y]; }))]));
    const tapaOtra = (clave, caja) => [...anillosDe].some(([otra, anillos]) => otra !== clave && anillos.some(anillo => pisa(caja, anillo)));
    for (const [clave, { poligonos, centro, properties }] of aLaVista.sort(([, a], [, b]) => b.area - a.area)) {
      const texto = this.texto(properties);
      if (!texto) continue;
      const [ancho, alto] = this.medida(texto), hueco = HUECO * LETRA.tamano;
      const anillos = anillosDe.get(clave), [x0, y0, x1, y1] = cajaDe(anillos);
      if (Math.max(x1 - x0, y1 - y0) < SE_DISTINGUE) continue; // aún no sale
      const medio = [(x0 + x1) / 2, (y0 + y1) / 2];
      const sitios = [];
      if (this.cabe(map.project(centro), ancho, alto, poligonos, anillos, [x0, y0, x1, y1])) {
        const { x, y } = map.project(centro);
        sitios.push({ ancla: 'center', caja: [x - ancho / 2, y - alto / 2, x + ancho / 2, y + alto / 2], punto: centro });
      }
      const cajas = {
        top: [medio[0] - ancho / 2, y1 + hueco, medio[0] + ancho / 2, y1 + hueco + alto], bottom: [medio[0] - ancho / 2, y0 - hueco - alto, medio[0] + ancho / 2, y0 - hueco],
        left: [x1 + hueco, medio[1] - alto / 2, x1 + hueco + ancho, medio[1] + alto / 2], right: [x0 - hueco - ancho, medio[1] - alto / 2, x0 - hueco, medio[1] + alto / 2],
      };
      const bordes = { top: [medio[0], y1], bottom: [medio[0], y0], left: [x1, medio[1]], right: [x0, medio[1]] };
      for (const ancla of FUERA) sitios.push({ ancla, caja: cajas[ancla], punto: map.unproject(bordes[ancla]).toArray() });
      // Casi siempre no hay nada alrededor: se mira una vez para todos los sitios y, si hay algo, uno a uno.
      const posibles = sitios.filter(({ caja }) => seTocan(caja, pantalla) && !ocupado.some(otra => seTocan(caja, otra)));
      const hayAlgo = posibles.length > 0 && this.choca(cajaDe(posibles.map(({ caja: [a, b, c, d] }) => [[a, b], [c, d]])), vecinas);
      const libres = posibles.filter(({ caja }) => !hayAlgo || !this.choca(caja, vecinas));
      const libre = libres.find(({ ancla, caja }) => ancla === 'center' || !tapaOtra(clave, caja)) || libres[0];
      if (libre) ocupado.push(libre.caja);
      const sitio = libre || sitios[0]; // si no hay ninguno libre: dentro, si cabe; si no, debajo
      const antes = this.puestas.get(clave);
      if (antes.ancla === sitio.ancla && Math.hypot(antes.punto[0] - sitio.punto[0], antes.punto[1] - sitio.punto[1]) < 1e-7) continue;
      const punto = sitio.punto.map(v => Math.round(v * 1e8) / 1e8);
      this.puestas.set(clave, { ancla: sitio.ancla, punto });
      cambian.push({ id: clave, newGeometry: { type: 'Point', coordinates: punto }, addOrUpdateProperties: [{ key: 'ancla', value: sitio.ancla }] });
    }
    if (cambian.length) map.getSource(this.fuente)?.updateData({ update: cambian });
  }

  /**
   * Si una etiqueta cabe dentro de su forma: en una de varias piezas, en lo que
   * ocupan todas; en una sola, sin salirse del borde ni pasar por un agujero.
   */
  cabe({ x, y }, ancho, alto, poligonos, anillos, caja) {
    const suya = [x - ancho / 2, y - alto / 2, x + ancho / 2, y + alto / 2];
    if (suya[0] < caja[0] || suya[1] < caja[1] || suya[2] > caja[2] || suya[3] > caja[3]) return false;
    if (poligonos.length > 1) return true;
    const orilla = [];
    for (let i = 0; i <= 8; i++) orilla.push([suya[0] + (ancho * i) / 8, suya[1]], [suya[0] + (ancho * i) / 8, suya[3]]);
    for (let i = 1; i < 4; i++) orilla.push([suya[0], suya[1] + (alto * i) / 4], [suya[2], suya[1] + (alto * i) / 4]);
    return orilla.every(p => { const { lng, lat } = this.map.unproject(p); return puntoEnPoligonos(lng, lat, poligonos); })
      && !anillos.some(anillo => anillo.some(([px, py]) => px > suya[0] && px < suya[2] && py > suya[1] && py < suya[3]));
  }

  /** Si en esa caja de la pantalla ya hay un icono, un nombre u otra etiqueta (las que coloca esta clase no cuentan: se miran aparte). */
  choca([x0, y0, x1, y1], vecinas) {
    return this.map.queryRenderedFeatures([[x0, y0], [x1, y1]], { layers: vecinas }).some(f => f.layer.id !== this.capa || !this.suyas.has(f.properties.clave));
  }
}
