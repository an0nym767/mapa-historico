/**
 * Manchas difusas: las áreas de los elementos con «difusa» (un imperio sin
 * fronteras claras, una zona de influencia) se dibujan como una imagen
 * desenfocada, no como un polígono con borde.
 *
 * Para cada área se pinta su silueta (siluetas.js), desenfocada tanto como
 * pida (en km: «difusa = si» son 30; «difusa = 80», 80), y se pone en el mapa
 * como una imagen georreferenciada, debajo del
 * mar si es de tierra (así el mar la recorta por la costa) o encima si es
 * también de mar. El polígono sigue en su capa, invisible, para poder
 * pulsarlo, resaltarlo y escribir su nombre. La opacidad de la imagen se
 * pone aquí, con las mismas fórmulas que la de las demás áreas (tiempo.js),
 * porque las capas de imagen no llevan rasgos.
 *
 * Las áreas que cruzan el antimeridiano (180°) se quedan como antes (relleno
 * suave y borde difuminado): una imagen no puede dar la vuelta al mundo.
 *
 * Con su elemento seleccionado, una mancha se ve algo más intensa. Las que
 * nombra la página que se lee y la del enlace por el que se pasa o que se
 * pulsa, más todavía y con su borde señalado (los mismos tres niveles que las
 * demás áreas, ver mapa.js). En una muy difusa (desde UMBRAL_RESALTE km) una
 * línea iría por un borde que no se ve: lo que se marca es su franja de
 * transición, con un halo igual de desenfocado, del color de la selección.
 *
 * De cerca, una mancha mucho más grande que la pantalla ya no dice nada en su
 * interior: solo tiñe todo el mapa. Desde que mide unas dos pantallas (según
 * su tamaño: un imperio antes que una comarca), su interior se va apagando y
 * queda una franja suave por dentro de su borde, para que se vea dónde acaba.
 * La franja mide siempre más o menos lo mismo en la pantalla: cuanto más cerca,
 * menos terreno cubre, y lejos del borde no queda color por muy difusa que sea
 * la mancha. Son teselas que se pintan en otro hilo cuando MapLibre las pide
 * (con el protocolo «mancha»), cada zoom con las suyas. Seleccionada o
 * señalada, se ve entera.
 * Un área con soloSel (solo-seleccion.js) solo se ve con su elemento
 * seleccionado o resaltada desde un enlace.
 */

import { mercX, mercY } from './rejilla.js';
import { hiloDeSiluetas, LADO_TESELA, pintarSilueta, sePuede } from './siluetas.js';
import { factorEn, opacidadEn } from './tiempo.js';

/** Difuminado de «difusa = si», en km. */
export const DIFUSA_MEDIA = 30;
/** Opacidad de la mancha donde está más concentrada (en su interior, lejos del borde). */
const OPACIDAD = 0.4;
/** Desde este difuminado (km), el borde de una mancha se señala con un halo y no con una línea. */
export const UMBRAL_RESALTE = 15;
/** Cuánto se señala una mancha: nada, con su elemento seleccionado, si la nombra la página o por un enlace del texto. */
const [NADA, ALUDIDA, MARCADA, ENLAZADA] = [0, 1, 2, 3];
/** Su opacidad y la del halo de su borde en cada nivel. */
const OPACIDADES = { [NADA]: OPACIDAD, [ALUDIDA]: 0.52, [MARCADA]: 0.68, [ENLAZADA]: 0.76 };
const OPACIDADES_HALO = { [MARCADA]: 0.45, [ENLAZADA]: 0.95 };
/** El halo: su color (el de la selección en el mapa) y su anchura, a lo largo del borde, algo menos que el difuminado. */
const COLOR_HALO = '#b5402a';
const ANCHO_HALO = 0.8;
/**
 * De cerca: una mancha llena la pantalla (de unos PANTALLA píxeles) en un
 * zoom; desde ACERCA_DESDE niveles más (dos pantallas), su interior se apaga
 * hasta desaparecer en ACERCA_HASTA (unas seis), mientras se enciende su
 * franja junto al borde.
 */
const PANTALLA = 1000;
const ACERCA_DESDE = 1;
const ACERCA_HASTA = 2.5;
const OPACIDAD_FRANJA = 0.45;
const PROTOCOLO = 'mancha';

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

