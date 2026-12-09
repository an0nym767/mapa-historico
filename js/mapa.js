/**
 * El mapa: MapLibre GL JS con la capa base y los elementos.
 *
 * El estilo se construye aquí mismo (no se descarga de ningún servidor de
 * mapas): fondo, tierra, lagos, ríos y costa de Natural Earth, una retícula
 * de meridianos y paralelos, los nombres de lugares con fechas, y encima las
 * geometrías y los símbolos de los elementos. Lo que se ve en cada año lo
 * deciden las expresiones de tiempo.js, que leen el año del estado global del
 * mapa; mover el deslizador solo cambia ese estado.
 */

import * as maplibregl from '../vendor/maplibre-gl/maplibre-gl.mjs';
import { filtroVisible, opacidadVisible, filtroGeometria, factorGeometria, filtroBase } from './tiempo.js';
import { geojsonElementos, geojsonGeometrias, geojsonLugares, geojsonRutas } from './modelo.js';
import { PIXEL_RATIO } from './iconos.js';

const VACIO = { type: 'FeatureCollection', features: [] };

// Capas que se pueden pulsar, de más a menos prioritaria: si bajo el dedo hay varias cosas, gana la primera.
const CAPAS_PULSABLES = ['elementos', 'rutas-posicion', 'rutas-tramo', 'geo-linea', 'geo-area', 'geo-difusa'];

// Colores de la capa base: tonos de atlas antiguo, que dejan destacar a los elementos.
const COLOR = {
  mar: '#c3d3d6', tierra: '#efe6d0', rio: '#7fa2b1', costa: '#8c7d63', reticula: '#a89a7c',
  texto: '#2f251b', textoLugar: '#4a3c2d', halo: '#f7f1e3', seleccion: '#b5402a',
};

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

/** Filtro de las etiquetas de geometrías: las que tienen texto en algún idioma y se ven en este año. */
function filtroEtiqueta(cfg, tipo) {
  const formas = tipo === 'linea' ? ['linea'] : ['area', 'difusa'];
  return ['all', ['in', ['get', 'forma'], ['literal', formas]], ['!=', campoIdioma(cfg, 'etiqueta'), ''], filtroGeometria];
}

