/**
 * El mapa: MapLibre GL JS con la capa base y los elementos.
 *
 * El estilo se construye aquí mismo (no se descarga de ningún servidor de
 * mapas): fondo, tierra, lagos, ríos y costa de Natural Earth, una retícula
 * de meridianos y paralelos, los nombres de lugares con fechas, y encima las
 * geometrías y los símbolos de los elementos. Lo que se ve en cada año lo
 * deciden los filtros de tiempo.js, que leen el año del reloj de su fuente
 * (relojes.js): al mover el deslizador solo se rehace lo que cambia en lo que
 * se ve (encuadre.js), y por tandas (tandas.js).
 */

import * as maplibregl from '../vendor/maplibre-gl/maplibre-gl.mjs';
import { FILTRO_VE, estadoInicial, factorEn, filtroBase, opacidadDelRasgo, opacidadEn, seVe, seVeForma } from './tiempo.js';
import { Relojes } from './relojes.js';
import { Encuadre, cambiaAlgo, cambiosDe } from './encuadre.js';
import { canalesDe, mezclar } from './colores.js';
import { contenidoDeLeyenda } from './leyenda.js';
import { Tandas } from './tandas.js';
import { recargasEnOrden } from './recargas.js';
import { geojsonElementos, geojsonGeometrias, geojsonLugares, geojsonRutas, geojsonGeografia, sustitucionesDe } from './modelo.js';
import { formatearDecimal, formatearRango, leerFecha } from './fechas.js';
import { PIXEL_RATIO } from './iconos.js';
import { PALETA, PASO_FRENTE_KM } from './fronteras.js';
import { ClienteFronteras } from './fronteras-cliente.js';
import { CapaTrama } from './trama-capa.js';
import { Ultimo } from './ultimo.js';
import { empezar as empezarCarga, terminar as terminarCarga, escuchar as escucharCarga, enCurso } from './ocupado.js';
import { Manchas, UMBRAL_RESALTE } from './manchas.js';
import { calcularCercanos, camaraParaCercanos, imagenDistintivo } from './cercanos.js';
import { Etiquetas, HUECO, LETRA } from './etiquetas.js';
import { Paisaje } from './paisaje.js';
import { Puntero } from './puntero.js';
import { Signos } from './signos-capa.js';
import { FIN_DEL_TERRENO, Terreno } from './terreno.js';
import { ZonasGeografia } from './zonas-geografia.js';
import { RelievePropio } from './relieve-propio.js';
import { Hielo } from './hielo.js';
import { Costas } from './costas.js';
import { PROTOCOLOS_DEL_MAR, direccionDelMar, leerMar } from './cortar-mar.js';
import { Escala } from './escala.js';
import { retocarShaders } from './precision.js';
import { Hallado, capasDebajo, capasEncima } from './hallado.js';
import { Aviso, Fallo } from './fallos.js';
import { aplazarMascaras } from './mascaras.js';
import { creditosEnLista } from './creditos.js';
import { Bruma, CIELO, INCLINACION_MAXIMA, contarConElSuelo, enPantalla, ponerFondo } from './horizonte.js';
import { latDe, mercX, mercY } from './rejilla.js';
import { ZOOM_REPETIDOS, areaKm2 } from './trozos.js';
import { conTecla } from './atajos.js';
import { Rios } from './rios.js';

// Fuentes del mapa con las fronteras de la capa base (las arma fronteras-cliente.js).
const FUENTES_FRONTERAS = ['fronteras', 'fronteras-lineas', 'fronteras-nombres'];
const VACIO = { type: 'FeatureCollection', features: [] };

/**
 * Zoom al que se va a un elemento sin áreas ni rutas al llegar por un enlace,
 * según su impacto (de 1 a 5): con el 5, la escala de un continente; con el 1,
 * la de una comarca.
 */
const zoomPorImpacto = impacto => 9 - 1.25 * (Math.min(5, Math.max(1, impacto)) - 1);

/**
 * La caja [[oeste, sur], [este, norte]] de las áreas y rutas de un elemento
 * que se ven en el año `anio` (las fechadas, en sus años), o null si no tiene.
 */
function cajaDeFormas(el, anio) {
  let oeste = 180, sur = 90, este = -180, norte = -90, hay = false;
  const recorrer = c => {
    if (typeof c[0] === 'number') {
      oeste = Math.min(oeste, c[0]); este = Math.max(este, c[0]); sur = Math.min(sur, c[1]); norte = Math.max(norte, c[1]);
      hay = true;
    } else c.forEach(recorrer);
  };
  for (const g of el.geometrias) {
    if (anio < g.desde || anio > g.hasta) continue;
    recorrer(g.feature.geometry.coordinates);
  }
  // Más ancha que medio mundo (cruza el antimeridiano o casi): mejor el punto.
  return hay && este - oeste < 180 ? [[oeste, sur], [este, norte]] : null;
}

const PRIMER_NOMBRE = 'aguas-nombre-rio-grande'; // la primera capa de los nombres y los símbolos: lo de antes es el suelo
const PASO_TECLA = 100; // píxeles que se mueve el mapa con cada flecha del teclado

const PACIENCIA = 700; // ms que espera una tanda del deslizador a lo que preparan otros hilos (asentado)

// Capas que se pueden pulsar, de más a menos prioritaria: si bajo el dedo hay varias cosas, gana la primera.
const CAPAS_PULSABLES = ['cercanos', 'elementos', 'rutas-posicion', 'rutas-tramo', 'geo-linea', 'geo-area', 'geo-difusa', 'geo-difusa-toque', 'geo-area-mar', 'geo-difusa-mar', 'geo-difusa-toque-mar'];

// Colores de la capa base: tonos de atlas antiguo, que dejan destacar a los elementos.
const COLOR = {
  mar: '#c3d3d6', tierra: '#efe6d0', rio: '#7fa2b1', costa: '#8c7d63', reticula: '#a89a7c',
  texto: '#2f251b', textoLugar: '#4a3c2d', halo: '#f7f1e3', seleccion: '#b5402a', textoAgua: '#3f6b80',
  frontera: '#7a6650', fronteraFuerte: '#5a4632', textoFrontera: '#6b5a47', textoPueblo: '#4a3322',
  hielo: '#f4f7f9', hieloBorde: '#a9bcc8',
  oasis: '#c3d5a3', textoOasis: '#4f6b35', pantano: '#80b27f', textoPantano: '#3c6b50',
};

/**
 * Capas de la geografía de detalle (base/propio/geografia.geojson): se
 * dibujan como el resto del mapa de fondo, cada forma en sus años y desde su
 * zoom (el filtro de zoom va por zooms enteros), y mezcladas con las de la capa
 * base, en este orden (ver el estilo): el terreno (depresiones, oasis y
 * pantanos, estos dos de terreno.js), debajo de las áreas de los elementos y
 * del relieve; las orillas de los ríos, el agua (los lagos y el mar de la capa
 * base y encima los de los datos, con su costa) y, sobre todo ello, el agua de
 * los ríos y lo que se señala en un punto. La `tierra` de
 * los datos no tiene capa: se le quita al mar (zonas-geografia.js). Al pulsar
 * cualquiera, un aviso dice qué es (mostrarGeografia).
 */
const EN_SU_ZOOM = ['>=', ['zoom'], ['get', 'zmin']];
const deGeografia = tipos => ['all', ['in', ['get', 'tipo'], ['literal', tipos]], ['!', ['has', 'etiqueta']], filtroBase('geografia'), EN_SU_ZOOM];
const capasTerreno = () => [
  { id: 'geografia-depresion', type: 'fill', source: 'geografia', filter: deGeografia(['depresion']), paint: { 'fill-color': COLOR.costa, 'fill-opacity': 0.1 } },
  { id: 'geografia-depresion-borde', type: 'line', source: 'geografia', filter: deGeografia(['depresion']), layout: { 'line-join': 'round' }, paint: { 'line-color': COLOR.costa, 'line-width': 1.1, 'line-dasharray': [3, 2], 'line-opacity': 0.8 } },
  // Los oasis y los pantanos los pinta terreno.js, con el borde suave y sus signos: aquí, su polígono, solo para pulsarlo.
  { id: 'geografia-oasis', type: 'fill', source: 'geografia', filter: deGeografia(['oasis']), paint: { 'fill-opacity': 0 } },
  { id: 'geografia-pantano', type: 'fill', source: 'geografia', filter: deGeografia(['pantano']), paint: { 'fill-opacity': 0 } },
  // No pinta nada: marca dónde acaba el terreno. Lo que se pone después (terreno.js, manchas.js) va debajo o encima de ella.
  { id: FIN_DEL_TERRENO, type: 'fill', source: 'geografia', layout: { visibility: 'none' } },
];
const capasAguaPropia = () => [
  { id: 'geografia-mar', type: 'fill', source: 'geografia', filter: deGeografia(['mar']), paint: { 'fill-color': COLOR.mar } },
  velo('geografia-mar-velo', 'geografia', deGeografia(['mar'])),
  { id: 'geografia-lago', type: 'fill', source: 'geografia', filter: deGeografia(['lago']), paint: { 'fill-color': COLOR.mar } },
  velo('geografia-lago-velo', 'geografia', deGeografia(['lago'])),
  // La costa de una zona de geografía (la de la capa base no se ve dentro de la zona).
  { id: 'geografia-costa', type: 'line', source: 'geografia', filter: deGeografia(['costa']), layout: { 'line-join': 'round' }, paint: { 'line-color': COLOR.costa, 'line-width': ANCHO_COSTA } },
];
const capasSenales = () => [
  { id: 'geografia-catarata', type: 'line', source: 'geografia', filter: deGeografia(['catarata']), layout: { 'line-cap': 'round' }, paint: { 'line-color': COLOR.textoAgua, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 2.5, 9, 4.5] } },
  { id: 'geografia-pozo', type: 'circle', source: 'geografia', filter: deGeografia(['pozo']), paint: { 'circle-radius': 3.2, 'circle-color': COLOR.rio, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.2 } },
  { id: 'geografia-monte', type: 'symbol', source: 'geografia', filter: deGeografia(['monte']), layout: { 'icon-image': 'geo-monte', 'icon-allow-overlap': true } },
];

/** Los nombres: a lo largo de ríos, canales y uadis; en un punto propio las áreas y las cataratas; junto a pozos y montes. */
function capasNombresGeografia(cfg) {
  const comun = { 'text-field': campoIdioma(cfg, 'nombre'), 'text-font': ['Noto Sans Italic'], 'text-size': 11, 'text-letter-spacing': 0.05 };
  const color = ['match', ['get', 'tipo'], ['oasis'], COLOR.textoOasis, ['pantano'], COLOR.textoPantano, ['depresion', 'monte', 'tierra'], COLOR.textoLugar, COLOR.textoAgua];
  return [
    {
      id: 'geografia-nombre-linea', type: 'symbol', source: 'geografia-nombres', filter: ['all', filtroBase('geografia-nombres'), EN_SU_ZOOM],
      layout: { ...comun, 'symbol-placement': 'line', 'symbol-spacing': 250, 'text-max-angle': 45 },
      paint: { 'text-color': color, 'text-halo-color': COLOR.tierra, 'text-halo-width': 1.2 },
    },
    {
      id: 'geografia-nombre', type: 'symbol', source: 'geografia',
      filter: ['all', ['any', ['has', 'etiqueta'], ['in', ['get', 'tipo'], ['literal', ['pozo', 'monte']]]], filtroBase('geografia'), EN_SU_ZOOM],
      layout: {
        ...comun, 'text-max-width': 8,
        'text-anchor': ['match', ['get', 'tipo'], 'catarata', 'left', ['pozo', 'monte'], 'top', 'center'],
        'text-offset': ['match', ['get', 'tipo'], 'catarata', ['literal', [0.8, 0]], ['pozo', 'monte'], ['literal', [0, 0.7]], ['literal', [0, 0]]],
      },
      paint: { 'text-color': color, 'text-halo-color': COLOR.halo, 'text-halo-width': 1.2 },
    },
  ];
}
// Las que se pueden pulsar, de más a menos prioritaria.
const CAPAS_GEOGRAFIA = ['geografia-nombre', 'geografia-nombre-linea', 'geografia-monte', 'geografia-pozo', 'geografia-catarata', 'geografia-uadi', 'geografia-canal',
  'geografia-rio', 'geografia-depresion-borde', 'geografia-lago', 'geografia-mar', 'geografia-pantano', 'geografia-oasis', 'geografia-depresion'];

/** El triángulo de los montes, dibujado aquí mismo. */
function imagenesGeografia() {
  const escala = 2;
  const lienzo = (ancho, alto, dibujar) => {
    const c = document.createElement('canvas');
    c.width = ancho * escala; c.height = alto * escala;
    const g = c.getContext('2d');
    g.scale(escala, escala);
    dibujar(g);
    return g.getImageData(0, 0, c.width, c.height);
  };
  const monte = lienzo(12, 10, g => {
    g.fillStyle = COLOR.costa; g.strokeStyle = '#ffffff'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(6, 1); g.lineTo(11, 9); g.lineTo(1, 9); g.closePath(); g.fill(); g.stroke();
  });
  return [['geo-monte', monte]].map(([id, datos]) => [id, datos, { pixelRatio: escala }]);
}
/**
 * Las fuentes del mapa con un crédito que se traduce (credito.<nombre>, en
 * interfaz.csv). El del hielo, que se ve siempre, lleva también el de las costas
 * de la prehistoria, que no tienen capa propia.
 */
const CON_CREDITO = ['relieve', 'hielo'];
const FUENTES_DE_FRONTERAS = '<a href="https://github.com/aourednik/historical-basemaps" target="_blank" rel="noopener">historical-basemaps</a> (GPL-3.0), '
  + '<a href="https://github.com/Seshat-Global-History-Databank/cliopatria" target="_blank" rel="noopener">Cliopatria</a> (Seshat, CC BY 4.0), '
  + '<a href="https://www.openhistoricalmap.org" target="_blank" rel="noopener">OpenHistoricalMap</a> (CC0), '
  + '<a href="https://pleiades.stoa.org" target="_blank" rel="noopener">Pleiades</a> (CC BY 3.0)';

const creditoDeFronteras = cfg => `${cfg.t('credito.fronteras')} ${FUENTES_DE_FRONTERAS}`;

/**
 * Color de los estados según la propiedad «c» (0–7): la paleta mezclada con
 * el color de la tierra, opaca. Se ve igual que la paleta semitransparente
 * sobre la tierra, pero, si dos formas se pisan (en OHM, un estado dentro de
 * otro), la de encima tapa a la de debajo en vez de oscurecerse.
 */
const OPACOS = PALETA.map(color => mezclar(color, COLOR.tierra, 0.38));
const COLOR_FRONTERA = ['match', ['get', 'c'], ...OPACOS.flatMap((color, i) => [i, color]), OPACOS[0]];

/**
 * Bordes contra tierra sin estado: en el mapa político, el color del estado
 * se desvanece hacia el borde en unos 50 km. Lo hace un mapa de calor del
 * color de la tierra encima de los colores, con un punto cada PASO_FRENTE_KM a
 * lo largo del borde (js/fronteras.js): cada punto es una campana de Gauss de
 * SIGMA_FRENTE_KM, y juntas dan una franja lisa, opaca en el borde y
 * transparente a unos 50 km. Su radio va con el zoom para medir siempre lo
 * mismo sobre el terreno, hasta ZOOM_TOPE_FRENTE; más cerca se queda en esos
 * píxeles (si no, cada punto pintaría millones), y la franja se estrecha.
 */
const SIGMA_FRENTE_KM = 19;
const ZOOM_TOPE_FRENTE = 10;
/** Desde qué zoom se dibuja: más lejos mide menos de tres píxeles, y son cientos de miles de puntos. */
const ZOOM_FRENTE = 2;
function capaDesvanecido() {
  const radio0 = 3 * SIGMA_FRENTE_KM / 78.27; // MapLibre dibuja cada punto hasta su radio, que es tres sigmas
  const tope = radio0 * 2 ** ZOOM_TOPE_FRENTE;
  // La densidad en el borde es intensidad × sigma / paso (en píxeles; los dos crecen igual con el zoom hasta el tope,
  // y desde ahí el paso sigue creciendo, así que la intensidad también): 1,15. El color es opaco desde 0,75, para
  // tapar del todo el del estado en el borde aunque la densidad quede algo corta (con pocos bits por píxel, o junto
  // al extremo de un borde).
  const intensidad = 1.15 * PASO_FRENTE_KM / SIGMA_FRENTE_KM;
  const tierra = canalesDe(COLOR.tierra).join(', ');
  return {
    id: 'fronteras-frente', type: 'heatmap', source: 'fronteras-lineas', minzoom: ZOOM_FRENTE, filter: ['==', ['get', 'tipo'], 'frente-puntos'],
    paint: {
      'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], ZOOM_FRENTE, 0, ZOOM_FRENTE + 0.5, 1],
      'heatmap-radius': ['interpolate', ['exponential', 2], ['zoom'], 0, radio0, ZOOM_TOPE_FRENTE, tope, 24, tope],
      'heatmap-intensity': ['interpolate', ['exponential', 2], ['zoom'], 0, intensidad, ZOOM_TOPE_FRENTE, intensidad, 24, intensidad * 2 ** (24 - ZOOM_TOPE_FRENTE)],
      'heatmap-weight': 1,
      'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, `rgba(${tierra}, 0)`, 0.75, `rgba(${tierra}, 1)`],
    },
  };
}