/** La silueta de una forma como la quiere una fuente «image» de MapLibre: son imágenes pequeñas y van dentro de la propia dirección. */
function imagenMancha(...datos) {
  const { lienzo, coordenadas } = pintarSilueta(...datos);
  return { type: 'image', url: lienzo.toDataURL('image/png'), coordinates: coordenadas };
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

export class Manchas {
  /**
   * @param maplibregl  la biblioteca (para el protocolo de las teselas de la franja)
   * @param map  el mapa de MapLibre
   */
  constructor(maplibregl, map) {
    this.map = map;
    this.version = 0; // cambia con los datos: en la dirección de las teselas, para que MapLibre no use las de antes
    maplibregl.addProtocol(PROTOCOLO, async ({ url }, { signal }) => {
      const [version, ...franja] = url.split('/').slice(-5).map(Number);
      if (version !== this.version) return { data: await createImageBitmap(new ImageData(1, 1)) };
      return { data: (await hiloDeSiluetas().encolar({ franja }, signal)).tesela };
    });
    this.manchas = []; // {capa, fuente, props, geometria, estado, halo, franja, cerca: [z1, z2], caja}
    this.mandadas = 0; // la versión de las que tiene el otro hilo
    this.resaltadas = { elemento: '', forma: '', marcadas: [] }; // elemento seleccionado, forma señalada desde un enlace y las que nombra la página que se lee
    this.apartado = ''; // el elemento cuyas formas se están dibujando: aquí no se ven (ver Mapa.empezarDibujo)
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
      if (!sePuede(f.geometry, f.properties.difusa)) return;
      const fuente = `mancha-${i}`, capa = `mancha-${i}`;
      this.map.addSource(fuente, imagenMancha(f.geometry, f.properties.color, f.properties.difusa));
      this.map.addLayer({ id: capa, type: 'raster', source: fuente, paint: { 'raster-opacity': 0, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } },
        f.properties.mar ? antesDe.mar : antesDe.tierra);
      const poligonos = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      this.manchas.push({
        capa, fuente, props: f.properties, geometria: f.geometry, estado: '', halo: null, franja: null, presencia: 0,
        antesDe: f.properties.mar ? antesDe.mar : antesDe.tierra, cerca: zoomsDeCerca(poligonos), caja: cajaDe(poligonos), poligonos,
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
   * Señala las manchas del elemento seleccionado (tipo 'elemento') o la forma
   * de un enlace (tipo 'forma'); '' no señala ninguna. Con el tipo 'marcadas',
   * una lista: las que nombra la página, y mientras tanto ninguna otra.
   */
  resaltar(tipo, valor) {
    this.resaltadas[tipo] = valor;
    this.ponerHalos();
  }

  /** Quita de la vista las manchas de un elemento ('' las devuelve). */
  apartar(id) {
    this.apartado = id;
    for (const mancha of this.manchas) mancha.estado = '';
    if (this.ultimo) this.actualizar(...this.ultimo);
  }

  /** Cuánto se señala una mancha ahora. Si es algo, se ve entera, también de cerca. */
  nivel({ props: p }) {
    const { elemento, forma, marcadas } = this.resaltadas;
    if (forma && p.id === forma) return ENLAZADA;
    if (marcadas.length) return marcadas.includes(p.id) ? MARCADA : NADA;
    return elemento && p.elemento === elemento ? ALUDIDA : NADA;
  }

  /** Pone el halo a las manchas que lo piden (las muy difusas) y se lo quita a las demás cuando su elemento ya no está seleccionado. */
  ponerHalos() {
    for (const [i, mancha] of this.manchas.entries()) {
      const nivel = this.nivel(mancha);
      if (nivel === NADA) this.quitarHalo(mancha);
      if (!mancha.halo && nivel >= MARCADA && mancha.props.difusa >= UMBRAL_RESALTE) {
        const id = `mancha-halo-${i}`;
        this.map.addSource(id, imagenMancha(mancha.geometria, COLOR_HALO, mancha.props.difusa, ANCHO_HALO * mancha.props.difusa));
        this.map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': 0, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, mancha.antesDe);
        mancha.halo = id;
      }
    }
    // Las opacidades cambian (más intensas las señaladas, y enteras también de cerca): se vuelven a calcular.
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
      if (this.mandadas !== this.version) {
        this.mandadas = this.version;
        hiloDeSiluetas().mandar({ trazos: this.manchas.map(({ poligonos, props }) => ({
          poligonos: poligonos.map(p => p.map(anillo => anillo.map(([lon, lat]) => [mercX(lon), mercY(lat)]))), color: props.color, km: props.difusa,
        })) });
      }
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
   * señalada, que se ve entera.
   */
  actualizar(t, margen) {
    this.ultimo = [t, margen];
    let faltanFranjas = false;
    for (const mancha of this.manchas) {
      const p = mancha.props;
      const nivel = this.nivel(mancha);
      let presencia = opacidadEn(t, p, margen) * factorEn(t, p);
      if ((p.soloSel && nivel === NADA && p.elemento !== this.resaltadas.elemento) || (this.apartado && p.elemento === this.apartado)) presencia = 0;
      presencia = Math.round(presencia * 50) / 50; // en escalones que no se distinguen, como las demás áreas (relojes.js)
      const opacidad = OPACIDADES[nivel] * presencia;
      const estado = `${opacidad.toFixed(3)}|${nivel}|${Boolean(mancha.franja)}`;
      mancha.presencia = presencia;
      if (!mancha.franja && presencia > 0 && nivel === NADA) faltanFranjas = true;
      if (estado === mancha.estado) continue;
      mancha.estado = estado;
      const [z1, z2] = mancha.cerca;
      this.map.setPaintProperty(mancha.capa, 'raster-opacity', nivel !== NADA ? opacidad : ['interpolate', ['linear'], ['zoom'], z1, opacidad, z2, 0]);
      this.map.setLayoutProperty(mancha.capa, 'visibility', opacidad > 0 ? 'visible' : 'none');
      if (mancha.franja) {
        const franja = OPACIDAD_FRANJA * presencia;
        this.map.setPaintProperty(mancha.franja, 'raster-opacity', ['interpolate', ['linear'], ['zoom'], z1, 0, z2, franja]);
        this.map.setLayoutProperty(mancha.franja, 'visibility', franja > 0 && nivel === NADA ? 'visible' : 'none');
      }
      if (mancha.halo) {
        const halo = (OPACIDADES_HALO[nivel] || 0) * presencia;
        this.map.setPaintProperty(mancha.halo, 'raster-opacity', halo);
        this.map.setLayoutProperty(mancha.halo, 'visibility', halo > 0 ? 'visible' : 'none');
      }
    }
    if (faltanFranjas) this.ponerFranjas();
  }
}
