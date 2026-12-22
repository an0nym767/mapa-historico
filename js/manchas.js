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
 *
 * Una mancha muy difusa (desde UMBRAL_RESALTE km) seleccionada o resaltada no
 * se marca con la línea discontinua de las áreas, que iría por un borde que no
 * se ve: la mancha se intensifica y su franja de transición se marca con un
 * halo igual de desenfocado, del color de la selección.
 *
 * De cerca, una mancha mucho más grande que la pantalla ya no dice nada en su
 * interior: solo tiñe todo el mapa. Desde que mide unas dos pantallas (según
 * su tamaño: un imperio antes que una comarca), su interior se va apagando y
 * queda una franja suave por dentro de su borde, para que se vea dónde acaba.
 * La franja mide siempre más o menos lo mismo en la pantalla: cuanto más cerca,
 * menos terreno cubre, y lejos del borde no queda color por muy difusa que sea
 * la mancha. Son teselas que se pintan aquí cuando MapLibre las pide (con el
 * protocolo «mancha»), cada zoom con las suyas. Seleccionada, se ve entera.
 * Un área con soloSel (solo-seleccion.js) solo se ve con su elemento
 * seleccionado o resaltada desde un enlace.
 */

import { latDe, mercX, mercY } from './rejilla.js';
import { desenfocarCapa } from './suaves.js';
import { opacidadEn } from './tiempo.js';

/** Difuminado de «difusa = si», en km. */
export const DIFUSA_MEDIA = 30;
/** Opacidad de la mancha donde está más concentrada (en su interior, lejos del borde). */
const OPACIDAD = 0.4;
/** Lado mayor de la imagen, en píxeles: de sobra para algo que está desenfocado. */
const LADO = 1024;
/** Desde este difuminado (km), la selección se marca con un halo y no con la línea discontinua. */
export const UMBRAL_RESALTE = 15;
/** Una mancha seleccionada se ve así de más intensa (sin pasar de OPACIDAD_MAXIMA). */
const REFUERZO = 1.8;
const OPACIDAD_MAXIMA = 0.75;
/** Opacidad del halo de la selección y su color (el de la selección en el mapa). */
const OPACIDAD_HALO = 0.45;
const COLOR_HALO = '#b5402a';
/**
 * De cerca: una mancha llena la pantalla (de unos PANTALLA píxeles) en un
 * zoom; desde ACERCA_DESDE niveles más (dos pantallas), su interior se apaga
 * hasta desaparecer en ACERCA_HASTA (unas seis), mientras se enciende su
 * franja junto al borde: de ANCHO_FRANJA veces su difuminado y, como mucho,
 * de PIXELES_FRANJA en la pantalla.
 */
const PANTALLA = 1000;
const ACERCA_DESDE = 1;
const ACERCA_HASTA = 2.5;
const OPACIDAD_FRANJA = 0.45;
const ANCHO_FRANJA = 1.2;
const PIXELES_FRANJA = 80;
const PROTOCOLO = 'mancha';
/** Las teselas de la franja: píxeles de cada una y lo que mide su lado en la pantalla. */
const TESELA = 256, LADO_TESELA = 512;

const RAD = Math.PI / 180;
const mercator = lat => Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2));

/** «difusa» de un área → km de difuminado, o 0 si no es difusa. */
export function kmDifusa(valor) {
  if (valor === 'si' || valor === true) return DIFUSA_MEDIA;
  const km = Number(String(valor ?? '').replace(',', '.'));
  return Number.isFinite(km) && km > 0 ? Math.min(km, 500) : 0;
}

/** La caja [oeste, sur, este, norte] de las coordenadas exteriores de unos polígonos. */
function cajaDe(poligonos) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const pol of poligonos) for (const [x, y] of pol[0]) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return [x0, y0, x1, y1];
}

/**
 * La imagen desenfocada de una forma: {url, coordenadas} para una fuente de
 * tipo 'image' de MapLibre, o null si la forma cruza el antimeridiano.
 * `modo`: 'relleno' (la mancha) o 'halo' (el contorno: el halo de la
 * selección).
 */
export function imagenMancha(geometria, color, km, modo = 'relleno') {
  const poligonos = geometria.type === 'Polygon' ? [geometria.coordinates] : geometria.type === 'MultiPolygon' ? geometria.coordinates : [];
  if (!poligonos.length) return null;
  let [x0, y0, x1, y1] = cajaDe(poligonos);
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
  const trazar = g => {
    g.beginPath();
    for (const pol of poligonos) {
      for (const anillo of pol) {
        anillo.forEach(([lon, lat], i) => {
          const x = (lon - x0) / (x1 - x0) * w, y = (mercator(y1) - mercator(lat)) / alto * h;
          if (i) g.lineTo(x, y); else g.moveTo(x, y);
        });
        g.closePath();
      }
    }
  };
  // El halo, una franja algo más estrecha que el difuminado a lo largo del contorno, y algo menos desenfocada.
  ctx.filter = `blur(${((modo === 'halo' ? 0.5 : 1) * km / kmPorPixel).toFixed(2)}px)`;
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.8 * km / kmPorPixel;
  ctx.lineJoin = 'round';
  trazar(ctx);
  if (modo === 'halo') ctx.stroke(); else ctx.fill('evenodd');
  return { url: canvas.toDataURL('image/png'), coordenadas: [[x0, y1], [x1, y1], [x1, y0], [x0, y0]] };
}