/**
 * Debajo de los colores, el contorno de cada estado se dibuja otra vez, ancho
 * y de su color: donde dos vecinos no comparten su frontera (en OHM cada uno
 * dibuja a veces la suya, con una rendija de unos km entre las dos), la rendija
 * se rellena con el color del estado y no se ve como una franja blanca. Donde no
 * hay rendija, lo tapan los colores de encima. En las fronteras cosidas no las
 * hay: basta un píxel y medio, para la junta entre dos piezas del mismo estado.
 */
const RENDIJA_KM = 8;
const ANCHO_RENDIJA = ['interpolate', ['exponential', 2], ['zoom'], ...[0, 10].flatMap(z => [z, ['case', ['has', 'cosida'], 1.5, 2 * RENDIJA_KM / 78.27 * 2 ** z]])]; // (en el zoom 0, un píxel son 78,27 km)
/** Las rendijas no se ven más lejos: miden menos de un píxel. */
const ZOOM_RENDIJA = 3;

/**
 * MapLibre compone el mapa de calor del desvanecido sin mirar la profundidad:
 * queda encima de todo lo opaco ya dibujado, también del mar y de los lagos,
 * aunque estén más arriba. Donde un borde contra tierra sin estado llega al
 * agua, se veía un halo color tierra sobre ella. Encima de cada agua va un
 * velo de su color, casi opaco: así se dibuja en la pasada translúcida,
 * después del mapa de calor, y lo tapa (siendo opaco no lo haría). Los velos
 * solo están cuando está él: en el mapa político con colores (setEstiloFronteras).
 */
const VELO = 0.999;
const velo = (id, source, filter) => ({ id, type: 'fill', source, minzoom: ZOOM_FRENTE, ...(filter ? { filter } : {}), paint: { 'fill-color': COLOR.mar, 'fill-opacity': VELO, 'fill-antialias': false } });
const VELOS = ['lagos-velo', 'oceano-velo', 'mar-local-velo', 'geografia-mar-velo', 'geografia-lago-velo'];

/** Las formas de las fronteras sin la máscara de las zonas redibujadas (que tiene su capa). */
const SIN_MASCARA = ['!', ['has', 'mascara']];
/** El ancho de las costas según el zoom (las de hoy, las de la prehistoria y las locales). */
const ANCHO_COSTA = ['interpolate', ['linear'], ['zoom'], 1, 0.5, 6, 1];

/** La línea de la costa de unas tierras locales (`tierras`: sus rasgos), encima de ellas; las demás costas locales van debajo de los ríos. */
const costaDeTierra = tierras => ['all', ['==', ['get', 'tipo'], 'costa'], filtroBase('costas'),
  ['in', ['concat', ['get', 'id'], '|', ['to-string', ['get', 'desde']]], ['literal', tierras.map(f => `${f.properties.id}|${f.properties.desde}`)]]];

/** Metros por píxel en el ecuador en el zoom 0 (teselas de 512 píxeles). */
const METROS_POR_PIXEL = 40075016.7 / 512;
const ZOOMS_RIO = [1, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, 18, 20, 22];
/** La anchura de verdad de un río a un zoom, en píxeles: `ancho` (m) por `k` (1/cos de la latitud; Mercator). */
const anchoReal = z => ['*', ['coalesce', ['get', 'ancho'], 0], ['coalesce', ['get', 'k'], 1], 2 ** z / METROS_POR_PIXEL];
const entre = (z, z0, v0, z1, v1) => v0 + (v1 - v0) * Math.min(1, Math.max(0, (z - z0) / (z1 - z0)));
/** El grosor de los ríos de lejos, en píxeles: los grandes de la capa base (rango 4 o menos), los demás y los de los datos. */
const MINIMO = { grandes: z => entre(z, 1, 0.6, 6, 1.6), otros: z => entre(z, 3, 0.4, 6, 1.1), propios: z => entre(z, 3, 0.8, 7, 1.8) + entre(z, 7, 0, 10, 0.8) };
const porZoomDeRio = valor => ['interpolate', ['exponential', 2], ['zoom'], ...ZOOMS_RIO.flatMap(z => [z, valor(z)])];
/** Lo que se estrecha un río de lejos junto a su fuente (de 0 a 1): empieza a unos 60 píxeles de ella, o a `D` si es menos; `d`, a cuánto está (ver remates.js). */
const alNacer = z => ['case', ['has', 'd'], ['min', 1, ['^', ['/', ['get', 'd'], ['min', ['get', 'D'], 60 * METROS_POR_PIXEL / 2 ** z]], 0.6]], 1];
/**
 * El grosor de un río según el zoom: de lejos, el de siempre (`minimo(z)`, en
 * píxeles); de cerca, su anchura estimada (ver herramientas/anchura_rios.py),
 * cuando es mayor. Se interpola en base 2, como crece el mapa al acercarse.
 */
const anchoRio = minimo => porZoomDeRio(z => ['max', ['*', minimo(z), alNacer(z)], anchoReal(z)]);
/** El agua de dentro de un río ancho, del color del mar y de los lagos: deja de cada lado una orilla de 0,8 píxeles. */
const ORILLA = 1.6;
const ANCHO_AGUA_RIO = porZoomDeRio(z => ['max', 0, ['-', anchoReal(z), ORILLA]]);
/**
 * Una desembocadura, de lejos (remates.js): el río se abre hacia la orilla,
 * que está a `b` metros, en los últimos siete anchos suyos, o en `D` si es
 * menos; `a` es cuánto se abre. Su agua se empieza a ver ahí, aunque el resto
 * del río sea todavía solo una línea.
 */
const anchoBoca = agua => porZoomDeRio(z => {
  const [w, f] = [['var', 'w'], ['var', 'f']], ancho = ['*', w, ['+', 1, ['*', ['get', 'a'], f]]];
  return ['let', 'w', ['max', ['match', ['get', 'clase'], 1, MINIMO.grandes(z), 2, MINIMO.otros(z), MINIMO.propios(z)], anchoReal(z)],
    ['let', 'f', ['^', ['max', 0, ['-', 1, ['/', ['get', 'b'], ['min', ['get', 'D'], ['*', 7 * METROS_POR_PIXEL / 2 ** z, w]]]]], 2],
      agua ? ['max', 0, ['-', ancho, ['+', ORILLA, ['*', ['-', w, anchoReal(z)], ['-', 1, f]]]]] : ancho]];
});
const ZOOM_BOCA = 5; // desde qué zoom se abren: de más lejos no se notaría

/**
 * Los ríos, los de la capa base y los de los datos, en dos tandas:
 * - las orillas, debajo de los lagos y del mar, que las tapan: el borde de un
 *   río acaba en la orilla del agua en la que desemboca;
 * - el agua de los ríos anchos (de cerca), encima del mar y de la línea de la
 *   costa: donde desembocan, la costa se abre. Sobre el mar no se ve: es del
 *   mismo color.
 * Así, el conjunto de los ríos, los lagos y el mar tiene un solo contorno.
 */
function capasDeRios() {
  const layout = { 'line-join': 'round', 'line-cap': 'round' }, deBase = ['all', ['!', ['has', 'remate']], filtroBase('rios')], deLosDatos = ['all', ['!', ['has', 'remate']], deGeografia(['rio'])];
  const linea = (id, source, filter, ancho, color, mas = {}) => ({ id, type: 'line', source, filter, layout, paint: { 'line-color': color, 'line-width': ancho }, ...mas });
  const remate = (cual, ...mas) => ['all', ['==', ['get', 'remate'], cual], ['>=', ['zoom'], ['coalesce', ['get', 'z'], ['get', 'zmin']]], ...mas];
  // Casi opacos, como los velos: si no, el desvanecido de las fronteras quedaría encima (ver VELO).
  const relleno = (id, source, filter) => ({ id, type: 'fill', source, minzoom: ZOOM_BOCA, filter, paint: { 'fill-color': COLOR.mar, 'fill-opacity': VELO } });
  // La orilla de una punta va por dentro de su polígono, como la de los ríos (que la siguen).
  const bordePunta = (id, source, filter) => ({ id, type: 'line', source, minzoom: ZOOM_BOCA, filter, layout: { 'line-join': 'round' }, paint: { 'line-color': COLOR.rio, 'line-width': ORILLA / 2, 'line-offset': ORILLA / 4 } });
  return {
    orillas: [
      linea('rios-grandes', 'rios', ['all', ['<=', ['get', 'rango'], 4], deBase], anchoRio(MINIMO.grandes), COLOR.rio),
      linea('rios', 'rios', ['all', ['>', ['get', 'rango'], 4], deBase], anchoRio(MINIMO.otros), COLOR.rio, { minzoom: 3 }),
      linea('geografia-rio', 'geografia-rios', deLosDatos, anchoRio(MINIMO.propios), COLOR.rio),
      { id: 'geografia-canal', type: 'line', source: 'geografia', filter: deGeografia(['canal']), layout: { 'line-join': 'round' }, paint: { 'line-color': COLOR.textoAgua, 'line-opacity': 0.6, 'line-width': 1.4 } },
      { id: 'geografia-uadi', type: 'line', source: 'geografia-rios', filter: deGeografia(['uadi']), layout: { 'line-join': 'round' }, paint: { 'line-color': COLOR.rio, 'line-width': 1.2, 'line-dasharray': [2.5, 2] } },
      linea('remates-tramo', 'remates', remate('tramo'), anchoBoca(false), COLOR.rio, { minzoom: ZOOM_BOCA }),
      linea('remates-orilla', 'remates', remate('orilla'), ORILLA, COLOR.rio, { minzoom: ZOOM_BOCA }),
    ],
    agua: [
      linea('rios-agua', 'rios', deBase, ANCHO_AGUA_RIO, COLOR.mar, { minzoom: 7 }),
      linea('geografia-rio-agua', 'geografia-rios', ['all', deLosDatos, ['has', 'ancho']], ANCHO_AGUA_RIO, COLOR.mar, { minzoom: 7 }),
      linea('remates-tramo-agua', 'remates', remate('tramo'), anchoBoca(true), COLOR.mar, { minzoom: ZOOM_BOCA }),
      relleno('remates-agua', 'remates', remate('agua')),
      relleno('rios-punta', 'rios', remate('agua', filtroBase('rios'))),
      relleno('geografia-rio-punta', 'geografia-rios', remate('agua', filtroBase('geografia'))),
      bordePunta('rios-punta-borde', 'rios', remate('borde', filtroBase('rios'))),
      bordePunta('geografia-rio-punta-borde', 'geografia-rios', remate('borde', filtroBase('geografia'))),
    ],
  };
}

/**
 * Estilos de las fronteras: colores suaves (mapa político) o solo líneas, más
 * marcadas (pensado para el futuro mapa físico, donde los colores taparían el
 * terreno). Las nítidas (fijadas por tratados) y las aproximadas, más anchas y
 * difuminadas. Todas opacas: con transparencia, cada recodo de la línea se
 * vería como un punto más oscuro.
 */
const ESTILOS_FRONTERA = {
  colores: { relleno: true, nitida: { ancho: 0.9, color: COLOR.frontera }, difusa: { ancho: 3, desenfoque: 2.5, color: '#a6937c' } },
  lineas: { relleno: false, nitida: { ancho: 1.6, color: COLOR.fronteraFuerte }, difusa: { ancho: 4.5, desenfoque: 3, color: '#7f6e5a' } },
};
const CAPAS_FRONTERA = ['fronteras-rendija', 'fronteras-relleno', 'fronteras-mascara', 'fronteras-relleno-propio', 'fronteras-frente', 'fronteras-frente-linea',
  'fronteras-linea-difusa', 'fronteras-linea', 'fronteras-rio', 'fronteras-frente-rio', 'fronteras-nombre-pueblo', 'fronteras-nombre-pueblo-propio', 'fronteras-nombre', 'fronteras-nombre-propio'];
// Capas que solo se ven en un estilo: los colores (y el desvanecido de sus bordes) en el político; la línea discontinua de esos bordes, en el de líneas.
const SOLO_COLORES = ['fronteras-rendija', 'fronteras-relleno', 'fronteras-mascara', 'fronteras-relleno-propio', 'fronteras-frente'];
// Y en el de líneas, las que van por un río se dibujan también encima de él: debajo no se verían.
const SOLO_LINEAS = ['fronteras-frente-linea', 'fronteras-rio', 'fronteras-frente-rio'];
/** Una línea discontinua: los bordes contra tierra sin estado (con otros trazos, las fronteras que van por un río). */
const DISCONTINUA = trazos => ({ 'line-color': COLOR.fronteraFuerte, 'line-width': 1.3, 'line-dasharray': trazos, 'line-opacity': 0.8 });

/** Un valor por cada nivel de zoom en los que van saliendo los nombres de las fronteras, hasta el de los trozos sueltos más pequeños. */
const porNivel = valor => ['step', ['zoom'], valor(1), ...Array.from({ length: ZOOM_REPETIDOS - 1 }, (_, i) => i + 2).flatMap(z => [z, valor(z)])];

/** El nombre de un trozo suelto (`otra`: su zoom, ver trozos.js), solo desde que no queda pegado a otro igual. */
const YA_SE_REPITE = ['<=', ['coalesce', ['get', 'otra'], 0], ['zoom']];

/**
 * Tamaño de los nombres de las fronteras: según el tamaño del estado y solo
 * desde el zoom en que caben (z: el del nombre principal lo calcula el
 * importador, y el de los trozos sueltos, trozos.js; 0 = no se escribe).
 */
function tamanoNombreFrontera() {
  const tamano = ['interpolate', ['linear'], ['get', 'tam'], 100, 9.5, 1500, 12, 4000, 14];
  return porNivel(z => ['case', ['<=', ['get', 'z'], z], tamano, 0]);
}

/**
 * Los nombres de lo que no era un estado (los pueblos, las culturas, las
 * ciudades sin un gobierno común): en cursiva y, como en los atlas, a lo largo
 * de su territorio (`giro`, en grados) y con las letras separadas para ocupar
 * buena parte de él (`largo`: lo que mide, en vueltas al mundo). Salen desde el
 * zoom en que caben. Todo, en emes: lo que mide el territorio y lo que miden las
 * letras.
 */
function capaNombresPueblos(cfg, propios = false) {
  const nombre = campoIdioma(cfg, 'nombre'), tamano = ['interpolate', ['linear'], ['get', 'tam'], 60, 10.5, 600, 12.5, 4000, 15];
  const LETRA_MEDIA = 0.54, RENGLON = 7, letras = ['max', 2, ['length', nombre]], natural = ['*', LETRA_MEDIA, letras];
  const sitio = z => ['/', ['*', ['get', 'largo'], 512 * 2 ** (z + 0.4)], tamano];
  const separacion = z => ['max', 0.02, ['min', 0.55, ['-', ['/', ['*', 0.6, sitio(z)], letras], LETRA_MEDIA]]];
  return {
    id: propios ? 'fronteras-nombre-pueblo-propio' : 'fronteras-nombre-pueblo', type: 'symbol', source: propios ? 'fronteras-nombres-propios' : 'fronteras-nombres',
    filter: ['all', ['has', 'giro'], YA_SE_REPITE, ...(propios ? [filtroBase('fronteras')] : [])],
    layout: {
      'text-field': nombre, 'text-font': ['Noto Sans Italic'], 'text-rotate': ['get', 'giro'], 'text-padding': 3, 'symbol-sort-key': ['-', 0, ['get', 'tam']],
      'text-rotation-alignment': 'map', 'text-pitch-alignment': 'map', // tumbados en el globo: hacia los lados se tuercen con él, en vez de salirse
      'text-size': porNivel(z => ['case', ['>=', ['*', 1.15, sitio(z)], ['min', natural, RENGLON]], tamano, 0]),
      'text-letter-spacing': porNivel(separacion),
      // En una línea, si cabe; si no, en varias.
      'text-max-width': porNivel(z => ['case', ['>=', ['*', 1.15, sitio(z)], natural], 60, RENGLON]),
    },
    paint: { 'text-color': COLOR.textoPueblo, 'text-halo-color': 'rgba(251, 247, 238, 0.55)', 'text-halo-width': 1.1 },
  };
}

/** Retícula de meridianos y paralelos cada 30°, como en los atlas. */
function reticula() {
  const features = [];
  for (let lon = -180; lon < 180; lon += 30) {
    features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: Array.from({ length: 37 }, (_, i) => [lon, -90 + i * 5]) } });
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: Array.from({ length: 73 }, (_, i) => [-180 + i * 5, lat]) } });
  }
  return { type: 'FeatureCollection', features };
}

/**
 * Expresión que elige el texto en el idioma actual y, si está vacío, en los
 * de respaldo: campoIdioma(cfg, 'titulo') → titulo_es, titulo_en, titulo_de…
 */