function estilo(cfg, anio) {
  const base = new URL('.', location.href).href;
  const opacidadGeometria = factor => ['*', factor, opacidadVisible, factorGeometria];
  const esForma = forma => ['==', ['get', 'forma'], forma];
  return {
    version: 8,
    glyphs: `${base}vendor/fuentes/{fontstack}/{range}.pbf`,
    projection: { type: cfg.ajuste('mapa.proyeccion', 'globo') === 'mercator' ? 'mercator' : 'globe' },
    state: { anio: { default: anio }, margen: { default: 0 }, seleccion: { default: '' } },
    sources: {
      tierra: { type: 'geojson', data: `${base}base/fisica/tierra.geojson` },
      costa: { type: 'geojson', data: `${base}base/fisica/costa.geojson` },
      rios: { type: 'geojson', data: `${base}base/fisica/rios.geojson` },
      lagos: { type: 'geojson', data: `${base}base/fisica/lagos.geojson` },
      reticula: { type: 'geojson', data: reticula() },
      lugares: { type: 'geojson', data: VACIO },
      geometrias: { type: 'geojson', data: VACIO },
      rutas: { type: 'geojson', data: VACIO },
      elementos: { type: 'geojson', data: VACIO },
    },
    layers: [
      { id: 'mar', type: 'background', paint: { 'background-color': COLOR.mar } },
      { id: 'reticula', type: 'line', source: 'reticula', paint: { 'line-color': COLOR.reticula, 'line-width': 0.5, 'line-opacity': 0.35 } },
      { id: 'tierra', type: 'fill', source: 'tierra', paint: { 'fill-color': COLOR.tierra } },
      { id: 'lagos', type: 'fill', source: 'lagos', paint: { 'fill-color': COLOR.mar } },
      { id: 'rios-grandes', type: 'line', source: 'rios', filter: ['<=', ['get', 'rango'], 4], paint: { 'line-color': COLOR.rio, 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.6, 6, 1.6] } },
      { id: 'rios', type: 'line', source: 'rios', minzoom: 3, filter: ['>', ['get', 'rango'], 4], paint: { 'line-color': COLOR.rio, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.4, 6, 1.1] } },
      { id: 'costa', type: 'line', source: 'costa', paint: { 'line-color': COLOR.costa, 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.5, 6, 1] } },

      // Geometrías de los elementos: áreas, manchas difusas y líneas.
      { id: 'geo-area', type: 'fill', source: 'geometrias', filter: ['all', esForma('area'), filtroGeometria], paint: { 'fill-color': ['get', 'color'], 'fill-opacity': opacidadGeometria(0.22) } },
      { id: 'geo-area-borde', type: 'line', source: 'geometrias', filter: ['all', esForma('area'), filtroGeometria], paint: { 'line-color': ['get', 'color'], 'line-width': 1.2, 'line-opacity': opacidadGeometria(0.8) } },
      // La mancha difusa es un relleno suave más una línea muy ancha y desenfocada en su borde.
      { id: 'geo-difusa', type: 'fill', source: 'geometrias', filter: ['all', esForma('difusa'), filtroGeometria], paint: { 'fill-color': ['get', 'color'], 'fill-opacity': opacidadGeometria(0.18) } },
      { id: 'geo-difusa-borde', type: 'line', source: 'geometrias', filter: ['all', esForma('difusa'), filtroGeometria], layout: { 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 22, 'line-blur': 22, 'line-opacity': opacidadGeometria(0.3) } },
      { id: 'geo-linea', type: 'line', source: 'geometrias', filter: ['all', esForma('linea'), filtroGeometria], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 2.5, 'line-opacity': opacidadGeometria(0.9) } },
      { id: 'geo-resaltada', type: 'line', source: 'geometrias', filter: ['all', ['==', ['get', 'elemento'], ['global-state', 'seleccion']], filtroGeometria], paint: { 'line-color': COLOR.seleccion, 'line-width': 2, 'line-dasharray': [2, 1.5], 'line-opacity': opacidadGeometria(1) } },
      { id: 'rutas-tramo', type: 'line', source: 'rutas', filter: ['==', ['get', 'parte'], 'tramo'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 2.5, 'line-dasharray': [1.5, 1], 'line-opacity': ['*', 0.9, opacidadVisible] } },
      { id: 'rutas-posicion', type: 'circle', source: 'rutas', filter: ['==', ['get', 'parte'], 'posicion'], paint: { 'circle-radius': 4.5, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5, 'circle-opacity': opacidadVisible, 'circle-stroke-opacity': opacidadVisible } },

      // Nombres de las áreas (en su centro) y de las líneas (a lo largo de ellas), si los tienen.
      ...['area', 'linea'].map(tipo => ({
        id: `geo-etiqueta-${tipo}`, type: 'symbol', source: 'geometrias', filter: filtroEtiqueta(cfg, tipo),
        layout: {
          'text-field': campoIdioma(cfg, 'etiqueta'), 'text-font': ['Noto Sans Italic'], 'text-size': 12, 'text-max-width': 9,
          'text-transform': 'uppercase', 'text-letter-spacing': 0.12, 'symbol-placement': tipo === 'linea' ? 'line' : 'point',
        },
        paint: { 'text-color': ['get', 'color'], 'text-halo-color': COLOR.halo, 'text-halo-width': 1.4, 'text-opacity': opacidadGeometria(0.95) },
      })),

      // Lugares con su nombre de cada época.
      { id: 'lugares-punto', type: 'circle', source: 'lugares', filter: filtroBase, paint: { 'circle-radius': 2.5, 'circle-color': COLOR.textoLugar } },
      {
        id: 'lugares', type: 'symbol', source: 'lugares', filter: filtroBase,
        layout: {
          'text-field': campoIdioma(cfg, 'nombre'), 'text-font': ['Noto Sans Italic'],
          'text-size': ['interpolate', ['linear'], ['get', 'importancia'], 1, 10.5, 5, 13],
          'text-offset': [0, 0.5], 'text-anchor': 'top', 'symbol-sort-key': ['-', 6, ['get', 'importancia']],
        },
        paint: { 'text-color': COLOR.textoLugar, 'text-halo-color': COLOR.halo, 'text-halo-width': 1.2 },
      },

      // Elementos: el anillo de selección y los símbolos.
      { id: 'seleccion', type: 'circle', source: 'elementos', filter: ['all', ['==', ['get', 'id'], ['global-state', 'seleccion']], filtroVisible], paint: { 'circle-radius': 21, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': COLOR.seleccion, 'circle-stroke-width': 3, 'circle-stroke-opacity': opacidadVisible } },
      {
        id: 'elementos', type: 'symbol', source: 'elementos', filter: filtroVisible,
        layout: {
          'icon-image': ['get', 'icono'],
          'icon-size': ['interpolate', ['linear'], ['get', 'impacto'], 1, 0.6, 5, 1.05],
          // Los de más impacto se colocan primero: si dos chocan, se queda el más importante.
          // El seleccionado va siempre delante, para que se vea aunque choque con otro.
          'symbol-sort-key': ['case', ['==', ['get', 'id'], ['global-state', 'seleccion']], 0, ['-', 6, ['get', 'impacto']]],
          'text-field': campoIdioma(cfg, 'titulo'), 'text-font': ['Noto Sans Regular'], 'text-size': 12,
          'text-offset': [0, 1.5], 'text-anchor': 'top', 'text-max-width': 11, 'text-optional': true,
        },
        paint: {
          'icon-opacity': opacidadVisible, 'text-opacity': opacidadVisible,
          'text-color': COLOR.texto, 'text-halo-color': COLOR.halo, 'text-halo-width': 1.5,
        },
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
   */
  constructor(contenedor, cfg, { onSeleccion, contenidoAviso }) {
    this.contenedor = contenedor;
    this.cfg = cfg;
    this.onSeleccion = onSeleccion;
    this.contenidoAviso = contenidoAviso;
    this.modelo = null;
    this.anio = 0;
    this.margen = 0;
  }

  /** Crea el mapa y espera a que cargue el estilo. */
  iniciar({ anio, centro = [15, 35], zoom = 1.6 }) {
    this.anio = anio;
    this.map = new maplibregl.Map({
      container: this.contenedor,
      style: estilo(this.cfg, anio),
      center: centro,
      zoom,
      attributionControl: { compact: true, customAttribution: 'Natural Earth' },
      dragRotate: false,
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    this.prepararInteraccion();
    return new Promise(resolve => this.map.once('load', resolve));
  }

  /**
   * Clics, toques y avisos. Con ratón, pasar por encima de un símbolo o de una
   * forma (ruta, línea, área) muestra un aviso con lo que es, y un clic abre su
   * panel. En pantallas táctiles, tocar un símbolo abre su panel y tocar una
   * forma muestra el aviso, con un botón para abrir el panel. Se busca alrededor
   * del punto, no solo en él, para que las líneas finas se puedan tocar.
   */
  prepararInteraccion() {
    const conRaton = window.matchMedia('(hover: hover)').matches;
    this.aviso = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 14, className: 'aviso-mapa', maxWidth: '280px' });
    this.avisoDe = ''; // qué muestra ahora el aviso, para no rehacerlo a cada movimiento del ratón

    this.map.on('click', evento => {
      const objetivo = this.objetivoEn(evento.point, conRaton ? 6 : 14);
      if (!objetivo) { this.quitarAviso(); return; }
      if (objetivo.tipo === 'forma' && !conRaton) {
        this.mostrarAviso(objetivo, evento.lngLat, { abrir: () => { this.quitarAviso(); this.onSeleccion(objetivo.elemento); } });
        return;
      }
      if (objetivo.tipo === 'elemento') this.quitarAviso(); // el panel ya dice lo mismo
      this.onSeleccion(objetivo.elemento);
    });

    if (!conRaton) return;
    this.map.on('mousemove', evento => {
      const objetivo = this.objetivoEn(evento.point, 4);
      this.map.getCanvas().style.cursor = objetivo ? 'pointer' : '';
      if (!objetivo) { this.quitarAviso(); return; }
      // Sobre un símbolo, el aviso se queda junto a él; sobre una forma, sigue al ratón.
      this.mostrarAviso(objetivo, objetivo.tipo === 'elemento' ? objetivo.coordenadas : evento.lngLat);
    });
    this.map.on('mouseout', () => this.quitarAviso());
  }

  /** Lo que hay bajo un punto de la pantalla, con un margen en píxeles: {tipo, elemento, forma?, coordenadas?} o null. */
  objetivoEn(punto, radio) {
    const capas = CAPAS_PULSABLES.filter(capa => this.map.getLayer(capa));
    const caja = [[punto.x - radio, punto.y - radio], [punto.x + radio, punto.y + radio]];
    const encontradas = this.map.queryRenderedFeatures(caja, { layers: capas });
    if (!encontradas.length) return null;
    const f = encontradas.reduce((mejor, g) => (CAPAS_PULSABLES.indexOf(g.layer.id) < CAPAS_PULSABLES.indexOf(mejor.layer.id) ? g : mejor));
    if (f.layer.id === 'elementos') return { tipo: 'elemento', elemento: f.properties.id, coordenadas: f.geometry.coordinates };
    return { tipo: 'forma', elemento: f.properties.elemento, forma: f.properties.id };
  }

  mostrarAviso(objetivo, lngLat, opciones = {}) {
    const clave = `${objetivo.tipo}|${objetivo.elemento}|${objetivo.forma || ''}|${opciones.abrir ? 'boton' : ''}`;
    if (clave !== this.avisoDe || !this.aviso.isOpen()) {
      const contenido = this.contenidoAviso(objetivo, opciones);
      if (!contenido) { this.quitarAviso(); return; }
      this.aviso.setDOMContent(contenido).setOffset(objetivo.tipo === 'elemento' ? 20 : 10);
      this.avisoDe = clave;
    }
    this.aviso.setLngLat(lngLat);
    if (!this.aviso.isOpen()) this.aviso.addTo(this.map);
  }

  quitarAviso() {
    this.aviso?.remove();
    this.avisoDe = '';
  }

  /** Carga (o recarga) los datos y los símbolos en el mapa. */
  cargarDatos(modelo, simbolos) {
    this.modelo = modelo;
    for (const [clave, imagen] of simbolos) {
      if (this.map.hasImage(clave)) this.map.updateImage(clave, imagen);
      else this.map.addImage(clave, imagen, { pixelRatio: PIXEL_RATIO });
    }
    // Un elemento de una categoría desconocida usa el símbolo genérico de su tipo.
    const elementos = geojsonElementos(modelo, this.cfg);
    for (const f of elementos.features) if (!simbolos.has(f.properties.icono)) f.properties.icono = `desconocida|${f.properties.tipo}`;
    this.map.getSource('elementos').setData(elementos);
    this.map.getSource('geometrias').setData(geojsonGeometrias(modelo, this.cfg));
    this.map.getSource('lugares').setData(geojsonLugares(modelo, this.cfg));
    this.hayRutas = [...modelo.elementos.values()].some(el => el.geometrias.some(g => g.forma === 'ruta'));
    this.actualizarRutas();
  }

  /** Cambia el año que se muestra. `margen` (en años) es la tolerancia que da el zoom del deslizador. */
  setAnio(anio, margen) {
    this.anio = anio;
    this.margen = margen;
    this.map.setGlobalStateProperty('anio', anio);
    this.map.setGlobalStateProperty('margen', margen);
    this.quitarAviso(); // lo que había debajo puede haber desaparecido
    this.actualizarRutas();
  }

  actualizarRutas() {
    if (!this.hayRutas || !this.modelo) return;
    this.map.getSource('rutas').setData(geojsonRutas(this.modelo, this.cfg, this.anio, this.margen));
  }

  /** Vuelve a escribir las etiquetas en el idioma actual. */
  actualizarIdioma() {
    this.map.setLayoutProperty('elementos', 'text-field', campoIdioma(this.cfg, 'titulo'));
    this.map.setLayoutProperty('lugares', 'text-field', campoIdioma(this.cfg, 'nombre'));
    for (const tipo of ['area', 'linea']) {
      this.map.setLayoutProperty(`geo-etiqueta-${tipo}`, 'text-field', campoIdioma(this.cfg, 'etiqueta'));
      this.map.setFilter(`geo-etiqueta-${tipo}`, filtroEtiqueta(this.cfg, tipo));
    }
  }

  /** Marca un elemento como seleccionado (o ninguno, con ''). */
  seleccionar(id) {
    this.map.setGlobalStateProperty('seleccion', id || '');
  }

  /** Centra el mapa en un punto si está fuera de la vista. */
  mostrarPunto(lon, lat) {
    if (!this.map.getBounds().contains([lon, lat])) this.map.easeTo({ center: [lon, lat], duration: 800 });
  }

  get vista() {
    const c = this.map.getCenter();
    return { centro: [c.lng, c.lat], zoom: this.map.getZoom() };
  }
}