/**
 * Una tesela de la franja de una mancha: por dentro de su borde, dos trazos,
 * uno estrecho y otro ancho y más tenue, recortados por la propia forma y
 * desenfocados. Así es más intensa en el borde y se apaga hacia dentro, como
 * los bordes teñidos de los atlas. Devuelve sus píxeles (un ImageData), o null
 * si ahí no hay nada.
 * @param {{poligonos: number[][][][], color: string, km: number}} mancha  los polígonos, en Mercator (el mundo de 0 a 1)
 */
export function teselaFranja({ poligonos, color, km }, z, x, y) {
  const n = 2 ** z, escala = TESELA / LADO_TESELA;
  const kmPorPixel = 40075.017 * Math.cos(latDe((y + 0.5) / n) * RAD) / (LADO_TESELA * n);
  const ancho = Math.min(ANCHO_FRANJA * km / kmPorPixel, PIXELES_FRANJA) * escala;
  const suave = 0.28 * ancho;
  const margen = Math.ceil(ancho + 3 * suave);
  // Un borde que no pasa por la tesela ni por su margen no la pinta: casi todas las del interior de una mancha grande.
  const m = margen / TESELA;
  const pasa = ([ax, ay], [bx, by]) => Math.max(ax, bx) * n >= x - m && Math.min(ax, bx) * n <= x + 1 + m && Math.max(ay, by) * n >= y - m && Math.min(ay, by) * n <= y + 1 + m;
  if (!poligonos.some(p => p.some(anillo => anillo.some((b, i) => i && pasa(anillo[i - 1], b))))) return null;

  const lado = TESELA + 2 * margen;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = lado;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (const poligono of poligonos) {
    for (const anillo of poligono) {
      anillo.forEach(([a, b], i) => ctx[i ? 'lineTo' : 'moveTo']((a * n - x) * TESELA + margen, (b * n - y) * TESELA + margen));
      ctx.closePath();
    }
  }
  for (const [parte, alfa] of [[1, 0.45], [0.5, 1]]) {
    ctx.globalAlpha = alfa;
    ctx.lineWidth = 2 * ancho * parte;
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fill('evenodd');
  const { data } = ctx.getImageData(0, 0, lado, lado);
  const alfa = new Uint16Array(lado * lado);
  for (let i = 0; i < alfa.length; i++) alfa[i] = data[4 * i + 3] * 256;
  const capa = desenfocarCapa(alfa, lado, lado, suave);
  const imagen = new ImageData(TESELA, TESELA);
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  for (let j = 0; j < TESELA; j++) {
    for (let i = 0; i < TESELA; i++) {
      const k = 4 * (j * TESELA + i);
      imagen.data[k] = r; imagen.data[k + 1] = g; imagen.data[k + 2] = b;
      imagen.data[k + 3] = Math.round(capa[(j + margen) * lado + i + margen] / 256);
    }
  }
  return imagen;
}

/**
 * Los zooms entre los que el interior de una mancha se apaga al acercarse: el
 * zoom en que su forma llena una pantalla, más ACERCA_DESDE y ACERCA_HASTA.
 */
function zoomsDeCerca(poligonos) {
  const [x0, y0, x1, y1] = cajaDe(poligonos);
  // Lo que mide en píxeles en el zoom 0 (el mundo, 512 píxeles de ancho, en la proyección de Mercator).
  const ancho = (x1 - x0) / 360 * 512;
  const alto = (mercator(Math.min(84, y1)) - mercator(Math.max(-84, y0))) / (2 * Math.PI) * 512;
  const lleno = Math.log2(PANTALLA / Math.max(1e-6, ancho, alto));
  return [lleno + ACERCA_DESDE, lleno + ACERCA_HASTA];
}

/** El fundido de una geometría con fechas propias (factorGeometria de tiempo.js). */
function factorGeometria(t, p) {
  const fundido = Math.max(1e-9, p.gFundido);
  const limitar = x => Math.max(0, Math.min(1, x));
  return limitar((t - (p.gDesde - p.gFundido / 2)) / fundido) * limitar((p.gHasta + p.gFundido / 2 - t) / fundido);
}

export class Manchas {
  /**
   * @param maplibregl  la biblioteca (para el protocolo de las teselas de la franja)
   * @param map  el mapa de MapLibre
   */
  constructor(maplibregl, map) {
    this.map = map;
    this.version = 0; // cambia con los datos: en la dirección de las teselas, para que MapLibre no use las de antes
    maplibregl.addProtocol(PROTOCOLO, async ({ url }) => {
      const [version, i, z, x, y] = url.split('/').slice(-5).map(Number);
      await new Promise(resolve => setTimeout(resolve, 0)); // de una en una, sin parar el mapa
      const mancha = version === this.version ? this.manchas[i] : null;
      const imagen = mancha && teselaFranja(mancha.trazo, z, x, y);
      return { data: await createImageBitmap(imagen || new ImageData(TESELA, TESELA)) };
    });
    this.manchas = []; // {capa, fuente, props, geometria, estado, halo, franja, cerca: [z1, z2], caja}
    this.resaltadas = { elemento: '', forma: '' }; // elemento seleccionado y forma resaltada desde un enlace
    map.on('zoomend', () => this.ponerFranjas());
    map.on('moveend', () => this.ponerFranjas());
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
    this.version++;
    features.forEach((f, i) => {
      if (f.properties.forma !== 'difusa' || f.geometry.type === 'Point') return;
      const imagen = imagenMancha(f.geometry, f.properties.color, f.properties.difusa);
      if (!imagen) return;
      const fuente = `mancha-${i}`, capa = `mancha-${i}`;
      this.map.addSource(fuente, { type: 'image', url: imagen.url, coordinates: imagen.coordenadas });
      this.map.addLayer({ id: capa, type: 'raster', source: fuente, paint: { 'raster-opacity': 0, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } },
        f.properties.mar ? antesDe.mar : antesDe.tierra);
      const poligonos = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      this.manchas.push({
        capa, fuente, props: f.properties, geometria: f.geometry, estado: '', halo: null, franja: null, presencia: 0,
        antesDe: f.properties.mar ? antesDe.mar : antesDe.tierra, cerca: zoomsDeCerca(poligonos), caja: cajaDe(poligonos),
        trazo: { poligonos: poligonos.map(p => p.map(anillo => anillo.map(([lon, lat]) => [mercX(lon), mercY(lat)]))), color: f.properties.color, km: f.properties.difusa },
      });
      f.properties.imagen = true;
    });
    this.ponerHalos();
  }

  /**
   * Otra elección de «Su área, solo al seleccionarlo» (features de
   * geojsonGeometrias rehechas): pasa su soloSel a las manchas y marca, como
   * poner(), las que tienen imagen.
   */
  cambiarSoloSeleccion(features) {
    const porId = new Map(this.manchas.map(m => [m.props.id, m]));
    for (const f of features) {
      const mancha = porId.get(f.properties.id);
      if (!mancha) continue;
      f.properties.imagen = true;
      mancha.props.soloSel = f.properties.soloSel;
      mancha.estado = '';
    }
    if (this.ultimo) this.actualizar(...this.ultimo);
  }

  quitar() {
    for (const mancha of this.manchas) {
      this.quitarHalo(mancha);
      this.quitarCapa(mancha.franja);
      if (this.map.getLayer(mancha.capa)) this.map.removeLayer(mancha.capa);
      if (this.map.getSource(mancha.fuente)) this.map.removeSource(mancha.fuente);
    }
    this.manchas = [];
  }

  /**
   * Marca las manchas del elemento seleccionado (tipo 'elemento') o la forma
   * resaltada desde un enlace (tipo 'forma'); '' no marca ninguna.
   */
  resaltar(tipo, id) {
    this.resaltadas[tipo] = id || '';
    this.ponerHalos();
  }

  /** ¿Es del elemento seleccionado, o la forma resaltada desde un enlace? Entonces se ve entera, también de cerca. */
  marcada(mancha) {
    const p = mancha.props;
    return Boolean((this.resaltadas.elemento && p.elemento === this.resaltadas.elemento) || (this.resaltadas.forma && p.id === this.resaltadas.forma));
  }

  /** ¿Se marca esta mancha con el halo? Solo las muy difusas. */
  resaltada(mancha) {
    return mancha.props.difusa >= UMBRAL_RESALTE && this.marcada(mancha);
  }

  /** Pone el halo a las manchas marcadas y lo quita de las demás. */
  ponerHalos() {
    for (const [i, mancha] of this.manchas.entries()) {
      const marcar = this.resaltada(mancha);
      if (!marcar) { this.quitarHalo(mancha); continue; }
      if (!mancha.halo) {
        const imagen = imagenMancha(mancha.geometria, COLOR_HALO, mancha.props.difusa, 'halo');
        if (!imagen) continue;
        const id = `mancha-halo-${i}`;
        this.map.addSource(id, { type: 'image', url: imagen.url, coordinates: imagen.coordenadas });
        this.map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': 0, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, mancha.antesDe);
        mancha.halo = id;
      }
    }
    // Las opacidades cambian (más intensas las marcadas, y enteras también de cerca): se vuelven a calcular.
    for (const mancha of this.manchas) mancha.estado = '';
    if (this.ultimo) this.actualizar(...this.ultimo);
  }

  quitarHalo(mancha) {
    this.quitarCapa(mancha.halo);
    mancha.halo = null;
  }

  quitarCapa(id) {
    if (!id) return;
    if (this.map.getLayer(id)) this.map.removeLayer(id);
    if (this.map.getSource(id)) this.map.removeSource(id);
  }

  /**
   * Pone la franja de cerca de las manchas que la necesitan ya: las que se ven
   * en este año, caen en pantalla y están cerca de empezar a apagarse.
   */
  ponerFranjas() {
    if (!this.manchas.length) return;
    const zoom = this.map.getZoom();
    const vista = this.map.getBounds();
    const [oeste, sur, este, norte] = [vista.getWest(), vista.getSouth(), vista.getEast(), vista.getNorth()];
    let nuevas = 0;
    for (const [i, mancha] of this.manchas.entries()) {
      if (mancha.franja || mancha.presencia <= 0 || zoom < mancha.cerca[0] - 0.5) continue;
      const [x0, y0, x1, y1] = mancha.caja;
      if (x1 < oeste || x0 > este || y1 < sur || y0 > norte) continue;
      const id = `mancha-franja-${i}`;
      const fuera = 3 * mancha.props.difusa / 111; // el difuminado, por fuera de la forma
      this.map.addSource(id, {
        type: 'raster', tiles: [`${PROTOCOLO}://${this.version}/${i}/{z}/{x}/{y}`], tileSize: LADO_TESELA, minzoom: Math.max(0, Math.floor(mancha.cerca[0]) - 1), maxzoom: 18,
        bounds: [Math.max(-180, x0 - 2 * fuera), Math.max(-85, y0 - fuera), Math.min(180, x1 + 2 * fuera), Math.min(85, y1 + fuera)],
      });
      this.map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': 0, 'raster-fade-duration': 150, 'raster-resampling': 'linear' } }, mancha.antesDe);
      mancha.franja = id;
      mancha.estado = '';
      nuevas++;
    }
    if (nuevas && this.ultimo) this.actualizar(...this.ultimo);
  }

  /**
   * La opacidad de cada mancha (y de su halo y su franja, si los tiene) en el
   * año t (con el margen del deslizador): según el año, una expresión del zoom
   * (de cerca, el interior se apaga y la franja se enciende), salvo si está
   * marcada, que se ve entera.
   */
  actualizar(t, margen) {
    this.ultimo = [t, margen];
    let faltanFranjas = false;
    for (const mancha of this.manchas) {
      const p = mancha.props;
      const marcada = this.marcada(mancha);
      let presencia = opacidadEn(t, { vDesde: p.vDesde, nInicio: p.nInicio, nFin: p.nFin, vHasta: p.vHasta }, margen) * factorGeometria(t, p);
      if (p.soloSel && !marcada) presencia = 0;
      const opacidad = mancha.halo ? Math.min(OPACIDAD_MAXIMA, OPACIDAD * REFUERZO) * presencia : OPACIDAD * presencia;
      const estado = `${opacidad.toFixed(3)}|${marcada}|${Boolean(mancha.franja)}`;
      mancha.presencia = presencia;
      if (!mancha.franja && presencia > 0 && !marcada) faltanFranjas = true;
      if (estado === mancha.estado) continue;
      mancha.estado = estado;
      const [z1, z2] = mancha.cerca;
      this.map.setPaintProperty(mancha.capa, 'raster-opacity', marcada ? opacidad : ['interpolate', ['linear'], ['zoom'], z1, opacidad, z2, 0]);
      this.map.setLayoutProperty(mancha.capa, 'visibility', opacidad > 0 ? 'visible' : 'none');
      if (mancha.franja) {
        const franja = OPACIDAD_FRANJA * presencia;
        this.map.setPaintProperty(mancha.franja, 'raster-opacity', ['interpolate', ['linear'], ['zoom'], z1, 0, z2, franja]);
        this.map.setLayoutProperty(mancha.franja, 'visibility', franja > 0 && !marcada ? 'visible' : 'none');
      }
      if (mancha.halo) {
        this.map.setPaintProperty(mancha.halo, 'raster-opacity', OPACIDAD_HALO * presencia);
        this.map.setLayoutProperty(mancha.halo, 'visibility', presencia > 0 ? 'visible' : 'none');
      }
    }
    if (faltanFranjas) this.ponerFranjas();
  }
}