function campoIdioma(cfg, prefijo) {
  const orden = cfg.ordenIdiomas;
  const ultimo = ['get', `${prefijo}_${orden[orden.length - 1]}`];
  if (orden.length === 1) return ultimo;
  const expr = ['case'];
  for (const codigo of orden.slice(0, -1)) expr.push(['!=', ['get', `${prefijo}_${codigo}`], ''], ['get', `${prefijo}_${codigo}`]);
  expr.push(ultimo);
  return expr;
}

/** La forma de una etiqueta ya se distingue: las pequeñas, desde el zoom que dice etiquetas.js. */
const SE_DISTINGUE = ['<=', ['coalesce', ['get', 'zoom_min'], 0], ['zoom']];
/** Filtro de las etiquetas de geometrías: las que tienen texto en algún idioma y se ven en este año. */
function filtroEtiqueta(cfg, tipo) {
  const formas = tipo === 'linea' ? ['linea'] : ['area', 'difusa'];
  // Las áreas se nombran en su punto (lo añade geojsonGeometrias), no en el polígono.
  const geometria = tipo === 'linea' ? ['!=', ['geometry-type'], 'Point'] : ['==', ['geometry-type'], 'Point'];
  return ['all', ['in', ['get', 'forma'], ['literal', formas]], geometria, ['!=', campoIdioma(cfg, 'etiqueta'), ''], FILTRO_VE, ...(tipo === 'linea' ? [] : [ALCANZABLE, SE_DISTINGUE])];
}

/** La etiqueta de un área va en su punto; la de una forma pequeña, a un lado de ella (`ancla`, `orden`: ver etiquetas.js). */
const EN_SU_SITIO = {
  'text-anchor': ['get', 'ancla'],
  'text-offset': ['match', ['get', 'ancla'], 'top', ['literal', [0, HUECO]], 'bottom', ['literal', [0, -HUECO]], 'left', ['literal', [HUECO, 0]], 'right', ['literal', [-HUECO, 0]], ['literal', [0, 0]]],
  'symbol-sort-key': ['coalesce', ['get', 'orden'], 0],
};
/** Lo que no debe tapar la etiqueta de una forma pequeña. */
const VECINAS_ETIQUETA = ['elementos', 'cercanos', 'lugares', 'lugares-punto', 'geo-etiqueta-area', 'geo-etiqueta-linea', 'fronteras-nombre', 'fronteras-nombre-propio',
  'fronteras-nombre-pueblo', 'fronteras-nombre-pueblo-propio', 'geografia-nombre', 'geografia-nombre-linea', 'aguas-nombre-rio-grande', 'aguas-nombre-rio', 'aguas-nombre-lago-grande', 'aguas-nombre-lago'];

/**
 * Un área que solo se ve con su elemento seleccionado («Su área, solo al
 * seleccionarlo», en el panel, o `solo_seleccion` en los datos: soloSel en
 * geojsonGeometrias) se ve entonces, o resaltada desde un enlace; las demás,
 * siempre (en sus años).
 */
const ALCANZABLE = ['any', ['!', ['to-boolean', ['get', 'soloSel']]], ['==', ['get', 'elemento'], ['global-state', 'seleccion']], ['==', ['get', 'id'], ['global-state', 'forma']],
  ['in', ['concat', '|', ['get', 'id'], '|'], ['global-state', 'marcadas']]];

/**
 * Cómo se señala una forma, de menos a más (las manchas con imagen, igual, en manchas.js):
 * - ALUDIDA: las del elemento seleccionado, algo más intensas y sin borde. Si la página que se está leyendo dice cuáles
 *   (`resaltar`), solo esas;
 * - MARCADA: las que nombra la página («marcadas»: sus ids entre barras, «|una|otra|»), con un borde discontinuo;
 * - ENLAZADA: la del enlace del texto por el que se pasa o que se ha pulsado, con un borde fuerte y un halo.
 */
const MARCADA = ['in', ['concat', '|', ['get', 'id'], '|'], ['global-state', 'marcadas']];
const ALUDIDA = ['case', ['==', ['global-state', 'marcadas'], ''], ['==', ['get', 'elemento'], ['global-state', 'seleccion']], MARCADA];
const ENLAZADA = ['==', ['get', 'id'], ['global-state', 'forma']];
const BORDE_MARCADA = { 'line-color': COLOR.seleccion, 'line-width': 2, 'line-dasharray': [2, 1.5] };
const BORDE_ENLAZADA = { 'line-color': COLOR.seleccion, 'line-width': 2.5 };
const HALO_ENLAZADA = { 'line-color': ['get', 'color'], 'line-width': 10, 'line-blur': 4 };
const REDONDA = { 'line-join': 'round', 'line-cap': 'round' };

/**
 * Capas de las áreas de los elementos (relleno, borde, manchas difusas y las
 * señales de arriba). Van dos veces: las de tierra, debajo del mar, que
 * las recorta por la costa, y las que son también de mar (mar = si), encima.
 */
function capasDeArea(mar, opacidadGeometria, esForma) {
  const sufijo = mar ? '-mar' : '';
  const enSuSitio = ['==', ['get', 'mar'], mar], enSuFecha = FILTRO_VE;
  const area = ['in', ['get', 'forma'], ['literal', ['area', 'difusa']]];
  // Las manchas con imagen se intensifican en js/manchas.js, y las muy difusas se señalan allí con un halo desenfocado, no con estas líneas.
  const conLinea = ['!', ['all', ['==', ['get', 'imagen'], true], ['>=', ['coalesce', ['get', 'difusa'], 0], UMBRAL_RESALTE]]];
  return [
    { id: `geo-area${sufijo}`, type: 'fill', source: 'geometrias', filter: ['all', esForma('area'), enSuSitio, enSuFecha, ALCANZABLE], paint: { 'fill-color': ['get', 'color'], 'fill-opacity': opacidadGeometria(0.22) } },
    { id: `geo-area-borde${sufijo}`, type: 'line', source: 'geometrias', filter: ['all', esForma('area'), enSuSitio, enSuFecha, ALCANZABLE], paint: { 'line-color': ['get', 'color'], 'line-width': 1.2, 'line-opacity': opacidadGeometria(0.8) } },
    // La mancha difusa: una imagen desenfocada (js/manchas.js), debajo de estas capas. Su polígono sigue aquí, en una
    // capa invisible (que no cuesta nada), para poder pulsarla. Si no tiene imagen (cruza el antimeridiano): un relleno
    // suave y, en su borde, una línea ancha y desenfocada, cuyo ancho va con el zoom para medir siempre unas decenas de
    // kilómetros.
    { id: `geo-difusa-toque${sufijo}`, type: 'fill', source: 'geometrias', filter: ['all', esForma('difusa'), ['==', ['get', 'imagen'], true], enSuSitio, enSuFecha, ALCANZABLE], paint: { 'fill-opacity': 0 } },
    { id: `geo-difusa${sufijo}`, type: 'fill', source: 'geometrias', filter: ['all', esForma('difusa'), ['!=', ['get', 'imagen'], true], enSuSitio, enSuFecha, ALCANZABLE], paint: { 'fill-color': ['get', 'color'], 'fill-opacity': opacidadGeometria(0.2) } },
    {
      id: `geo-difusa-borde${sufijo}`, type: 'line', source: 'geometrias', filter: ['all', esForma('difusa'), ['!=', ['get', 'imagen'], true], enSuSitio, enSuFecha, ALCANZABLE],
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': ['get', 'color'], 'line-opacity': opacidadGeometria(0.22),
        'line-width': ['interpolate', ['exponential', 2], ['zoom'], 2, 6, 4.5, 10, 6, 24, 9, 190],
        'line-blur': ['interpolate', ['exponential', 2], ['zoom'], 2, 6, 4.5, 10, 6, 24, 9, 190],
      },
    },
    { id: `geo-aludida${sufijo}`, type: 'fill', source: 'geometrias', filter: ['all', area, ['!=', ['get', 'imagen'], true], enSuSitio, ALUDIDA, enSuFecha], paint: { 'fill-color': ['get', 'color'], 'fill-opacity': opacidadGeometria(0.18) } },
    { id: `geo-resaltada${sufijo}`, type: 'line', source: 'geometrias', filter: ['all', area, conLinea, enSuSitio, MARCADA, ['!', ENLAZADA], enSuFecha], paint: { ...BORDE_MARCADA, 'line-opacity': opacidadGeometria(1) } },
    { id: `geo-forma-relleno${sufijo}`, type: 'fill', source: 'geometrias', filter: ['all', area, conLinea, enSuSitio, ENLAZADA, enSuFecha], paint: { 'fill-color': ['get', 'color'], 'fill-opacity': opacidadGeometria(0.3) } },
    { id: `geo-forma-halo${sufijo}`, type: 'line', source: 'geometrias', filter: ['all', area, conLinea, enSuSitio, ENLAZADA, enSuFecha], layout: REDONDA, paint: { ...HALO_ENLAZADA, 'line-opacity': opacidadGeometria(0.55) } },
    { id: `geo-forma-borde${sufijo}`, type: 'line', source: 'geometrias', filter: ['all', area, conLinea, enSuSitio, ENLAZADA, enSuFecha], layout: REDONDA, paint: { ...BORDE_ENLAZADA, 'line-opacity': opacidadGeometria(1) } },
  ];
}

/**
 * La proyección: un globo de lejos y un mapa plano (Mercator) de cerca. En el
 * globo, la tarjeta gráfica trabaja bastante más (la Tierra se dibuja en miles
 * de triángulos curvados), y de cerca ya no se nota que lo es. MapLibre pasa a
 * plano en el zoom 12; aquí, antes: se va aplanando en el nivel anterior a
 * `mapa.zoom_plano` (config/ajustes.csv) y desde él es plano. Un número entero
 * de zoom, para que las teselas de cada nivel sean todas de un tipo.
 */
const ZOOM_PLANO = 6;
const esPlano = cfg => cfg.ajuste('mapa.proyeccion', 'globo') === 'mercator';
/** El zoom desde el que el globo es ya un mapa plano. */
const zoomPlano = cfg => (esPlano(cfg) ? 0 : Math.min(12, Math.max(1, Math.round(cfg.ajusteNumero('mapa.zoom_plano', ZOOM_PLANO)))));

function proyeccion(cfg) {
  if (esPlano(cfg)) return { type: 'mercator' };
  const plano = zoomPlano(cfg);
  return { type: ['interpolate', ['linear'], ['zoom'], plano - 1, 'vertical-perspective', plano, 'mercator'] };
}

function estilo(cfg, anio) {
  const base = new URL('.', location.href).href, rios = capasDeRios();
  const opacidadGeometria = factor => ['*', factor, opacidadDelRasgo], enSuFecha = FILTRO_VE;
  const esForma = forma => ['==', ['get', 'forma'], forma];
  return {
    version: 8,
    glyphs: `${base}vendor/fuentes/{fontstack}/{range}.pbf`,
    projection: proyeccion(cfg),
    sky: CIELO,
    // Estado global que leen los filtros: el reloj de cada fuente (relojes.js), el elemento seleccionado, las formas que
    // marca la página que se lee y la resaltada desde un enlace.
    state: { ...estadoInicial(anio), seleccion: { default: '' }, marcadas: { default: '' }, forma: { default: '' } },
    sources: {
      tierra: { type: 'geojson', data: `${base}base/fisica/tierra.geojson` },
      // El mar de encima: el de hoy o, hace más de unos 7000 años, el de la época (js/costas.js).
      oceano: { type: 'geojson', data: direccionDelMar(`${base}base/fisica/oceano.geojson`) },
      // Alturas para el relieve sombreado (base/relieve/, ver herramientas/importar_relieve.py): teselas de 512
      // píxeles hasta el zoom 4; más cerca, MapLibre las interpola.
      relieve: { type: 'raster-dem', tiles: [`${base}base/relieve/{z}/{x}/{y}.webp`], tileSize: 512, maxzoom: 4, encoding: 'terrarium', attribution: cfg.t('credito.relieve') },
      // Fronteras históricas del año del deslizador (las arma js/fronteras.js) y las correcciones propias.
      // La atribución va en las tres fuentes: MapLibre solo la muestra si se ve alguna de sus capas.
      fronteras: { type: 'geojson', data: VACIO, attribution: creditoDeFronteras(cfg) },
      'fronteras-lineas': { type: 'geojson', data: VACIO, attribution: creditoDeFronteras(cfg) },
      'fronteras-nombres': { type: 'geojson', data: VACIO, attribution: creditoDeFronteras(cfg) },
      'fronteras-propias': { type: 'geojson', data: VACIO },
      'fronteras-nombres-propios': { type: 'geojson', data: VACIO },
      costa: { type: 'geojson', data: `${base}base/fisica/costa.geojson` },
      hielo: { type: 'geojson', data: VACIO, attribution: cfg.t('credito.hielo') },
      // Ríos y lagos de cada época (base/aguas/, ver herramientas/importar_aguas.py): los de Natural Earth, los ríos de la
      // prehistoria por las plataformas que estaban al aire y los lagos con los años en que existen.
      rios: { type: 'geojson', data: VACIO }, // en curva y afinados (aguas.js): los pone zonas-geografia.js
      lagos: { type: 'geojson', data: `${base}base/aguas/lagos.geojson` },
      // Costas locales con fechas (el golfo Pérsico hasta Nasiriya, Mileto junto al mar, el Zuiderzee…): polígonos de
      // mar o de tierra y su costa, encima del mar de cada época.
      'costas-locales': { type: 'geojson', data: `${base}base/aguas/costas.geojson` },
      // Geografía de detalle de tus datos (base/propio/geografia.geojson): lagos, oasis, cataratas…
      geografia: { type: 'geojson', data: VACIO },
      // Sus ríos y sus uadis, como los de la capa base, y las desembocaduras de todos los que se ven (rios.js).
      'geografia-rios': { type: 'geojson', data: VACIO },
      remates: { type: 'geojson', data: VACIO },
      // Sus ríos y canales otra vez, solo para sus nombres: simplificados, como en `aguas` (con todas sus curvas no cabrían).
      'geografia-nombres': { type: 'geojson', data: VACIO, tolerance: 8 },
      // Las zonas de geografía que cambian la costa en el año del deslizador: dentro, tierra (ver zonas-geografia.js).
      'zonas-geografia': { type: 'geojson', data: VACIO },
      reticula: { type: 'geojson', data: reticula() },
      // Nombres de ríos y lagos, con los de cada época. Esta fuente solo sirve para colocar los nombres:
      // se simplifica mucho (tolerance), porque sobre las curvas menudas de un río no cabe ningún nombre.
      aguas: { type: 'geojson', data: VACIO, tolerance: 8 },
      lugares: { type: 'geojson', data: VACIO },
      geometrias: { type: 'geojson', data: VACIO, promoteId: 'clave' }, // con id, para su opacidad y su marca (relojes.js)
      rutas: { type: 'geojson', data: VACIO },
      elementos: { type: 'geojson', data: VACIO, promoteId: 'id' },
      cercanos: { type: 'geojson', data: VACIO }, // los distintivos «+3» (cercanos.js)
      hallado: { type: 'geojson', data: VACIO }, // lo que se acaba de elegir en el buscador (hallado.js)
    },
    layers: [
      { id: 'mar', type: 'background', paint: { 'background-color': COLOR.mar } },
      { id: 'tierra', type: 'fill', source: 'tierra', paint: { 'fill-color': COLOR.tierra } },
      { id: 'tierra-zonas', type: 'fill', source: 'zonas-geografia', paint: { 'fill-color': COLOR.tierra } },

      // Fronteras históricas: colores por estado y líneas entre estados (las aproximadas, difuminadas).
      {
        id: 'fronteras-rendija', type: 'line', source: 'fronteras', minzoom: ZOOM_RENDIJA, filter: SIN_MASCARA, layout: { 'line-join': 'round' },
        paint: { 'line-color': COLOR_FRONTERA, 'line-width': ANCHO_RENDIJA },
      },
      { id: 'fronteras-relleno', type: 'fill', source: 'fronteras', filter: SIN_MASCARA, paint: { 'fill-color': COLOR_FRONTERA } },
      // Las zonas redibujadas (ver js/fronteras.js): del color de la tierra, tapan los colores de la capa base; encima, los propios.
      { id: 'fronteras-mascara', type: 'fill', source: 'fronteras', filter: ['has', 'mascara'], paint: { 'fill-color': COLOR.tierra } },
      { id: 'fronteras-relleno-propio', type: 'fill', source: 'fronteras-propias', filter: filtroBase('fronteras'), paint: { 'fill-color': COLOR_FRONTERA } },
      // Bordes contra tierra sin estado: el color se desvanece (político) o una línea discontinua (líneas).
      capaDesvanecido(),
      {
        id: 'fronteras-frente-linea', type: 'line', source: 'fronteras-lineas', filter: ['==', ['get', 'tipo'], 'frente'],
        layout: { 'line-join': 'round', visibility: 'none' },
        paint: DISCONTINUA([3, 2.5]),
      },
      // Las fronteras: las de la capa base y las de las formas propias (que arma también js/fronteras.js, año a año).
      {
        id: 'fronteras-linea-difusa', type: 'line', source: 'fronteras-lineas', filter: ['==', ['get', 'tipo'], 'difusa'],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': ESTILOS_FRONTERA.colores.difusa.color, 'line-width': ESTILOS_FRONTERA.colores.difusa.ancho, 'line-blur': ESTILOS_FRONTERA.colores.difusa.desenfoque },
      },
      {
        id: 'fronteras-linea', type: 'line', source: 'fronteras-lineas', filter: ['==', ['get', 'tipo'], 'nitida'],
        layout: { 'line-join': 'round' },
        paint: { 'line-color': ESTILOS_FRONTERA.colores.nitida.color, 'line-width': ESTILOS_FRONTERA.colores.nitida.ancho },
      },

      // El terreno de tus datos: encima de los colores de los estados y debajo de lo demás.
      ...capasTerreno(),

      // Áreas de los elementos que son de tierra: el agua (los ríos, los lagos y el mar) las tapa.
      ...capasDeArea(false, opacidadGeometria, esForma),

      ...capasDebajo(), // lo que se acaba de elegir en el buscador, si es del mapa político

      // El relieve sombreado, encima de los colores (de los biomas, las fronteras, el terreno y las áreas): sombras y luces
      // semitransparentes, más marcadas de lejos (con teselas de poco detalle, el relieve se aplana). Se apaga en los
      // ajustes.
      {
        id: 'relieve', type: 'hillshade', source: 'relieve', layout: { visibility: 'none' },
        paint: { 'hillshade-method': 'igor', 'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], 1, 0.9, 4, 0.6, 8, 0.5], 'hillshade-shadow-color': 'rgba(74, 54, 36, 0.55)',
                 'hillshade-highlight-color': 'rgba(255, 252, 240, 0.35)', 'hillshade-accent-color': 'rgba(74, 54, 36, 0.25)' },
      },
      // Las orillas de los ríos y los lagos, debajo del mar: el mar de cada época los tapa donde entonces había mar (un
      // río de hoy en un golfo que después se rellenó, los ríos de la prehistoria por las plataformas cuando volvían a
      // estar bajo el mar). Cada lago se ve en sus años (desde, hasta).
      ...rios.orillas,
      ...[['fronteras-rio', 'rio-frontera', [9, 2]], ['fronteras-frente-rio', 'rio-frente', [3, 2.5]]].map(([id, tipo, trazos]) => ({
        id, type: 'line', source: 'fronteras-lineas', filter: ['==', ['get', 'tipo'], tipo], layout: { 'line-join': 'round', visibility: 'none' }, paint: DISCONTINUA(trazos),
      })),
      { id: 'lagos', type: 'fill', source: 'lagos', filter: filtroBase('lagos'), paint: { 'fill-color': COLOR.mar } },
      velo('lagos-velo', 'lagos', filtroBase('lagos')),
      // El mar encima: recorta por la costa los colores de las fronteras y las áreas de tierra, y los ríos y los lagos.
      { id: 'oceano', type: 'fill', source: 'oceano', paint: { 'fill-color': COLOR.mar } },
      velo('oceano-velo', 'oceano'), // ver VELO
      { id: 'costa', type: 'line', source: 'costa', paint: { 'line-color': COLOR.costa, 'line-width': ANCHO_COSTA } },
      // Las costas locales de cada año, encima: su mar tapa también la costa de hoy que queda dentro. (Su tierra, abajo.)
      { id: 'mar-local', type: 'fill', source: 'costas-locales', filter: ['all', ['==', ['get', 'tipo'], 'mar'], filtroBase('costas')], paint: { 'fill-color': COLOR.mar } },
      velo('mar-local-velo', 'costas-locales', ['all', ['==', ['get', 'tipo'], 'mar'], filtroBase('costas')]),
      { id: 'costa-local', type: 'line', source: 'costas-locales', filter: ['all', ['==', ['get', 'tipo'], 'costa'], filtroBase('costas')], layout: { 'line-join': 'round' }, paint: { 'line-color': COLOR.costa, 'line-width': ANCHO_COSTA } },
      // El mar, los lagos y la costa de tus datos, encima de los de la capa base; y sobre toda esa agua, la de los ríos.
      ...capasAguaPropia(),
      ...rios.agua,
      // La tierra de las costas locales: la de la prehistoria (el Caspio, entonces más bajo), que tapa el final de los ríos
      // de hoy, que se meten un poco en ella. La de los tiempos históricos (el promontorio del brazo canópico) es una costa
      // de js/costas.js, con lo de debajo a la vista, y aquí no se pinta (filtro abajo).
      { id: 'tierra-local', type: 'fill', source: 'costas-locales', filter: ['all', ['==', ['get', 'tipo'], 'tierra'], filtroBase('costas')], paint: { 'fill-color': COLOR.tierra } },
      { id: 'costa-tierra-local', type: 'line', source: 'costas-locales', filter: costaDeTierra([]), layout: { 'line-join': 'round' }, paint: { 'line-color': COLOR.costa, 'line-width': ANCHO_COSTA } },
      ...capasSenales(),
      { id: 'reticula', type: 'line', source: 'reticula', paint: { 'line-color': COLOR.reticula, 'line-width': 0.5, 'line-opacity': 0.3 } },
      // El hielo de cada época (hielo.js), encima del mar (hay hielo que flota), de los ríos y de las costas;
      // debajo de las líneas de las fronteras, que siguen viéndose, y del contenido.
      { id: 'hielo', type: 'fill', source: 'hielo', filter: ['in', ['get', 'parte'], ['literal', ['comun', 'viejo', 'nuevo']]],
        paint: { 'fill-color': COLOR.hielo, 'fill-opacity': opacidadDelRasgo, 'fill-antialias': false } },
      { id: 'hielo-borde', type: 'line', source: 'hielo', filter: ['in', ['get', 'parte'], ['literal', ['bordeA', 'bordeB']]],
        layout: { 'line-join': 'round' },
        paint: { 'line-color': COLOR.hieloBorde, 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.4, 6, 1.1], 'line-opacity': opacidadDelRasgo } },

      // Áreas que son también de mar (mar = si), encima del mar.
      ...capasDeArea(true, opacidadGeometria, esForma),

      // Líneas y rutas de los elementos: pueden cruzar el mar.
      // Sus señales, por debajo: un halo tenue, o más fuerte en las que nombra la página, y un borde a los dos lados con un enlace.
      ...[['geometrias', '-linea', ['all', esForma('linea'), enSuFecha], opacidadGeometria], ['rutas', '-ruta', ['==', ['get', 'parte'], 'tramo'], factor => ['*', factor, ['get', 'opacidad']]]].flatMap(([source, sufijo, suyas, opacidad]) => [
        { id: `geo-aludida${sufijo}`, type: 'line', source, filter: ['all', suyas, ALUDIDA], layout: REDONDA, paint: { 'line-color': ['get', 'color'], 'line-width': 9, 'line-blur': 4, 'line-opacity': opacidad(['case', ENLAZADA, 0, MARCADA, 0.55, 0.3]) } },
        { id: `geo-forma-halo${sufijo}`, type: 'line', source, filter: ['all', suyas, ENLAZADA], layout: REDONDA, paint: { ...HALO_ENLAZADA, 'line-width': 16, 'line-opacity': opacidad(0.6) } },
        { id: `geo-forma-borde${sufijo}`, type: 'line', source, filter: ['all', suyas, ENLAZADA], layout: REDONDA, paint: { ...BORDE_ENLAZADA, 'line-gap-width': 5, 'line-width': 2, 'line-opacity': opacidad(1) } },
      ]),
      { id: 'geo-linea', type: 'line', source: 'geometrias', filter: ['all', esForma('linea'), enSuFecha], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': ['case', ENLAZADA, 3.5, 2.5], 'line-opacity': opacidadGeometria(0.9) } },
      { id: 'geo-resaltada-linea', type: 'line', source: 'geometrias', filter: ['all', esForma('linea'), MARCADA, ['!', ENLAZADA], enSuFecha], paint: { ...BORDE_MARCADA, 'line-opacity': opacidadGeometria(1) } },
      { id: 'rutas-tramo', type: 'line', source: 'rutas', filter: ['==', ['get', 'parte'], 'tramo'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 2.5, 'line-dasharray': [1.5, 1], 'line-opacity': ['*', 0.9, ['get', 'opacidad']] } },
      { id: 'rutas-posicion', type: 'circle', source: 'rutas', filter: ['==', ['get', 'parte'], 'posicion'], paint: { 'circle-radius': ['case', ENLAZADA, 7, 4.5], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5, 'circle-opacity': ['get', 'opacidad'], 'circle-stroke-opacity': ['get', 'opacidad'] } },

      ...capasEncima(), // lo que se acaba de elegir en el buscador, si no lo es

      // Nombres de ríos (a lo largo) y lagos (en su centro): los grandes desde lejos, los demás al acercarse.
      ...[['rio', true, 2.2], ['rio', false, 4.5], ['lago', true, 3], ['lago', false, 5]].map(([clase, grande, minzoom]) => ({
        id: `aguas-nombre-${clase}${grande ? '-grande' : ''}`, type: 'symbol', source: 'aguas', minzoom,
        filter: ['all', ['==', ['get', 'clase'], clase], [grande ? '<=' : '>', ['get', 'rango'], clase === 'rio' ? 3 : 2], filtroBase('aguas')],
        layout: {
          'text-field': campoIdioma(cfg, 'nombre'), 'text-font': ['Noto Sans Italic'], 'text-size': grande ? 12 : 11,
          'text-letter-spacing': 0.06, 'symbol-placement': clase === 'rio' ? 'line' : 'point', 'symbol-spacing': 250, 'text-max-angle': 45,
          'text-max-width': 7,
        },
        paint: { 'text-color': COLOR.textoAgua, 'text-halo-color': clase === 'rio' ? COLOR.tierra : COLOR.mar, 'text-halo-width': 1.2 },
      })),

      // Nombres de la geografía de detalle, como los de los ríos y los lagos.
      ...capasNombresGeografia(cfg),

      // Nombres de los estados: si chocan con otro nombre, ganan a los de los pueblos y a los de ríos y lagos y pierden con
      // los del contenido.
      capaNombresPueblos(cfg),
      capaNombresPueblos(cfg, true),
      ...[['fronteras-nombre', 'fronteras-nombres', []], ['fronteras-nombre-propio', 'fronteras-nombres-propios', [filtroBase('fronteras')]]].map(([id, source, suyo]) => ({
        id, type: 'symbol', source, filter: ['all', ['!', ['has', 'giro']], YA_SE_REPITE, ...suyo],
        layout: {
          'text-field': campoIdioma(cfg, 'nombre'), 'text-font': ['Noto Sans Regular'], 'text-transform': 'uppercase',
          'text-letter-spacing': 0.14, 'text-max-width': 8, 'text-padding': 4,
          'text-size': tamanoNombreFrontera(), 'symbol-sort-key': ['-', 0, ['get', 'tam']],
        },
        paint: { 'text-color': COLOR.textoFrontera, 'text-halo-color': COLOR.halo, 'text-halo-width': 1.2, 'text-opacity': 0.85 },
      })),

      // Nombres de las áreas (en su centro) y de las líneas (a lo largo de ellas), si los tienen.
      ...['area', 'linea'].map(tipo => ({
        id: `geo-etiqueta-${tipo}`, type: 'symbol', source: 'geometrias', filter: filtroEtiqueta(cfg, tipo),
        layout: {
          'text-field': campoIdioma(cfg, 'etiqueta'), 'text-font': ['Noto Sans Italic'], 'text-size': LETRA.tamano, 'text-max-width': LETRA.ancho,
          'text-transform': 'uppercase', 'text-letter-spacing': LETRA.separacion, 'text-line-height': LETRA.linea, 'symbol-placement': tipo === 'linea' ? 'line' : 'point',
          ...(tipo === 'linea' ? {} : EN_SU_SITIO),
        },
        paint: { 'text-color': ['get', 'color'], 'text-halo-color': COLOR.halo, 'text-halo-width': 1.4, 'text-opacity': opacidadGeometria(0.95) },
      })),

      // Lugares con su nombre de cada época.
      { id: 'lugares-punto', type: 'circle', source: 'lugares', filter: filtroBase('lugares'), paint: { 'circle-radius': 2.5, 'circle-color': COLOR.textoLugar } },
      {
        id: 'lugares', type: 'symbol', source: 'lugares', filter: filtroBase('lugares'),
        layout: {
          'text-field': campoIdioma(cfg, 'nombre'), 'text-font': ['Noto Sans Italic'],
          'text-size': ['interpolate', ['linear'], ['get', 'importancia'], 1, 10.5, 5, 13],
          'text-offset': [0, 0.5], 'text-anchor': 'top', 'symbol-sort-key': ['-', 6, ['get', 'importancia']],
        },
        paint: { 'text-color': COLOR.textoLugar, 'text-halo-color': COLOR.halo, 'text-halo-width': 1.2 },
      },

      // Elementos: el anillo de selección y los símbolos.
      { id: 'seleccion', type: 'circle', source: 'elementos', filter: ['all', ['==', ['get', 'id'], ['global-state', 'seleccion']], FILTRO_VE], paint: { 'circle-radius': 21, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': COLOR.seleccion, 'circle-stroke-width': 3, 'circle-stroke-opacity': opacidadDelRasgo } },
      {
        id: 'elementos', type: 'symbol', source: 'elementos', filter: FILTRO_VE,
        layout: {
          'icon-image': ['get', 'icono'],
          'icon-size': ['interpolate', ['linear'], ['get', 'impacto'], 1, 0.6, 5, 1.05], 'icon-padding': ['get', 'margen'], // (modelo.js)
          // Los de más impacto se colocan primero: si dos chocan, se queda el más importante.
          // El seleccionado va siempre delante, para que se vea aunque choque con otro.
          'symbol-sort-key': ['case', ['==', ['get', 'id'], ['global-state', 'seleccion']], 0, ['-', 6, ['get', 'impacto']]],
          'text-field': campoIdioma(cfg, 'titulo'), 'text-font': ['Noto Sans Regular'], 'text-size': 12,
          'text-offset': [0, 1.5], 'text-anchor': 'top', 'text-max-width': 11, 'text-optional': true,
        },
        paint: {
          'icon-opacity': opacidadDelRasgo, 'text-opacity': opacidadDelRasgo,
          'text-color': COLOR.texto, 'text-halo-color': COLOR.halo, 'text-halo-width': 1.5,
        },
      },
      // «+3»: cuántos elementos más hay junto a uno, escondidos porque chocaban con él (cercanos.js). En la
      // esquina de arriba a la derecha de su icono (que crece con el impacto); no aparta nada.
      {
        id: 'cercanos', type: 'symbol', source: 'cercanos',
        layout: {
          'icon-image': 'distintivo-cercanos', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
          'icon-offset': ['interpolate', ['linear'], ['get', 'impacto'], 1, ['literal', [10, -10]], 5, ['literal', [15, -15]]],
          'text-field': ['concat', '+', ['to-string', ['get', 'n']]], 'text-font': ['Noto Sans Regular'], 'text-size': 10,
          'text-offset': ['interpolate', ['linear'], ['get', 'impacto'], 1, ['literal', [1, -0.95]], 5, ['literal', [1.5, -1.45]]],
          'text-allow-overlap': true, 'text-ignore-placement': true,
        },
        paint: { 'text-color': '#fbf7ee' },
      },
    ],
  };
}

export class Mapa {
  /**
   * @param {HTMLElement} contenedor
   * @param cfg configuración
   * @param {object} eventos
   * @param {(id: string) => void} eventos.onSeleccion  al pulsar un elemento (o una de sus formas)
   * @param {(objetivo: object, opciones: object) => Node} eventos.contenidoAviso  contenido del aviso
   *   de un símbolo ({tipo: 'elemento', elemento}) o de una forma ({tipo: 'forma', elemento, forma});
   *   con opciones.abrir, el aviso lleva un botón que abre el panel
   * @param {(lngLat) => Node|null} [eventos.menuEn]  lo que se ofrece al pulsar con el botón derecho (o
   *   mantener pulsado, en el móvil) en un punto del mapa: «Añadir un elemento aquí»
   */
  constructor(contenedor, cfg, { onSeleccion, contenidoAviso, menuEn }) {
    this.contenedor = contenedor;
    this.cfg = cfg;
    this.onSeleccion = onSeleccion;
    this.contenidoAviso = contenidoAviso;
    this.menuEn = menuEn;
    this.eligiendo = null; // mientras se elige un lugar en el mapa, la función que lo recibe
    this.modelo = null;
    this.anio = 0;
    this.margen = 0;
    this.estiloFronteras = 'auto';
    this.modoPaisaje = 'ninguno';
    this.relieve = false;
    this.ahorro = false;
    this.epocaFronteras = null; // época de las fronteras que se ve (ver js/fronteras.js)
    this.forzarFronteras = false;
    this.fronterasUltimo = new Ultimo(() => this.ponerFronteras(), 'fronteras');
    this.tandas = new Tandas(deprisa => this.rehacer(deprisa), ms => this.asentado(ms));
    this.soloSeleccion = new Map(); // «Su área, solo al seleccionarlo» en este dispositivo (solo-seleccion.js)
    this.trazando = null; // el dibujo que hay encima del mapa (dibujo.js), y el elemento cuyas formas se dibujan
    this.apartado = '';
    this.seleccionado = '';
  }

  /** Crea el mapa y espera a que cargue el estilo. */
  iniciar({ anio, centro = [15, 35], zoom = 1.6 }) {
    this.anio = anio;
    recargasEnOrden(maplibregl);
    retocarShaders(); // para los biomas y las manchas: sin bloques en el móvil y sin un arco blanco al inclinar el mapa (precision.js)
    // Que los hilos de MapLibre lean ellos mismos los datos grandes (ver maplibre-hilo.mjs).
    const hilos = maplibregl.importScriptInWorkers(new URL('./maplibre-hilo.mjs', import.meta.url).href)
      .catch(error => console.warn('Los hilos de MapLibre no han cargado lo de la app; lo hace el principal', error));
    for (const protocolo of PROTOCOLOS_DEL_MAR) maplibregl.addProtocol(protocolo, async ({ url }, { signal }) => ({ data: await leerMar(url, signal) }));
    this.map = new maplibregl.Map({
      container: this.contenedor,
      style: estilo(this.cfg, anio),
      center: centro,
      zoom,
      attributionControl: false, // los pone ponerControles
      dragRotate: false,
      maxPitch: INCLINACION_MAXIMA,
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.keyboard.disableRotation(); // Mayúsculas y las flechas son de la app (atajos.js)
    this.dejarInclinar(true);
    aplazarMascaras(this.map); // menos órdenes de dibujo en cada fotograma
    this.prepararVuelta();
    this.encuadre = new Encuadre(this.map);
    this.encuadreJusto = new Encuadre(this.map, 0.1); // para lo que cuesta más: cambiar el mar del mundo por una zona o una costa local
    this.relojes = new Relojes(this.map, anio, this.encuadre, ['rios', 'lagos', 'costas']);
    this.encuadre.alCambiar(() => { this.actualizarFronteras(); this.hielo?.mirar(); this.rios?.mirar(); });
    this.etiquetas = new Etiquetas(this.map, { fuente: 'geometrias', capa: 'geo-etiqueta-area', vecinas: VECINAS_ETIQUETA });
    // El indicador de carga del deslizador (ocupado.js): tras un cambio de año, o cuando una capa acaba de
    // prepararse, el mapa sigue «cargando» hasta que MapLibre lo ha dibujado todo ('idle').
    this.dibujando = false;
    this.map.on('idle', () => {
      if (this.dibujando) { this.dibujando = false; terminarCarga('mapa'); }
      if (this.porColocar) this.colocarAlrededor();
    });
    this.map.on('moveend', () => { this.porColocar = true; });
    this.map.on('zoom', () => ponerFondo(this.map, zoomPlano(this.cfg)));
    ponerFondo(this.map, zoomPlano(this.cfg));
    let trabajos = 0;
    escucharCarga(lista => {
      const ahora = lista.filter(nombre => nombre !== 'mapa').length;
      if (ahora < trabajos) this.marcarDibujo();
      trabajos = ahora;
    });
    // Sin conexión, las teselas del relieve que no se habían visto no llegan: esa parte se queda sin sombrear, sin más.
    // Los demás errores del mapa se anotan en la consola, como haría MapLibre sin este manejador.
    this.map.on('error', evento => {
      if (evento.sourceId === 'relieve') return;
      if (FUENTES_FRONTERAS.includes(evento.sourceId) && this.cliente?.urls) {
        // MapLibre no ha podido leer los blobs del hilo de las fronteras (algún navegador no deja): sin ellos.
        console.warn('Fronteras: sin blobs', evento.error);
        this.cliente.sinUrls();
        this.actualizarFronteras(true);
        return;
      }
      if (this.rios?.urls && this.rios.puestos.has(evento.sourceId)) {
        console.warn('Ríos: sin blobs', evento.error);
        this.rios.sinUrls();
        return;
      }
      if (this.zonasGeo?.urls && (evento.sourceId === 'rios' || (this.zonasGeo.activas.length && ['oceano', 'costa', 'lagos', 'costas-locales'].includes(evento.sourceId)))) {
        console.warn('Zonas de geografía: sin blobs', evento.error);
        this.zonasGeo.sinUrls();
        return;
      }
      if ((evento.sourceId === 'oceano' || evento.sourceId === 'costa') && this.costas?.urls && this.costas.actual >= 0) {
        console.warn('Costas: sin blobs', evento.error);
        this.costas.sinUrls();
        return;
      }
      console.error(evento.error || evento);
    });
    this.trama = new CapaTrama(maplibregl, this.map, () => this.cliente, 'fronteras-frente-linea', () => creditoDeFronteras(this.cfg));
    this.manchas = new Manchas(maplibregl, this.map);
    this.hallado = new Hallado(this.map);
    this.signos = new Signos(this.map); // los pequeños: los de los biomas, los oasis y los pantanos
    this.signos.actualizar(anio);
    this.terreno = ['oasis', 'pantano'].map(tipo => new Terreno(tipo, this.map, this.signos, this.relojes));
    // Los biomas van debajo de las fronteras (y del mar, que los recorta por la costa).
    this.paisaje = new Paisaje(maplibregl, this.map, new URL('.', location.href).href, 'fronteras-rendija', COLOR, this.signos, this.relojes, () => this.cfg.t('credito.biomas'));
    this.hielo = new Hielo(this.map, new URL('.', location.href).href, this.encuadre);
    this.costas = new Costas(this.map, new URL('.', location.href).href, { mar: COLOR.mar, tierra: COLOR.tierra }, this.encuadreJusto);
    // Las zonas de geografía: el mar y la costa de cada época pasan por ellas antes de llegar al mapa. Con ese mar se
    // calculan las desembocaduras.
    this.rios = new Rios(this.map, this.relojes, this.encuadre, ids => this.avisarDeNombres(ids));
    this.zonasGeo = new ZonasGeografia(this.map, new URL('.', location.href).href, this.encuadreJusto, hilos, { alPoner: capas => this.rios.setCapas(capas), marListo: () => this.costas.listo() });
    this.relievePropio = new RelievePropio(maplibregl, this.map, new URL('.', location.href).href);
    this.costas.salida = (clave, mar, costa) => this.zonasGeo.ponerMar(clave, mar, costa);
    this.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    this.ponerControles();
    // La escala (abajo a la izquierda, sobre el deslizador): mide en el centro del mapa (js/escala.js).
    this.escala = new Escala(() => this.cfg.idioma);
    this.map.addControl(this.escala, 'bottom-left');
    this.prepararInteraccion();
    return new Promise(resolve => this.map.once('load', () => {
      for (const [id, datos, opciones] of imagenesGeografia()) if (!this.map.hasImage(id)) this.map.addImage(id, datos, opciones);
      const distintivo = imagenDistintivo();
      if (!this.map.hasImage('distintivo-cercanos')) this.map.addImage('distintivo-cercanos', distintivo.datos, { pixelRatio: distintivo.pixelRatio });
      this.plegarCreditos();
      this.bruma = new Bruma(this.map, PRIMER_NOMBRE); // a lo lejos, con el mapa muy inclinado
      contarConElSuelo(this.map, zoomPlano(this.cfg));
      // Las fronteras (unos 21 MB) se cargan después, sin hacer esperar al mapa.
      this.conFronteras = this.cargarFronteras().catch(error => console.warn('Fronteras históricas no disponibles', error));
      this.hielo.cargar().then(() => this.hielo.actualizar(this.anio)).catch(error => console.warn('Hielo no disponible', error));
      const locales = fetch(new URL('base/aguas/costas.geojson', location.href)).then(r => r.json()).then(({ features }) => { this.relojes.conCambios('costas', cambiosDe(features)); this.costas.setLocales(features); return features; })
        .catch(error => { console.warn('Costas locales sin fechas', error); return []; });
      this.costas.cargarIndice().then(async () => {
        this.costas.actualizar(this.anio);
        // La tierra local que va como costa no se pinta encima, ni su costa (la dibuja ya la de esa época).
        const comoCosta = this.costas.localesComoCosta(), fuera = ['!', ['in', ['get', 'id'], ['literal', comoCosta]]];
        if (comoCosta.length) {
          this.map.setFilter('tierra-local', ['all', ['==', ['get', 'tipo'], 'tierra'], filtroBase('costas'), fuera]);
          this.map.setFilter('costa-local', ['all', ['==', ['get', 'tipo'], 'costa'], filtroBase('costas'), fuera]);
        }
        this.map.setFilter('costa-tierra-local', costaDeTierra((await locales).filter(({ properties: { tipo, id } }) => tipo === 'tierra' && !comoCosta.includes(id))));
      }).catch(error => console.warn('Costas de la prehistoria no disponibles', error));
      resolve();
    }));
  }

  /** Lo que pone MapLibre alrededor del mapa, en el idioma de la app: los botones del zoom y los créditos (ⓘ). */
  ponerControles() {
    const { cfg, map } = this;
    for (const nombre of CON_CREDITO) if (map.getSource(nombre)) map.getSource(nombre).attribution = cfg.t(`credito.${nombre}`);
    for (const nombre of ['fronteras', 'fronteras-lineas', 'fronteras-nombres']) if (map.getSource(nombre)) map.getSource(nombre).attribution = creditoDeFronteras(cfg);
    this.trama.ponerCredito();
    this.paisaje.ponerCredito();
    if (this.creditos) { this.sinCreditos(); map.removeControl(this.creditos); } // uno nuevo, que MapLibre no vuelve a leer los textos
    this.creditos = new maplibregl.AttributionControl({ compact: true, customAttribution: `${cfg.t('credito.base')} Natural Earth` });
    map.addControl(this.creditos, 'bottom-right');
    this.sinCreditos = creditosEnLista(this.contenedor.querySelector('.maplibregl-ctrl-attrib'), () => this.onLeyenda?.());
    this.plegarCreditos();
    for (const [clase, texto] of [['ctrl-zoom-in', conTecla(cfg.t('mapa.acercar'), 'zoom')], ['ctrl-zoom-out', conTecla(cfg.t('mapa.alejar'), 'zoom', 1)], ['ctrl-attrib-button', cfg.t('mapa.fuentes')]]) {
      const boton = this.contenedor.querySelector(`.maplibregl-${clase}`);
      boton.title = texto;
      boton.setAttribute('aria-label', texto);
    }
    map.getCanvas().setAttribute('aria-label', cfg.t('mapa.titulo'));
  }

  /** Los créditos empiezan plegados (el botón ⓘ los abre): desplegados quedarían debajo del deslizador. */
  plegarCreditos() {
    this.contenedor.querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show');
  }

  /**
   * Si el mapa se puede inclinar: con dos dedos, arrastrándolos a la vez arriba o abajo; con el ratón, arrastrando con el
   * botón derecho (un clic sin mover sigue abriendo el menú) o con Ctrl. Girarlo no se puede: el norte se queda arriba.
   */
  dejarInclinar(si) {
    const { touchPitch, dragRotate } = this.map;
    for (const gesto of [touchPitch, dragRotate]) gesto[si ? 'enable' : 'disable']();
    dragRotate._mouseRotate?.disable(); // de los dos movimientos del ratón de MapLibre, girar e inclinar, solo el segundo
  }

  /** Si las flechas, el + y el − son de MapLibre, que solo los oye con el foco en el mapa; si no, de la app (atajos.js). */
  dejarTeclas(si) { this.map.keyboard[si ? 'enable' : 'disable'](); }

  /**
   * Mueve el mapa un paso hacia el este (dx) o el sur (dy). El centro se mueve por el suelo, y no por la pantalla como hace
   * MapLibre: inclinado, cien píxeles hacia el horizonte son muchísimo más que cien hacia abajo.
   */
  mover(dx, dy) {
    const { lng, lat } = this.map.getCenter(), paso = PASO_TECLA / (512 * 2 ** this.map.getZoom());
    const visto = Math.max(0.35, Math.cos(this.map.getPitch() * Math.PI / 180)); // inclinado, de norte a sur se ve más corto
    const centro = [lng + 360 * dx * paso, latDe(Math.max(0, Math.min(1, mercY(lat) + dy * paso / visto)))];
    this.map.easeTo({ center: centro, duration: 300, easeId: 'flechas', easing: t => t * (2 - t) });
  }

  /** Inclina el mapa unos grados más (o menos, hasta dejarlo plano). */
  inclinar(grados) {
    this.map.easeTo({ pitch: Math.max(0, Math.min(this.map.getMaxPitch(), this.map.getPitch() + grados)), duration: 300 });
  }

  /**
   * En el móvil, si la app pasa un rato detrás de otras, la tarjeta gráfica
   * puede perder el mapa. Al volver, MapLibre lo rehace con las capas y los
   * datos que tenía, pero no con todo: ver reponer().
   *
   * Mientras no está, `map.vuelta` es la promesa de que vuelva. Si entre tanto
   * se le añadiera algo (los datos que acaban de llegar, una imagen que se
   * estaba pintando), MapLibre empezaría otro mapa, vacío, y se quedaría con él:
   * lo que llegue tiene que esperarla.
   */
  prepararVuelta() {
    const { map } = this, ponerEstilo = map.setStyle, empezarOtro = map._lazyInitEmptyStyle;
    // De los datos que leen sus hilos (maplibre-hilo.mjs), MapLibre solo tiene el envoltorio: los rehace vacíos.
    map.setStyle = (estilo, opciones) => {
      for (const fuente of Object.values(estilo?.sources || {})) if (fuente.data?.type === 'FeatureCollection' && !fuente.data.features) fuente.data = VACIO;
      return ponerEstilo.call(map, estilo, opciones);
    };
    map.on('webglcontextlost', () => { map.vuelta = new Promise(r => map.once('style.load', r)); });
    if (empezarOtro) map._lazyInitEmptyStyle = () => { if (!map.vuelta) empezarOtro.call(map); };
    map.on('webglcontextrestored', () => map.once('style.load', () => { map.vuelta = null; this.reponer(); }));
  }

  /**
   * Pone otra vez lo que MapLibre no guarda (los relojes y las opacidades, lo
   * seleccionado, y los datos que leen sus hilos) y lo que ha llegado mientras no
   * había mapa.
   */
  reponer() {
    if (this.alVolver) this.cargarDatos(...this.alVolver);
    this.relojes.reponer();
    this.hielo.reponer();
    this.paisaje.reponer();
    this.zonasGeo.reponer();
    this.rios.reponer();
    this.trama.reponer();
    this.epocaFronteras = null;
    this.actualizarFronteras(true);
    this.cercanosPuestos = null;
    this.porColocar = true;
    const { elemento, forma, marcadas } = this.manchas.resaltadas;
    this.map.setGlobalStateProperty('seleccion', elemento);
    this.map.setGlobalStateProperty('marcadas', comoEstado(marcadas));
    this.map.setGlobalStateProperty('forma', forma);
    this.setAnio(this.anio, this.margen); // puede ser otro, o que lo suyo se estuviera preparando
  }

  async cargarFronteras() {
    const cliente = new ClienteFronteras(new URL('.', location.href).href);
    await cliente.cargar();
    this.cliente = cliente;
    // Las fronteras de siempre si se arman en este hilo (las pruebas las miran por dentro); si no, el cliente.
    this.fronteras = cliente.local || cliente;
    await this.ponerFronterasPropias();
    this.actualizarFronteras(true);
  }

  /**
   * Las correcciones propias de las fronteras (base/propio/fronteras.geojson
   * del repositorio de datos) y las manchas de los elementos que sustituyen
   * formas del mapa político. Avisa con onFronteras cuando están puestas.
   */
  async ponerFronterasPropias() {
    if (!this.cliente) return;
    const sustituciones = this.modelo ? sustitucionesDe(this.modelo, this.soloSeleccion, this.seleccionado) : [];
    this.sustituyen = sustituciones.map(s => s.forma).join();
    const { propias, nombresPropios, nombresSustituidas } = await this.cliente.ponerPropias(this.modelo?.fronteras || [], sustituciones);
    this.nombresSustituidas = nombresSustituidas || {};
    this.relojes.conCambios('fronteras', cambiosDe([...propias.features, ...nombresPropios.features]));
    this.map.getSource('fronteras-propias').setData(propias);
    this.map.getSource('fronteras-nombres-propios').setData(nombresPropios);
    this.onFronteras?.();
  }

  /** Si con otra selección son otras las manchas que se ven y sustituyen formas del mapa político, este se vuelve a armar. */
  mirarSustituciones() {
    if (!this.cliente || !this.modelo || sustitucionesDe(this.modelo, this.soloSeleccion, this.seleccionado).map(s => s.forma).join() === this.sustituyen) return;
    this.ponerFronterasPropias().then(() => this.actualizarFronteras(true)).catch(error => console.warn('Fronteras propias', error));
  }

  /** Los nombres de las formas del mapa político que sustituye la mancha de un elemento (para su panel). */
  sustituidasPor(elemento) {
    const nombres = new Map();
    for (const g of elemento.geometrias) {
      for (const n of this.nombresSustituidas?.[g.id] || []) nombres.set(n.nombre_es || Object.values(n)[0], n);
    }
    return [...nombres.values()];
  }

  /**
   * Pone las fronteras del año actual, si han cambiado (o siempre, con
   * `forzar`). Manda lo último (ver ultimo.js): mientras se arman las de un
   * año, los cambios de año solo se apuntan, y al acabar se arman las del año
   * en que esté el mapa entonces.
   */
  actualizarFronteras(forzar = false) {
    if (forzar) this.forzarFronteras = true;
    else if (!this.fronterasUltimo.enMarcha && !this.cambianFronteras()) return; // ya están
    this.fronterasUltimo.pedir();
  }

  /** Si entre las fronteras que hay en el mapa y las del año de ahora cambia algo en lo que se ve. */
  cambianFronteras() {
    if (!this.cliente || this.epocaFronteras === null) return Boolean(this.cliente);
    return this.cliente.epoca(this.anio) !== this.epocaFronteras && cambiaAlgo(this.cliente.cambios, this.anioFronteras, this.anio, this.encuadre);
  }

  async ponerFronteras() {
    if (!this.forzarFronteras && !this.cambianFronteras()) return;
    if (!this.cliente) return;
    const anio = this.anio, epoca = this.cliente.epoca(anio);
    this.forzarFronteras = false;
    const { formas, lineas, nombres, trama } = await this.cliente.mapa(anio, this.cfg.idiomas.map(idioma => idioma.codigo));
    Object.assign(this, { epocaFronteras: epoca, anioFronteras: anio });
    this.map.getSource('fronteras').setData(formas);
    this.map.getSource('fronteras-lineas').setData(lineas);
    this.map.getSource('fronteras-nombres').setData(nombres);
    this.trama.poner(trama);
  }

  /**
   * Estilo de las fronteras: 'colores', 'lineas', 'ocultas' o 'auto' (según el
   * paisaje de fondo: colores sin él, líneas con los biomas, que los colores
   * taparían).
   */
  setEstiloFronteras(modo) {
    this.estiloFronteras = modo;
    const efectivo = modo === 'auto' ? (this.modoPaisaje === 'biomas' ? 'lineas' : 'colores') : modo;
    const estilo = ESTILOS_FRONTERA[efectivo === 'lineas' ? 'lineas' : 'colores'];
    for (const capa of CAPAS_FRONTERA) {
      const visible = efectivo !== 'ocultas' && !(SOLO_COLORES.includes(capa) && !estilo.relleno) && !(SOLO_LINEAS.includes(capa) && estilo.relleno);
      this.map.setLayoutProperty(capa, 'visibility', visible ? 'visible' : 'none');
    }
    for (const capa of VELOS) this.map.setLayoutProperty(capa, 'visibility', efectivo === 'colores' ? 'visible' : 'none');
    this.trama.setEstilo(efectivo === 'ocultas' ? '' : efectivo);
    if (efectivo === 'ocultas') return;
    this.map.setPaintProperty('fronteras-linea', 'line-width', estilo.nitida.ancho);
    this.map.setPaintProperty('fronteras-linea', 'line-color', estilo.nitida.color);
    this.map.setPaintProperty('fronteras-linea-difusa', 'line-width', estilo.difusa.ancho);
    this.map.setPaintProperty('fronteras-linea-difusa', 'line-blur', estilo.difusa.desenfoque);
    this.map.setPaintProperty('fronteras-linea-difusa', 'line-color', estilo.difusa.color);
  }

  /** El aviso del mapa (una sola caja, para todo) y lo que hacen el ratón y el dedo (puntero.js). */
  prepararInteraccion() {
    this.aviso = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 14, className: 'aviso-mapa', maxWidth: '280px' });
    this.avisoDe = ''; // qué muestra ahora el aviso, para no rehacerlo a cada movimiento del ratón
    this.puntero = new Puntero(this, this.cfg.ajusteNumero('mapa.aviso_espera', 2));
  }

  /** Cuándo sale el aviso de las formas de un elemento: 'pasar', 'clic' o 'quieto' (ver puntero.js). */
  setAvisoFormas(modo) { this.puntero.setModo(modo); }

  /** Si el aviso ha salido con un clic y tiene botones: se queda hasta el siguiente clic. */
  get avisoFijo() { return ['menu', 'geografia'].includes(this.avisoDe) || this.avisoDe.endsWith('|boton'); }

  /** El botón del aviso que abre el elemento, si lo tiene. */
  get botonAbrir() { return this.aviso.isOpen() ? this.aviso.getElement().querySelector('.aviso-abrir') : null; }

  /** Lo que hay bajo un punto de la pantalla, con un margen en píxeles: {tipo, elemento, forma?, coordenadas?} o null. */
  objetivoEn(punto, radio) {
    const capas = CAPAS_PULSABLES.filter(capa => this.map.getLayer(capa));
    const caja = [[punto.x - radio, punto.y - radio], [punto.x + radio, punto.y + radio]];
    const encontradas = this.map.queryRenderedFeatures(caja, { layers: capas });
    if (!encontradas.length) return null;
    const f = encontradas.reduce((mejor, g) => (CAPAS_PULSABLES.indexOf(g.layer.id) < CAPAS_PULSABLES.indexOf(mejor.layer.id) ? g : mejor));
    if (f.layer.id === 'cercanos') return { tipo: 'cercanos', elemento: f.properties.id, n: f.properties.n, dmin: f.properties.dmin, otros: f.properties.otros, coordenadas: f.geometry.coordinates };
    if (f.layer.id === 'elementos') return { tipo: 'elemento', elemento: f.properties.id, coordenadas: f.geometry.coordinates };
    return { tipo: 'forma', elemento: f.properties.elemento, forma: f.properties.id };
  }

  mostrarAviso(objetivo, lngLat, opciones = {}) {
    const clave = `${objetivo.tipo}|${objetivo.elemento}|${objetivo.forma || ''}|${opciones.abrir ? 'boton' : ''}`;
    if (clave !== this.avisoDe || !this.aviso.isOpen()) {
      const contenido = objetivo.tipo === 'cercanos'
        ? Object.assign(document.createElement('div'), { className: 'aviso-cercanos', textContent: this.cfg.t('cercanos.aviso', { n: objetivo.n }) })
        : this.contenidoAviso(objetivo, opciones);
      if (!contenido) { this.quitarAviso(); return; }
      this.aviso.setDOMContent(contenido).setOffset(objetivo.tipo === 'forma' ? 10 : 20);
      this.avisoDe = clave;
    }
    this.aviso.setLngLat(lngLat);
    if (!this.aviso.isOpen()) this.aviso.addTo(this.map);
  }

  mostrarMenu(lngLat, contenido) {
    const caja = document.createElement('div');
    caja.append(...contenido);
    this.quitarAviso();
    this.aviso.setDOMContent(caja).setOffset(6).setLngLat(lngLat).addTo(this.map);
    this.avisoDe = 'menu';
  }

  quitarAviso() {
    this.puntero?.parar();
    this.aviso?.remove();
    this.avisoDe = '';
  }

  /**
   * Espera a que se toque el mapa y devuelve ese punto ({lng, lat}, y con qué
   * zoom), o null si se cancela (cancelarElegir()). Mientras, tocar un elemento
   * no lo abre.
   */
  elegirLugar() {
    this.cancelarElegir();
    this.quitarAviso();
    this.map.getCanvas().style.cursor = 'crosshair';
    return new Promise(resolver => {
      this.eligiendo = lugar => {
        this.eligiendo = null;
        this.map.getCanvas().style.cursor = '';
        resolver(lugar ? { lng: lugar.lng, lat: lugar.lat, zoom: this.map.getZoom() } : null);
      };
    });
  }

  cancelarElegir() {
    this.eligiendo?.(null);
  }

  /**
   * Un clic en la geografía de detalle (fuera de los elementos): un aviso con
   * su nombre, qué es, sus años, su nota y de dónde sale su forma; si lleva
   * `elemento`, un botón que abre ese elemento. Devuelve si había algo.
   */
  mostrarGeografia(punto, lngLat, radio) {
    if (!this.modelo?.geografia?.length) return false;
    const caja = [[punto.x - radio, punto.y - radio], [punto.x + radio, punto.y + radio]];
    const capas = CAPAS_GEOGRAFIA.filter(capa => this.map.getLayer(capa));
    // La más prioritaria: el mapa las da de arriba abajo, y las orillas de los ríos van debajo del mar.
    const [encontrada] = this.map.queryRenderedFeatures(caja, { layers: capas }).sort((a, b) => capas.indexOf(a.layer.id) - capas.indexOf(b.layer.id));
    const g = encontrada && this.modelo.geografia.find(x => x.id === encontrada.properties.id);
    if (!g) return false;
    const { cfg } = this;
    const p = g.feature.properties || {};
    const nombre = cfg.campo(p, 'nombre');
    const caja2 = document.createElement('div');
    caja2.className = 'aviso-geografia';
    caja2.append(Object.assign(document.createElement('strong'), { textContent: nombre || cfg.t(`geografia.${g.tipo}`) }));
    caja2.append(Object.assign(document.createElement('span'), { textContent: [nombre ? cfg.t(`geografia.${g.tipo}`) : '', this.fechasGeografia(p)].filter(Boolean).join(' · ') }));
    this.ponerDetalles(caja2, p);
    this.aviso.setDOMContent(caja2).setOffset(10).setLngLat(lngLat);
    this.avisoDe = 'geografia';
    if (!this.aviso.isOpen()) this.aviso.addTo(this.map);
    return true;
  }

  /** Las fechas de una forma de la geografía de detalle, para su aviso ('' si no tiene). */
  fechasGeografia({ desde, hasta }) {
    const { cfg } = this;
    try {
      if (desde && hasta) return formatearRango(leerFecha(String(desde)), leerFecha(String(hasta)), cfg);
      if (desde) return cfg.t('geografia.desde', { fecha: formatearRango(leerFecha(String(desde)), null, cfg) });
      if (hasta) return cfg.t('geografia.hasta', { fecha: formatearRango(leerFecha(String(hasta)), null, cfg) });
    } catch { /* fechas mal escritas: ya hay un aviso de datos */ }
    return '';
  }

  /** El final de su aviso: la nota, de dónde sale la forma y el botón que abre su elemento. */
  ponerDetalles(caja, p) {
    const { cfg } = this;
    const nota = cfg.comun(p, 'nota'), fuente = cfg.comun(p, 'fuente');
    if (nota) caja.append(Object.assign(document.createElement('p'), { textContent: nota }));
    if (fuente) caja.append(Object.assign(document.createElement('small'), { textContent: cfg.t('geografia.fuente', { fuente }) }));
    const elemento = p.elemento && this.modelo.elementos.get(p.elemento);
    if (elemento) {
      const boton = Object.assign(document.createElement('button'), { type: 'button', className: 'aviso-abrir', textContent: cfg.t('geografia.abrir', { titulo: cfg.campo(elemento.fila, 'titulo') }) });
      boton.addEventListener('click', () => { this.quitarAviso(); this.onSeleccion(elemento.id); });
      caja.append(boton);
    }
  }

  /** Si en ese punto de la pantalla se ve hielo, el año de su mapa (el más cercano al del deslizador); si no, null. */
  hieloEn(punto) {
    if (!this.hielo.pasos) return null;
    const [i, j, f] = this.hielo.entre(this.anio);
    const partes = new Set(this.map.queryRenderedFeatures(punto, { layers: ['hielo'] }).map(x => x.properties.parte));
    const visible = partes.has('comun') || (partes.has('viejo') && f < 0.5) || (partes.has('nuevo') && f >= 0.5);
    return visible ? this.hielo.pasos[f < 0.5 ? i : j].anio : null;
  }

  /**
   * Al pulsar el mapa donde no hay ningún elemento: con los biomas encendidos,
   * qué bioma hay en ese punto y ese año (cajaBioma); y con las fronteras a la
   * vista, si ahí no hay un estado, qué había: un pueblo, una cultura… o nada en
   * ninguna fuente (un hueco en el mapa político puede ser tierra sin estado o
   * que a las fuentes les falte). En el mar o en un lago, nada.
   */
  async mostrarLugar(lngLat) {
    const punto = this.map.project(lngLat);
    if (this.esAgua(punto)) return;
    const turno = (this.turnoLugar = (this.turnoLugar || 0) + 1);
    const [bioma, sinEstado] = await Promise.all([this.modoPaisaje === 'biomas' ? this.cajaBioma(lngLat, punto) : null, this.sinEstado(lngLat, punto)]);
    if (turno !== this.turnoLugar || !(bioma || sinEstado)) return; // mientras tanto se ha pulsado en otro sitio, o no hay nada que decir
    const caja = bioma?.caja || Object.assign(document.createElement('div'), { className: 'aviso-bioma' });
    if (sinEstado) caja.append(sinEstado);
    this.aviso.setDOMContent(caja).setOffset(10).setLngLat(lngLat);
    this.avisoDe = bioma?.boton ? 'geografia' : 'bioma'; // con un botón dentro, se queda hasta el siguiente clic
    if (!this.aviso.isOpen()) this.aviso.addTo(this.map);
  }

  /**
   * Lo que se dice de un punto en el que no hay un estado en el año del
   * deslizador: el nombre de lo que había, qué era y de dónde sale, o que las
   * fuentes de las fronteras no tienen ahí nada. Si hay un estado, null.
   */
  async sinEstado(lngLat, punto) {
    const { cfg } = this;
    if (this.estiloFronteras === 'ocultas' || !this.cliente?.cortes || this.hieloEn(punto) !== null) return null;
    const { lng, lat } = lngLat.wrap(), anio = this.anio;
    const lugar = await this.cliente.sinEstadoEn([lng, lat], anio).catch(error => { console.warn('Fronteras: no se sabe qué hay ahí', error); return null; });
    if (!lugar) return null;
    const caja = Object.assign(document.createElement('div'), { className: 'aviso-sin-estado' }), fuentes = lugar.aMano ? cfg.t('fronteras.a_mano') : lugar.fuentes?.join(', ') || cfg.comun(lugar.propia || {}, 'fuente');
    if (lugar.clase) {
      const poner = (etiqueta, textContent) => textContent && caja.append(Object.assign(document.createElement(etiqueta), { textContent }));
      poner('strong', cfg.campo(lugar.nombres, 'nombre'));
      poner('span', cfg.t(`fronteras.clase.${lugar.clase}`));
      poner('small', fuentes && cfg.t('fronteras.fuente', { fuente: fuentes }));
    } else caja.textContent = cfg.t('fronteras.sin_estado', { fecha: formatearDecimal(anio, 'y', cfg), fuentes });
    return caja;
  }

  /**
   * El aviso con el bioma de un punto en el año del deslizador y la altura
   * media del terreno: {caja, boton: si lleva uno}, o null si no se sabe nada.
   * Si hay un área de bioma de tus datos, manda ella, y el aviso dice también
   * sus fechas y de dónde sale.
   */
  async cajaBioma(lngLat, punto) {
    // Donde se ve el hielo (hielo.js, de otra fuente que los biomas), el aviso dice «hielo» y la fecha de su mapa.
    const hielo = this.hieloEn(punto);
    const area = hielo === null ? this.paisaje.areaEn(lngLat, punto, this.cfg.idioma) : null;
    const bioma = hielo !== null ? { ...this.paisaje.hielo(this.cfg.idioma), clase: null, anio: hielo }
      : area || this.paisaje.biomaEn(lngLat.lng, lngLat.lat, this.anio, this.cfg.idioma);
    const altura = await this.alturaEn(lngLat.lng, lngLat.lat).catch(error => { console.warn('Altura no disponible', error); return null; });
    if (!bioma?.grupo && altura === null) return null;
    const caja = document.createElement('div');
    caja.className = 'aviso-bioma';
    if (bioma?.grupo) {
      const titulo = document.createElement('strong');
      titulo.textContent = bioma.grupo;
      titulo.style.setProperty('--color-bioma', bioma.color);
      caja.append(titulo);
      const mas = area ? this.cfg.campo(area.datos, 'nombre') : bioma.clase;
      if (mas && mas !== bioma.grupo) caja.append(Object.assign(document.createElement('span'), { textContent: mas }));
    }
    if (altura !== null) caja.append(Object.assign(document.createElement('span'), { className: 'aviso-altura', textContent: this.textoAltura(altura) }));
    if (area) {
      const { cfg } = this, { fase } = area;
      const cuando = [this.fechasGeografia(area.datos)];
      if (fase) cuando.push(cfg.t(`bioma.${fase}`, { fecha: formatearRango(leerFecha(String(area.datos[fase === 'extiende' ? 'pleno_desde' : 'hasta'])), null, cfg) }));
      const texto = cuando.filter(Boolean).join(' · ');
      if (texto) caja.append(Object.assign(document.createElement('span'), { textContent: texto }));
      this.ponerDetalles(caja, area.datos);
    } else if (bioma?.grupo) {
      // Los mapas del modelo son de «hace tantos años» (antes de 1950); el último, de la época preindustrial.
      const hace = 1950 - bioma.anio;
      const texto = hace <= 0 ? this.cfg.t('paisaje.preindustrial') : this.cfg.t('paisaje.modelo', { anios: hace.toLocaleString(this.cfg.idioma) });
      caja.append(Object.assign(document.createElement('small'), { textContent: texto }));
    }
    return { caja, boton: Boolean(area?.datos.elemento) };
  }

  /**
   * ¿Se ve agua en ese punto de la pantalla? Lo que esté más arriba de lo que
   * dibuja agua o tierra en el mapa de ese año: el mar (el de hoy o el de la
   * época), los lagos, el mar de las costas locales y la geografía de detalle.
   */
  esAgua(punto) {
    const agua = ['oceano', 'lagos', 'mar-local', 'geografia-mar', 'geografia-lago'];
    const capas = [...agua, 'tierra-local'].filter(capa => this.map.getLayer(capa));
    const encima = this.map.queryRenderedFeatures(punto, { layers: capas })[0];
    return Boolean(encima && agua.includes(encima.layer.id));
  }

  /** El texto de la altura: redondeada (es una media de unos 4 km), «casi al nivel del mar» o bajo él. */
  textoAltura(metros) {
    const redondo = Math.round(Math.abs(metros) / 10) * 10;
    if (redondo < 20) return this.cfg.t('altura.nivel_mar');
    return this.cfg.t(metros > 0 ? 'altura.sobre' : 'altura.bajo', { m: redondo.toLocaleString(this.cfg.idioma) });
  }

  /**
   * La altura media del terreno en un punto (en metros; null si no hay
   * datos): de las teselas del relieve sombreado (base/relieve/, GEBCO en
   * celdas de 2′, en el zoom 4, el de más detalle), interpolada entre los
   * cuatro píxeles más cercanos. Guarda las últimas teselas leídas.
   */
  async alturaEn(lon, lat) {
    if (Math.abs(lat) > 85.05) return null;
    // En una región con relieve detallado, la suya.
    const detallada = await this.relievePropio.alturaEn(lon, lat).catch(() => null);
    if (detallada !== null) return detallada;
    const ZOOM = 4, LADO = 512, mundo = LADO * 2 ** ZOOM;
    const x = ((lon + 180) / 360) * mundo;
    const y = ((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * mundo;
    const tx = Math.min(2 ** ZOOM - 1, Math.floor(x / LADO)), ty = Math.min(2 ** ZOOM - 1, Math.floor(y / LADO));
    this.teselasAltura ??= new Map();
    const clave = `${tx}/${ty}`;
    if (!this.teselasAltura.has(clave)) {
      const url = new URL(`base/relieve/${ZOOM}/${tx}/${ty}.webp`, location.href);
      this.teselasAltura.set(clave, fetch(url).then(async r => {
        if (!r.ok) throw new Error(`${url.pathname}: ${r.status}`);
        // Sin convertir colores ni premultiplicar: los valores de los píxeles son números, no colores.
        const imagen = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
        const lienzo = document.createElement('canvas');
        lienzo.width = imagen.width;
        lienzo.height = imagen.height;
        const g = lienzo.getContext('2d', { willReadFrequently: true });
        g.drawImage(imagen, 0, 0);
        return g.getImageData(0, 0, imagen.width, imagen.height);
      }));
      if (this.teselasAltura.size > 6) this.teselasAltura.delete(this.teselasAltura.keys().next().value);
    }
    let datos;
    try {
      datos = await this.teselasAltura.get(clave);
    } catch (error) {
      this.teselasAltura.delete(clave); // otra vez la próxima (sin conexión, por ejemplo)
      throw error;
    }
    // «terrarium»: altura + 32768 = R·256 + G + B/256.
    const pixel = (px, py) => {
      const i = (Math.min(datos.height - 1, Math.max(0, py)) * datos.width + Math.min(datos.width - 1, Math.max(0, px))) * 4;
      return datos.data[i] * 256 + datos.data[i + 1] + datos.data[i + 2] / 256 - 32768;
    };
    const px = x - tx * LADO - 0.5, py = y - ty * LADO - 0.5;
    const x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0;
    return (pixel(x0, y0) * (1 - fx) + pixel(x0 + 1, y0) * fx) * (1 - fy) + (pixel(x0, y0 + 1) * (1 - fx) + pixel(x0 + 1, y0 + 1) * fx) * fy;
  }

  /** Enciende o apaga el relieve sombreado. */
  setRelieve(encendido) {
    this.relieve = !!encendido;
    this.map.setLayoutProperty('relieve', 'visibility', this.relieve ? 'visible' : 'none');
  }

  /** Las texturas de los biomas al acercarse (texturas.js), con los biomas encendidos. */
  setTexturas(encendido) {
    this.texturas = !!encendido;
    this.paisaje.setTexturas(this.texturas);
    this.ponerLeyenda();
  }

  /**
   * Menos resolución: en una pantalla de mucha densidad (dos o tres píxeles
   * por punto), el mapa se dibuja con uno; la tarjeta gráfica pinta de dos a
   * nueve veces menos píxeles, a cambio de algo menos de nitidez.
   */
  setAhorro(encendido) {
    this.ahorro = !!encendido;
    this.map.setPixelRatio(this.ahorro ? 1 : null); // null: la de la pantalla (y la sigue si cambia)
  }

  /** Ha vuelto la conexión: pide otra vez lo que no se pudo descargar ('costas', 'relieve'). */
  reintentar(cosas) {
    if (cosas.has('costas')) this.costas.actualizar(this.anio);
    if (cosas.has('relieve')) this.map.refreshTiles('relieve');
  }

  /**
   * Paisaje de fondo: 'ninguno' o 'biomas'. Con los biomas, las fronteras en
   * modo automático pasan a líneas. Lanza un Error si no se pueden cargar.
   */
  async setPaisaje(modo) {
    this.modoPaisaje = modo === 'biomas' ? 'biomas' : 'ninguno';
    this.setEstiloFronteras(this.estiloFronteras);
    try {
      await this.paisaje.poner(this.modoPaisaje === 'biomas', this.anio);
    } catch (error) {
      this.modoPaisaje = 'ninguno';
      this.setEstiloFronteras(this.estiloFronteras);
      throw error;
    } finally {
      this.ponerLeyenda();
    }
  }

  /** La leyenda de los biomas (plegable), en la esquina de abajo a la derecha, si están puestos. */
  ponerLeyenda() {
    if (!this.leyenda) {
      this.leyenda = document.createElement('details');
      this.leyenda.className = 'leyenda-paisaje';
      this.leyenda.open = this.leyendaAbierta ?? !window.matchMedia('(max-width: 700px)').matches; // en el móvil, plegada, si no se dice otra cosa
      // Al pulsarla se pliega sola después de esto: lo que se guarda es lo contrario de lo que hay.
      this.leyenda.addEventListener('click', e => { if (e.target.closest('summary')) this.alPlegarLeyenda?.(!this.leyenda.open); });
      document.body.append(this.leyenda);
    }
    this.leyenda.hidden = this.modoPaisaje !== 'biomas';
    if (!this.leyenda.hidden) {
      const { cfg } = this, nota = [cfg.t('paisaje.nota'), this.modelo?.biomas?.length ? cfg.t('paisaje.nota_propias') : ''].filter(Boolean).join(' ');
      this.leyenda.replaceChildren(...contenidoDeLeyenda(this.paisaje.leyenda(cfg.idioma), { titulo: cfg.t('paisaje.leyenda'), nota, conTexturas: this.texturas }));
    }
    this.onLeyenda?.(); // la app la coloca junto al deslizador (ver colocarLoDeAbajo en js/app.js)
  }

  /** Pliega la leyenda (queda el título) o la despliega. Devuelve si la hay: sin biomas, no. */
  alternarLeyenda() {
    if (!this.leyenda || this.leyenda.hidden) return false;
    this.leyenda.open = !this.leyenda.open;
    this.alPlegarLeyenda?.(this.leyenda.open);
    return true;
  }

  /** Carga (o recarga) los datos y los símbolos en el mapa. */
  cargarDatos(modelo, simbolos, fuente) {
    this.modelo = modelo;
    this.alVolver = this.map.vuelta ? [modelo, simbolos, fuente] : null; // ahora no hay mapa: cuando vuelva (reponer)
    if (this.alVolver) return;
    this.relievePropio.poner(modelo.relieve || [], fuente);
    for (const [clave, imagen] of simbolos) {
      if (this.map.hasImage(clave)) this.map.updateImage(clave, imagen);
      else this.map.addImage(clave, imagen, { pixelRatio: PIXEL_RATIO });
    }
    // Un elemento de una categoría desconocida usa el símbolo genérico de su tipo.
    const elementos = geojsonElementos(modelo, this.cfg);
    for (const f of elementos.features) if (!simbolos.has(f.properties.icono)) f.properties.icono = `desconocida|${f.properties.tipo}`;
    this.relojes.conRasgos('elementos', [...modelo.elementos.values()].map(({ id, span }) => (
      { id, visible: (t, margen) => seVe(t, span, margen), cuanto: (t, margen) => opacidadEn(t, span, margen) })), true);
    this.map.getSource('elementos').setData(this.relojes.marcar('elementos', elementos));
    this.porColocar = true;
    const geometrias = geojsonGeometrias(modelo, this.cfg, this.soloSeleccion);
    this.manchas.poner(geometrias.features, { tierra: 'geo-area', mar: 'geo-area-mar' });
    this.relojes.conRasgos('geometrias', geometrias.features.map(({ properties: p }) => (
      { id: p.clave, visible: (t, margen) => seVe(t, p, margen) && seVeForma(t, p), cuanto: (t, margen) => opacidadEn(t, p, margen) * factorEn(t, p) })), true);
    this.ponerGeometrias(geometrias);
    this.manchas.actualizar(this.anio, this.margen);
    const lugares = geojsonLugares(modelo, this.cfg);
    this.relojes.conCambios('lugares', cambiosDe(lugares.features));
    this.map.getSource('lugares').setData(lugares);
    this.cargarGeografia(modelo);
    this.paisaje.setAreas(modelo.biomas || [], this.cfg.biomas);
    this.ponerLeyenda(); // los biomas de tus datos, si hay
    this.hayRutas = [...modelo.elementos.values()].some(el => el.geometrias.some(g => g.forma === 'ruta'));
    this.actualizarRutas();
    this.ponerFronterasPropias().then(() => this.actualizarFronteras(true)).catch(error => console.warn('Fronteras propias', error));
  }

  /** La geografía de detalle, cada cosa a quien la dibuja, y las zonas que cambian la capa base. */
  cargarGeografia(modelo) {
    const { features } = geojsonGeografia(modelo, this.cfg);
    const rasgos = (...tipos) => features.filter(f => tipos.includes(f.properties.tipo) && !f.properties.etiqueta);
    this.relojes.conCambios('geografia', cambiosDe(features));
    // Los ríos y los uadis van en curva y con sus remates, como los de la capa base (rios.js); lo demás, tal cual.
    this.map.getSource('geografia').setData({ type: 'FeatureCollection', features: features.filter(f => !['rio', 'uadi'].includes(f.properties.tipo)) });
    const nombres = [...modelo.nombres].filter(([id]) => /^(rio|lago)-/.test(id)).map(([id, suyos]) => [id, suyos.map(({ desde, hasta, fila }) => (
      { desde, hasta, textos: Object.fromEntries(this.cfg.idiomas.map(i => [`nombre_${i.codigo}`, fila[`nombre_${i.codigo}`] || ''])) }))]);
    this.rios.setPropios({
      rios: rasgos('rio', 'uadi'), canales: rasgos('canal'), aguas: rasgos('mar', 'lago'),
      zonas: modelo.zonasGeografia.filter(z => z.sustituye.has('rios')).map(z => z.geometria),
    }, nombres);
    const deTipo = tipo => modelo.geografia.filter(g => g.tipo === tipo);
    // Una `tierra` de los datos es una zona que solo le quita ese sitio al mar.
    this.zonasGeo.setZonas([...modelo.zonasGeografia, ...deTipo('tierra').map(({ id, desde, hasta, feature }) => ({ id, desde, hasta, sustituye: new Set(['costa']), geometria: feature.geometry }))]);
    for (const terreno of this.terreno) {
      const color = this.cfg.ajuste(`geografia.color_${terreno.tipo}`);
      terreno.poner(deTipo(terreno.tipo).map(({ desde, hasta, zoom, feature }) => ({ geometria: feature.geometry, desde, hasta, zoom, difusa: feature.properties?.difusa })),
        /^#[0-9a-f]{6}$/i.test(color) ? color : COLOR[terreno.tipo]);
    }
  }

  /** Un nombre de tus datos para un río o un lago que no hay en la capa base (una id mal escrita) se anota en los avisos. */
  avisarDeNombres(ids) {
    for (const id of this.modelo?.nombres.keys() || []) {
      if (!/^(rio|lago)-/.test(id) || ids.has(id)) continue;
      const aviso = new Aviso('dato.archivo', { archivo: 'nombres.csv', que: new Fallo('dato.agua', { id }) });
      if (!this.modelo.fallos.some(otro => String(otro) === String(aviso))) this.modelo.fallos.push(aviso);
    }
  }

  /** Resalta una forma (línea, área o ruta) por su id, o ninguna con ''. */
  resaltarForma(id) {
    this.map.setGlobalStateProperty('forma', id || '');
    this.manchas.resaltar('forma', id || '');
  }

  /**
   * Lleva la vista a una forma si no se ve entera en el hueco que dejan libre
   * el panel y el deslizador (`margen`: {top, bottom, left, right} en
   * píxeles), o si se ve tan pequeña que pasaría desapercibida.
   */
  mostrarForma(id, margen = {}) {
    const entrada = this.modelo?.formas.get(id);
    if (entrada) this.encuadrar(entrada.forma.feature.geometry, margen);
  }

  /**
   * Lo mismo con una geometría cualquiera. `cerca`: que llene el hueco, si hace falta acercarse (para dibujarla); si no,
   * se queda en el zoom 6 mientras ahí se distinga, para ver también lo que tiene alrededor.
   */
  encuadrar(geometria, margen = {}, cerca = false) {
    let oeste = 540, sur = 90, este = -540, norte = -90; // hasta 540: una forma puede seguir más allá del meridiano 180
    const recorrer = c => {
      if (typeof c[0] === 'number') { oeste = Math.min(oeste, c[0]); este = Math.max(este, c[0]); sur = Math.min(sur, c[1]); norte = Math.max(norte, c[1]); }
      else c.forEach(recorrer);
    };
    recorrer(geometria.coordinates);
    const caja = [[oeste, sur], [este, norte]];
    const relleno = this.hueco(margen, 40, 8), MINIMO = 100; // una forma de menos de 100 píxeles apenas se distingue: se acerca
    if (this.seVe(caja, relleno || rellenoDe(margen), MINIMO)) return;
    const maxZoom = cerca ? 20 : zoomEnQueMide(caja, MINIMO) <= 6 ? 6 : zoomEnQueMide(caja, BIEN_VISTA);
    this.map.fitBounds(caja, { padding: relleno || TODO_EL_MAPA, maxZoom: Math.min(20, maxZoom), duration: 900 });
  }

  /**
   * El hueco del mapa que dejan libre el panel, el deslizador y las barras, como relleno para encuadrar algo en él, con la
   * primera de esas holguras con la que quede sitio. null si no queda (un móvil con un panel abierto): entonces, todo el mapa.
   */
  hueco(margen, ...holguras) {
    const { clientWidth: ancho, clientHeight: alto } = this.map.getCanvas();
    return holguras.map(h => rellenoDe(margen, h)).find(r => r.left + r.right < ancho - 60 && r.top + r.bottom < alto - 60) || null;
  }

  /**
   * Si la caja [[oeste, sur], [este, norte]] se ve entera dentro del hueco
   * libre y mide al menos `minimo` píxeles. En el globo, lo que está muy lejos
   * del centro queda en el borde o en la otra cara, y cuenta como no visible.
   */
  seVe(caja, relleno, minimo) {
    const [[oeste, sur], [este, norte]] = caja;
    const esquinas = [[oeste, sur], [oeste, norte], [este, sur], [este, norte]];
    const centro = this.map.getCenter();
    if (esquinas.some(c => distanciaEnGrados([centro.lng, centro.lat], c) > 65)) return false;
    const { clientWidth: ancho, clientHeight: alto } = this.map.getCanvas();
    const puntos = esquinas.map(c => enPantalla(this.map, c));
    if (!puntos.every(Boolean)) return false; // con el mapa inclinado, lo que queda detrás de la cámara
    const dentro = puntos.every(p => p.x >= relleno.left && p.x <= ancho - relleno.right && p.y >= relleno.top && p.y <= alto - relleno.bottom);
    const xs = puntos.map(p => p.x), ys = puntos.map(p => p.y);
    const grande = Math.max(...xs) - Math.min(...xs) >= minimo || Math.max(...ys) - Math.min(...ys) >= minimo;
    return dentro && grande;
  }

  /**
   * Si se está viendo un elemento en el año `anio`: su símbolo, en el hueco que dejan el panel y las barras (`margen`); o,
   * si se está mirando una parte de sus áreas o rutas, el centro de ese hueco, dentro de lo que ocupan.
   */
  aLaVista(el, margen = {}, anio = this.anio) {
    const relleno = rellenoDe(margen, 0), caja = cajaDeFormas(el, anio);
    if (this.seVe([[el.lon, el.lat], [el.lon, el.lat]], relleno, 0)) return true;
    if (!caja) return false;
    const { clientWidth: ancho, clientHeight: alto } = this.map.getCanvas();
    const { lng, lat } = this.map.unproject([(relleno.left + ancho - relleno.right) / 2, (relleno.top + alto - relleno.bottom) / 2]).wrap();
    return lng >= caja[0][0] && lng <= caja[1][0] && lat >= caja[0][1] && lat <= caja[1][1];
  }

  /** Hasta el próximo 'idle' de MapLibre, el mapa cuenta como «cargando» en el indicador del deslizador. */
  marcarDibujo() {
    if (!this.map) return;
    if (!this.dibujando) {
      this.dibujando = true;
      empezarCarga('mapa');
    }
    this.map.triggerRepaint(); // para que haya un 'idle' aunque no cambie nada
  }

  /** Otra elección de «Su área, solo al seleccionarlo» (id del elemento → true o false; ver solo-seleccion.js). */
  setSoloSeleccion(eleccion) {
    this.soloSeleccion = eleccion;
    this.reponerGeometrias();
    this.mirarSustituciones();
  }

  /** Las áreas y las líneas, en su fuente, con las que se ven marcadas y las etiquetas de las pequeñas en su sitio. */
  ponerGeometrias(geometrias) {
    const suyas = this.sinApartadas(geometrias);
    this.etiquetas.preparar(suyas.features, p => this.cfg.campo(p, 'etiqueta'));
    this.map.getSource('geometrias').setData(this.relojes.marcar('geometrias', suyas, 'clave'));
    this.porColocar = true;
  }

  /** Las áreas y las líneas otra vez en el mapa, sin rehacer las imágenes de las manchas. */
  reponerGeometrias() {
    if (!this.modelo) return;
    const geometrias = geojsonGeometrias(this.modelo, this.cfg, this.soloSeleccion);
    this.manchas.cambiarSoloSeleccion(geometrias.features);
    this.ponerGeometrias(geometrias);
  }

  // ── Mientras se dibuja una forma (dibujo.js) ──

  /**
   * Prepara el mapa para dibujar una forma del elemento `id`: plano y con el
   * norte arriba (en el globo, la misma pincelada cubriría más o menos terreno
   * según dónde cayera), y sin las formas de ese elemento, que las enseña el
   * dibujo como van quedando.
   */
  empezarDibujo(dibujo, id) {
    this.quitarAviso();
    this.trazando = dibujo; // para avisarle cuando se mueva el deslizador
    this.map.setProjection({ type: 'mercator' });
    this.map.jumpTo({ center: this.map.getCenter().wrap(), bearing: 0, pitch: 0 });
    this.dejarInclinar(false);
    this.apartar(id);
  }

  acabarDibujo() {
    this.trazando = null;
    this.map.setProjection(proyeccion(this.cfg));
    this.dejarInclinar(true);
    this.apartar('');
  }

  /** Quita del mapa las formas de un elemento ('' las devuelve). */
  apartar(id) {
    this.apartado = id;
    this.manchas.apartar(id);
    this.reponerGeometrias();
    this.actualizarRutas();
  }

  sinApartadas({ type, features }) {
    return { type, features: this.apartado ? features.filter(f => f.properties.elemento !== this.apartado) : features };
  }

  /** Con el mapa quieto, lo que depende de qué símbolos se han dibujado: los distintivos «+3» y las etiquetas de las formas pequeñas. */
  colocarAlrededor() {
    this.porColocar = false;
    if (!this.modelo || !this.map.getSource('cercanos')) return;
    this.ponerCercanos();
    const vistas = this.relojes.vistos('geometrias'), { seleccion, forma, marcadas } = this.map.getGlobalState();
    this.etiquetas.colocar(p => vistas.has(p.clave) && (!p.soloSel || p.elemento === seleccion || p.id === forma || String(marcadas).includes(`|${p.id}|`))); // como en ALCANZABLE
  }

  /** Los distintivos «+3» de la vista actual, si han cambiado (ver cercanos.js). */
  ponerCercanos() {
    const datos = calcularCercanos(this.map, this.modelo, this.anio, this.margen, this.relojes.vistos('elementos')), clave = JSON.stringify(datos);
    if (clave === this.cercanosPuestos) return;
    this.cercanosPuestos = clave;
    this.map.getSource('cercanos').setData(datos);
  }

  /** Al pulsar un distintivo: el mapa encuadra su elemento y los que tenía escondidos (ver cercanos.js). */
  acercarCercanos(objetivo) {
    this.quitarAviso();
    let otros = [];
    try { otros = JSON.parse(objetivo.otros || '[]'); } catch { /* sin posiciones: solo se acerca */ }
    this.map.easeTo({ ...camaraParaCercanos(this.map, objetivo.coordenadas, otros, objetivo.dmin), duration: 700 });
  }

  /**
   * Cambia el año que se muestra. `margen` (en años) es la tolerancia que da el
   * zoom del deslizador. Lo que no cuesta cambia ya (opacidades, el recorrido de
   * las rutas); lo demás, en la tanda que toque (rehacer).
   */
  setAnio(anio, margen) {
    this.anio = anio;
    this.margen = margen;
    if (this.map.vuelta) return; // ahora no hay mapa (prepararVuelta)
    this.porColocar = true;
    this.marcarDibujo();
    this.quitarAviso(); // lo que había debajo puede haber desaparecido
    this.relojes.actualizar(anio, margen);
    this.actualizarRutas();
    this.manchas.actualizar(anio, margen);
    this.signos.actualizar(anio);
    for (const terreno of this.terreno) terreno.actualizar(anio);
    this.paisaje.fundir(anio);
    this.hielo.fundir(anio);
    this.trazando?.alCambiarAnio(anio);
    this.tandas.pedir();
  }

  /** Una tanda (tandas.js): pide todo lo que hay que preparar para el año de ahora. `deprisa`: el deslizador se está moviendo. */
  rehacer(deprisa) {
    const { anio } = this;
    this.porColocar = true;
    this.marcarDibujo();
    this.relojes.mirar();
    this.actualizarFronteras();
    this.paisaje.actualizar(anio, deprisa);
    this.hielo.actualizar(anio);
    this.costas.actualizar(anio, deprisa);
    this.zonasGeo.actualizar(anio, deprisa);
    this.rios.actualizar(anio);
  }

  /** Si está en el mapa todo lo del año del deslizador. */
  alDia() { return !this.tandas.enMarcha && this.asentado(); }

  /**
   * Si ya está en él todo lo que se había pedido, hace `ms`. Pasados los de PACIENCIA ya no se espera a lo que
   * preparan otros hilos (una costa que hay que recortar, unos biomas por pintar), menos a las fronteras.
   */
  asentado(ms = 0) { return this.map.areTilesLoaded() && !enCurso().some(nombre => nombre !== 'mapa' && (ms < PACIENCIA || nombre === 'fronteras')); }

  /** Las rutas, con el recorrido hecho hasta el año del deslizador. Casi siempre no hay ninguna a la vista, y no cambia nada. */
  actualizarRutas() {
    const rutas = this.hayRutas && this.modelo ? this.sinApartadas(geojsonRutas(this.modelo, this.cfg, this.anio, this.margen)) : VACIO;
    const texto = JSON.stringify(rutas);
    if (texto === (this.rutasPuestas ?? JSON.stringify(VACIO))) return;
    this.rutasPuestas = texto;
    this.map.getSource('rutas').setData(rutas);
  }

  /** Vuelve a escribir las etiquetas en el idioma actual. */
  actualizarIdioma() {
    this.map.setLayoutProperty('elementos', 'text-field', campoIdioma(this.cfg, 'titulo'));
    this.map.setLayoutProperty('lugares', 'text-field', campoIdioma(this.cfg, 'nombre'));
    for (const capa of ['aguas-nombre-rio-grande', 'aguas-nombre-rio', 'aguas-nombre-lago-grande', 'aguas-nombre-lago', 'fronteras-nombre', 'fronteras-nombre-propio', 'geografia-nombre', 'geografia-nombre-linea']) {
      this.map.setLayoutProperty(capa, 'text-field', campoIdioma(this.cfg, 'nombre'));
    }
    // El tamaño y la separación de las letras de un pueblo dependen de lo largo que sea su nombre.
    for (const { id, layout } of [false, true].map(propios => capaNombresPueblos(this.cfg, propios))) {
      for (const [propiedad, valor] of Object.entries(layout)) this.map.setLayoutProperty(id, propiedad, valor);
    }
    for (const tipo of ['area', 'linea']) {
      this.map.setLayoutProperty(`geo-etiqueta-${tipo}`, 'text-field', campoIdioma(this.cfg, 'etiqueta'));
      this.map.setFilter(`geo-etiqueta-${tipo}`, filtroEtiqueta(this.cfg, tipo));
    }
    this.porColocar = true; // en otro idioma miden otra cosa
    this.ponerLeyenda();
    this.ponerControles();
  }

  /** Marca un elemento como seleccionado (o ninguno, con ''). */
  seleccionar(id) {
    this.seleccionado = id || '';
    this.map.setGlobalStateProperty('seleccion', id || '');
    this.manchas.resaltar('elemento', id || '');
    this.mirarSustituciones();
  }

  /** Las formas que marca la página que se está leyendo (`resaltar`): mientras tanto, solo ellas. Sin ninguna, todas las del elemento. */
  marcarFormas(ids) {
    if (comoEstado(ids) === comoEstado(this.manchas.resaltadas.marcadas)) return;
    this.map.setGlobalStateProperty('marcadas', comoEstado(ids));
    this.manchas.resaltar('marcadas', ids);
  }

  /**
   * Lleva la vista a un elemento al que se llega por un enlace (o el primero
   * de un paquete en vista previa), con el zoom que le toca: sus áreas y rutas
   * de ese año, encuadradas; si no tiene, su punto, a un zoom según su
   * importancia (zoomPorImpacto: de cerca lo pequeño, de lejos lo grande). El
   * plano de un edificio se acerca lo que haga falta para verlo. Acerca o aleja;
   * si la vista ya es parecida, solo lo trae al hueco libre.
   */
  irAElemento(el, margen = {}, anio = this.anio) {
    const relleno = rellenoDe(margen), padding = this.hueco(margen, 40) || TODO_EL_MAPA;
    const zoomImpacto = zoomPorImpacto(el.impacto);
    const caja = cajaDeFormas(el, anio);
    let camara;
    if (caja) {
      camara = this.map.cameraForBounds(caja, { padding, maxZoom: Math.min(20, Math.max(zoomImpacto + 3, zoomEnQueMide(caja, BIEN_VISTA))) });
      if (!camara) { this.mostrarPunto(el.lon, el.lat, margen); return; }
      // Ya encuadrada (entera y a un zoom parecido): no se mueve.
      if (this.seVe(caja, relleno, 0) && Math.abs(this.map.getZoom() - camara.zoom) < 0.75) return;
    } else {
      if (Math.abs(this.map.getZoom() - zoomImpacto) < 0.75) { this.mostrarPunto(el.lon, el.lat, margen); return; }
      // El punto queda en el centro del hueco libre, no en el del mapa.
      const desplazamiento = [((margen.left || 0) - (margen.right || 0)) / 2, ((margen.top || 0) - (margen.bottom || 0)) / 2];
      camara = { center: [el.lon, el.lat], zoom: zoomImpacto, offset: desplazamiento };
    }
    this.map.easeTo({ ...camara, duration: 1000 });
  }

  /** Todo lo que tiene nombre en la capa base, para el buscador (indice-nombres.js), cuando estén las fronteras. */
  async indiceDeNombres() {
    await this.conFronteras;
    return this.cliente.indice();
  }

  /**
   * Va a algo que se ha elegido en el buscador y lo señala un momento (hallado.js).
   * @param {object} sitio  `geometria`; o `punto`, [lon, lat], y lo que mide (`tam`, en km) o el zoom desde el que se ve bien
   * @param {object} margen  lo que tapan el panel y las barras, como en mostrarForma
   * @param {boolean} politico  si es del mapa político
   */
  irAHallado({ geometria, punto, tam = 0, zoom = 6 }, margen = {}, politico = false) {
    if (geometria) this.encuadrar(partePrincipal(geometria), margen);
    else {
      const llena = tam ? Math.log2(BIEN_VISTA * 40075 * Math.cos(punto[1] * Math.PI / 180) / (512 * tam)) : zoom;
      const desplazamiento = [((margen.left || 0) - (margen.right || 0)) / 2, ((margen.top || 0) - (margen.bottom || 0)) / 2];
      if (this.map.getZoom() >= llena - 0.5 && (!tam || this.map.getZoom() < llena + 3)) this.mostrarPunto(...punto, margen);
      else this.map.easeTo({ center: punto, zoom: Math.min(12, Math.max(1.5, llena)), offset: desplazamiento, duration: 1000 });
    }
    this.hallado.senalar(geometria || { type: 'Point', coordinates: punto }, politico);
  }

  /** Lleva la vista a un punto si no se ve en el hueco libre (`margen`, como en mostrarForma). */
  mostrarPunto(lon, lat, margen = {}) {
    if (this.seVe([[lon, lat], [lon, lat]], rellenoDe(margen), 0)) return;
    // El punto queda en el centro del hueco libre, no en el del mapa.
    const desplazamiento = [((margen.left || 0) - (margen.right || 0)) / 2, ((margen.top || 0) - (margen.bottom || 0)) / 2];
    this.map.easeTo({ center: [lon, lat], offset: desplazamiento, duration: 800 });
  }

  get vista() {
    const c = this.map.getCenter();
    return { centro: [c.lng, c.lat], zoom: this.map.getZoom() };
  }

  /** Vuelve a una vista de antes (la de `vista`, con su inclinación si la lleva). */
  irAVista({ centro, zoom, inclinacion = 0 }) {
    this.map.easeTo({ center: centro, zoom, pitch: inclinacion, duration: 800 });
  }
}

/**
 * De un territorio en varios trozos, los que hay que encuadrar para verlo: el mayor y los que no son mucho menores. Si aun
 * así dan media vuelta al mundo (un imperio con colonias, o el que cruza el meridiano 180), solo el mayor.
 */
function partePrincipal(geometria) {
  if (geometria.type !== 'MultiPolygon' || geometria.coordinates.length < 2) return geometria;
  const areas = geometria.coordinates.map(([borde]) => areaKm2(borde)), mayor = Math.max(...areas);
  const parte = suelo => ({ type: 'MultiPolygon', coordinates: geometria.coordinates.filter((_, i) => areas[i] >= suelo * mayor) });
  const grandes = parte(0.12), lons = grandes.coordinates.flatMap(([borde]) => borde.map(p => p[0]));
  return lons.reduce((a, b) => Math.max(a, b)) - lons.reduce((a, b) => Math.min(a, b)) > 150 ? parte(1) : grandes;
}

/** Unas ids entre barras («|una|otra|»), para buscar una de ellas en una expresión del mapa; '' si no hay ninguna. */
const comoEstado = ids => (ids.length ? `|${ids.join('|')}|` : '');

/** Lo que ocupan el panel y las barras (`margen`; la de arriba, 60 píxeles más) y una holgura alrededor. */
function rellenoDe(margen, holgura = 40) {
  const de = lado => holgura + (margen[lado] || 0);
  return { top: 60 + Math.min(10, holgura) + (margen.top || 0), bottom: de('bottom'), left: de('left'), right: de('right') };
}

/** Lo que mide en la pantalla (en píxeles) una forma pequeña cuando el mapa se acerca a ella. */
const BIEN_VISTA = 250;
/** El zoom en el que el lado mayor de una caja [[oeste, sur], [este, norte]] mide esos píxeles. */
const zoomEnQueMide = ([[oeste, sur], [este, norte]], pixeles) => Math.log2(pixeles / (512 * Math.max(1e-12, mercX(este) - mercX(oeste), mercY(sur) - mercY(norte))));

/** El relleno para encuadrar algo sin contar con lo que tapa el mapa. */
const TODO_EL_MAPA = 20;

/** Distancia entre dos puntos [lon, lat] sobre la esfera, en grados. */
function distanciaEnGrados([lon1, lat1], [lon2, lat2]) {
  const r = Math.PI / 180;
  const coseno = Math.sin(lat1 * r) * Math.sin(lat2 * r) + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.cos((lon2 - lon1) * r);
  return Math.acos(Math.min(1, Math.max(-1, coseno))) / r;
}
