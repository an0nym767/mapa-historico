/**
 * Modelo de datos: lee las tablas de contenido/ y de base/, las comprueba y
 * construye los objetos que usan el mapa y los paneles.
 *
 * Una fila con errores no detiene la app: se descarta y se anota en `avisos`,
 * que se pueden ver en los ajustes. La comprobación completa la hace el
 * validador del repositorio de datos antes de aplicar cada paquete; aquí solo
 * se evita que un dato roto rompa el mapa.
 */

import { csvToObjects } from './csv.js';
import { leerFecha, periodo } from './fechas.js';
import { momentosDeRuta } from './formas.js';
import { calcularSpan, opacidadEn, seVe, seVeForma, SIEMPRE_ANTES, SIEMPRE_DESPUES } from './tiempo.js';
import { esPequena, sitioInicial } from './etiquetas.js';
import { Aviso, Fallo } from './fallos.js';
import { puntoParaNombre } from './fronteras.js';
import { kmDifusa } from './manchas.js';
import { prepararZonas, restarGeometria } from './zonas.js';

const TIPOS = ['evento', 'desarrollo', 'persona', 'periodo'];
export const TIPOS_RELACION = ['parte_de', 'causa_de', 'influye_en', 'participa_en', 'relacionado_con'];

/**
 * Geografía de detalle (base/propio/geografia.geojson): cada tipo, con la
 * geometría que lleva y el zoom desde el que se ve si no dice otro. Las mismas
 * listas están en herramientas/validar.py del repositorio de datos.
 */
export const TIPOS_GEOGRAFIA = {
  lago: { geometria: 'area', zoom: 4 }, pantano: { geometria: 'area', zoom: 5 }, oasis: { geometria: 'area', zoom: 5 },
  depresion: { geometria: 'area', zoom: 5 }, mar: { geometria: 'area', zoom: 0 }, tierra: { geometria: 'area', zoom: 0 },
  rio: { geometria: 'linea', zoom: 4 }, canal: { geometria: 'linea', zoom: 5 }, uadi: { geometria: 'linea', zoom: 5 },
  catarata: { geometria: 'linea', zoom: 5 }, pozo: { geometria: 'punto', zoom: 6 }, monte: { geometria: 'punto', zoom: 6 },
  // Desde el esquema 9: la costa de una zona (una línea) y la zona misma (no se dibuja; ver zonas-geografia.js).
  costa: { geometria: 'linea', zoom: 0 }, zona: { geometria: 'area', zoom: 0 },
  // Desde el esquema 10: qué vegetación hay en un área (se pinta con los biomas; ver areas-bioma.js).
  bioma: { geometria: 'area', zoom: 0 },
};
/** Lo que puede sustituir una zona de geografía (`sustituye`); sin decirlo, las tres cosas. */
const SUSTITUYE_ZONA = ['costa', 'rios', 'lagos'];
const GEOMETRIAS_GEOGRAFIA = { area: ['Polygon', 'MultiPolygon'], linea: ['LineString', 'MultiLineString'], punto: ['Point', 'MultiPoint'] };

const numero = (texto, porDefecto = 0) => (texto === '' || texto == null ? porDefecto : Number(texto));
const lista = texto => (texto ? texto.split('|').map(s => s.trim()).filter(Boolean) : []);
/** Una lista de un GeoJSON: un array de textos o un texto separado por «|». */
const listaDe = valor => (Array.isArray(valor) ? valor.map(v => String(v).trim()).filter(Boolean) : lista(String(valor ?? '')));

/** Lee una fecha opcional de una fila: columna, columna_precision y columna_aprox. */
function fechaDeFila(fila, columna) {
  if (!fila[columna]) return null;
  return leerFecha(fila[columna], fila[`${columna}_precision`] || '', fila[`${columna}_aprox`] || '');
}

/** Lo que no cuadra en una fila de una tabla, o en una forma de un GeoJSON. */
const deFila = (tabla, fila, que) => new Aviso('dato.fila', { archivo: `${tabla}.csv`, fila: fila._fila, que });
const deForma = (archivo, id, que) => new Aviso('dato.forma', { archivo: `${archivo}.geojson`, id, que });

/** Lee un archivo de texto; si no se puede (por ejemplo, sin conexión), lo anota y sigue sin él. */
async function leerTexto(fuente, ruta, avisos) {
  try {
    return await fuente.text(ruta);
  } catch (error) {
    avisos.push(new Aviso('dato.archivo', { archivo: ruta, que: error }));
    return null;
  }
}

async function leerTabla(fuente, ruta, avisos) {
  const texto = await leerTexto(fuente, ruta, avisos);
  return texto ? csvToObjects(texto) : [];
}

async function leerGeoJson(fuente, ruta, avisos) {
  const texto = await leerTexto(fuente, ruta, avisos);
  if (!texto) return [];
  try {
    return JSON.parse(texto).features || [];
  } catch (error) {
    avisos.push(new Aviso('dato.archivo', { archivo: ruta, que: new Fallo('dato.geojson', { detalle: error.message }) }));
    return [];
  }
}

/**
 * Carga todo el contenido.
 * @param fuente     fuente del repositorio de datos (o de los ejemplos)
 * @param fuenteApp  fuente de la app, para la capa base importada
 * @param cfg        configuración (categorías y calendarios)
 */
export async function cargarModelo(fuente, fuenteApp, cfg) {
  const avisos = [];
  const [filasElementos, filasPaneles, filasRelaciones, filasFuentes, filasImagenes, geometrias, lugaresImportados,
    nombresImportados, lugaresPropios, nombresPropios, fronteras, geografiaPropia, filasRelieve] = await Promise.all([
    leerTabla(fuente, 'contenido/elementos.csv', avisos),
    leerTabla(fuente, 'contenido/paneles.csv', avisos),
    leerTabla(fuente, 'contenido/relaciones.csv', avisos),
    leerTabla(fuente, 'contenido/fuentes.csv', avisos),
    leerTabla(fuente, 'contenido/imagenes.csv', avisos),
    leerGeoJson(fuente, 'contenido/geometrias.geojson', avisos),
    leerTabla(fuenteApp, 'base/lugares.csv', avisos),
    leerTabla(fuenteApp, 'base/nombres.csv', avisos),
    leerTabla(fuente, 'base/propio/lugares.csv', avisos),
    leerTabla(fuente, 'base/propio/nombres.csv', avisos),
    leerGeoJson(fuente, 'base/propio/fronteras.geojson', avisos),
    leerGeoJson(fuente, 'base/propio/geografia.geojson', avisos),
    leerTabla(fuente, 'base/propio/relieve.csv', avisos),
  ]);

  // ── Elementos ──
  const elementos = new Map();
  for (const fila of filasElementos) {
    try {
      if (!fila.id) throw new Fallo('dato.sin_id');
      if (elementos.has(fila.id)) throw new Fallo('dato.id_repetida', { id: fila.id });
      if (!TIPOS.includes(fila.tipo)) throw new Fallo('dato.tipo', { tipo: fila.tipo, valen: TIPOS.join(', ') });
      if (!cfg.categorias.has(fila.categoria)) avisos.push(deFila('elementos', fila, new Fallo('dato.categoria', { categoria: fila.categoria })));
      const inicio = fechaDeFila(fila, 'inicio');
      if (!inicio) throw new Fallo('dato.sin_inicio');
      const fin = fechaDeFila(fila, 'fin');
      const span = calcularSpan(inicio, fin, numero(fila.gestacion), numero(fila.repercusion));
      if (span.nFin < span.nInicio) throw new Fallo('dato.fin_antes');
      const impacto = numero(fila.impacto, 3);
      if (!(impacto >= 1 && impacto <= 5)) throw new Fallo('dato.impacto', { impacto: fila.impacto });
      const lat = Number(fila.lat), lon = Number(fila.lon);
      if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || fila.lat === '' || fila.lon === '') throw new Fallo('dato.coordenadas');
      elementos.set(fila.id, {
        id: fila.id, tipo: fila.tipo, categoria: fila.categoria, impacto, lat, lon, inicio, fin, span, fila,
        calendario: fila.calendario_epoca || '', idiomaOrigen: fila.idioma_origen || 'es', etiquetas: lista(fila.etiquetas),
        paneles: [], relaciones: [], fuentes: [], geometrias: [],
      });
    } catch (error) {
      avisos.push(deFila('elementos', fila, error));
    }
  }

  // ── Paneles ──
  for (const fila of filasPaneles) {
    const elemento = elementos.get(fila.elemento_id);
    if (!elemento) { avisos.push(deFila('paneles', fila, new Fallo('dato.elemento', { elemento: fila.elemento_id }))); continue; }
    try {
      const desde = fechaDeFila(fila, 'desde');
      const hasta = fechaDeFila(fila, 'hasta');
      elemento.paneles.push({
        id: fila.panel_id, orden: numero(fila.orden, 1), desde, hasta, fila, origen: fila.origen,
        inicio: desde ? periodo(desde)[0] : elemento.span.nInicio,
        fin: hasta ? periodo(hasta)[1] : elemento.span.nFin,
        resaltar: lista(fila.resaltar),
      });
    } catch (error) {
      avisos.push(deFila('paneles', fila, error));
    }
  }
  for (const elemento of elementos.values()) elemento.paneles.sort((a, b) => a.orden - b.orden);

  // ── Relaciones (se guardan en los dos elementos, cada una con su sentido) ──
  for (const fila of filasRelaciones) {
    const origen = elementos.get(fila.origen), destino = elementos.get(fila.destino);
    if (!origen || !destino) { avisos.push(deFila('relaciones', fila, new Fallo('dato.elemento', { elemento: origen ? fila.destino : fila.origen }))); continue; }
    if (!TIPOS_RELACION.includes(fila.tipo)) { avisos.push(deFila('relaciones', fila, new Fallo('dato.tipo', { tipo: fila.tipo, valen: TIPOS_RELACION.join(', ') }))); continue; }
    origen.relaciones.push({ tipo: fila.tipo, otro: destino.id, inversa: false, fila });
    destino.relaciones.push({ tipo: fila.tipo, otro: origen.id, inversa: true, fila });
  }

  // ── Fuentes e imágenes ──
  for (const fila of filasFuentes) elementos.get(fila.elemento_id)?.fuentes.push(fila);
  for (const elemento of elementos.values()) elemento.fuentes.sort((a, b) => numero(a.orden) - numero(b.orden));
  const imagenes = new Map(filasImagenes.map(f => [f.archivo, f]));

  // ── Geometrías ──
  for (const feature of geometrias) {
    const props = feature.properties || {};
    const elemento = elementos.get(props.elemento_id);
    if (!elemento) { avisos.push(deForma('geometrias', props.id, new Fallo('dato.elemento', { elemento: props.elemento_id }))); continue; }
    try {
      const tipoGeo = feature.geometry?.type || '';
      const esLinea = tipoGeo.endsWith('LineString');
      if (!esLinea && !tipoGeo.endsWith('Polygon')) throw new Fallo('dato.geometria', { geometria: tipoGeo || '—' });
      const desde = props.desde ? periodo(leerFecha(String(props.desde)))[0] : SIEMPRE_ANTES;
      const hasta = props.hasta ? periodo(leerFecha(String(props.hasta)))[1] : SIEMPRE_DESPUES;
      // Cuándo pasa una ruta por cada punto: por los que no traen fecha, según el camino que llevan entre los que sí.
      const tiempos = Array.isArray(props.tiempos) ? momentosDeRuta(tipoGeo === 'LineString' ? feature.geometry.coordinates : [], props.tiempos) : null;
      const difusa = esLinea ? 0 : kmDifusa(props.difusa); // km de difuminado («si»: el medio)
      const forma = tiempos ? 'ruta' : esLinea ? 'linea' : difusa ? 'difusa' : 'area';
      // Formas del mapa político que esta área representa (y que no se dibujan mientras se ve): ids o principios de
      // ids acabados en «*», en una lista o separados por «|».
      const sustituye = esLinea ? [] : listaDe(props.sustituye);
      if (esLinea && props.sustituye) avisos.push(deForma('geometrias', props.id, new Fallo('dato.solo_area', { columna: 'sustituye' })));
      // Un área que solo se ve con su elemento seleccionado (cada dispositivo puede cambiarlo: solo-seleccion.js).
      const soloSeleccion = !esLinea && props.solo_seleccion === 'si';
      if (esLinea && props.solo_seleccion === 'si') avisos.push(deForma('geometrias', props.id, new Fallo('dato.solo_area', { columna: 'solo_seleccion' })));
      // Su color, si no es el de la categoría de su elemento.
      const colorDado = String(props.color ?? '').trim(), color = /^#[0-9a-f]{6}$/i.test(colorDado) ? colorDado : '';
      if (colorDado && !color) avisos.push(deForma('geometrias', props.id, new Fallo('dato.color')));
      // Las áreas se recortan por la costa, salvo las que son también de mar (una zona naval, un mar interior).
      elemento.geometrias.push({ id: props.id, forma, desde, hasta, tiempos, feature, mar: props.mar === 'si', difusa, sustituye, soloSeleccion, color });
    } catch (error) {
      avisos.push(deForma('geometrias', props.id, error));
    }
  }

  // ── Capa base: lugares y nombres. Lo propio sustituye a lo importado. ──
  const lugares = new Map();
  for (const fila of [...lugaresImportados, ...lugaresPropios]) {
    try {
      const desde = fechaDeFila(fila, 'desde'), hasta = fechaDeFila(fila, 'hasta');
      lugares.set(fila.id, {
        id: fila.id, tipo: fila.tipo, lat: Number(fila.lat), lon: Number(fila.lon), importancia: numero(fila.importancia, 3),
        desde: desde ? periodo(desde)[0] : SIEMPRE_ANTES, hasta: hasta ? periodo(hasta)[1] : SIEMPRE_DESPUES,
      });
    } catch (error) {
      avisos.push(deFila('lugares', fila, error));
    }
  }
  const nombres = new Map();
  const objetosConNombrePropio = new Set(nombresPropios.map(f => f.objeto_id));
  for (const fila of [...nombresImportados.filter(f => !objetosConNombrePropio.has(f.objeto_id)), ...nombresPropios]) {
    try {
      const desde = fechaDeFila(fila, 'desde'), hasta = fechaDeFila(fila, 'hasta');
      const delObjeto = nombres.get(fila.objeto_id) || [];
      delObjeto.push({
        fila, desde: desde ? periodo(desde)[0] : SIEMPRE_ANTES,
        // "hasta 1453" quiere decir hasta que empieza 1453, cuando entra el nombre siguiente.
        hasta: hasta ? periodo(hasta)[0] : SIEMPRE_DESPUES,
      });
      nombres.set(fila.objeto_id, delObjeto);
    } catch (error) {
      avisos.push(deFila('nombres', fila, error));
    }
  }

  // Índice de las formas (líneas, áreas, rutas) por su id, para los enlaces «forma:» de los textos.
  const formas = new Map();
  for (const elemento of elementos.values()) for (const g of elemento.geometrias) formas.set(g.id, { elemento, forma: g });

  const zonasGeografia = [], biomas = [];
  const geografia = leerGeografia(geografiaPropia, avisos, zonasGeografia, biomas);

  return {
    elementos, imagenes, lugares, nombres, formas, fronteras, geografia, zonasGeografia, biomas, relieve: leerRelieve(filasRelieve, avisos),
    fallos: avisos, // lo que no cuadra (Aviso, de fallos.js)
    get avisos() { return avisos.map(String); }, // y lo mismo ya escrito, en el idioma de la app: lo lee el skill (docs/desarrollo.md)
  };
}

/** Las regiones con relieve detallado (relieve-propio.js): [{id, zoom, caja}]. */
function leerRelieve(filas, avisos) {
  return filas.flatMap(fila => {
    const caja = ['oeste', 'sur', 'este', 'norte'].map(c => Number(fila[c] || NaN));
    const zoom = Number(fila.zoom_max);
    if (fila.id && Number.isInteger(zoom) && zoom >= 5 && zoom <= 8 && caja[0] < caja[2] && caja[1] < caja[3]) return [{ id: fila.id, zoom, caja }];
    avisos.push(deFila('relieve', fila, new Fallo('dato.relieve')));
    return [];
  });
}

/**
 * La geografía de detalle: lagos, pantanos, oasis, depresiones, mar o tierra
 * de otra época, costas, ríos, canales, uadis, cataratas, pozos y montes, cada
 * uno en sus años y desde su zoom. Las zonas (tipo = zona) van aparte, en
 * `zonas`: dónde y cuándo sustituyen a la capa base (zonas-geografia.js); las
 * áreas de bioma (tipo = bioma), en `biomas` (areas-bioma.js). Lo que no cuadra
 * se anota y se deja fuera.
 */
function leerGeografia(features, avisos, zonas = [], biomas = []) {
  const salida = [];
  const vistas = new Set();
  for (const feature of features) {
    const props = feature.properties || {};
    const avisar = que => avisos.push(deForma('geografia', props.id || '?', que));
    try {
      const tipoGeo = feature.geometry?.type || '';
      // Sin tipo (las formas del antiguo agua.geojson): un polígono es un lago y una línea, un río.
      let tipo = props.tipo;
      if (!tipo) {
        tipo = tipoGeo.endsWith('Polygon') ? 'lago' : 'rio';
        avisar(new Fallo('dato.sin_tipo', { tipo }));
      }
      const definicion = TIPOS_GEOGRAFIA[tipo];
      if (!props.id) throw new Fallo('dato.sin_id');
      if (vistas.has(props.id)) throw new Fallo('dato.id_repetida', { id: props.id });
      if (!definicion) throw new Fallo('dato.tipo', { tipo, valen: Object.keys(TIPOS_GEOGRAFIA).join(', ') });
      if (!GEOMETRIAS_GEOGRAFIA[definicion.geometria].includes(tipoGeo)) throw new Fallo('dato.geometria_de', { tipo, geometria: tipoGeo || '—' });
      const desde = props.desde ? periodo(leerFecha(String(props.desde)))[0] : SIEMPRE_ANTES;
      const hasta = props.hasta ? periodo(leerFecha(String(props.hasta)))[1] : SIEMPRE_DESPUES;
      if (hasta <= desde) throw new Fallo('dato.hasta_antes');
      const zoom = props.zoom_min === undefined || props.zoom_min === '' ? definicion.zoom : Number(props.zoom_min);
      if (!(zoom >= 0 && zoom <= 22)) throw new Fallo('dato.zoom', { zoom: props.zoom_min });
      if (tipo === 'zona') {
        const sustituye = props.sustituye === undefined || props.sustituye === '' ? SUSTITUYE_ZONA : listaDe(props.sustituye);
        const raras = sustituye.filter(s => !SUSTITUYE_ZONA.includes(s));
        if (raras.length) throw new Fallo('dato.sustituye', { raras: raras.join(', '), valen: SUSTITUYE_ZONA.join(', ') });
        vistas.add(props.id);
        zonas.push({ id: props.id, desde, hasta, sustituye: new Set(sustituye), geometria: feature.geometry,
                     desde_texto: String(props.desde ?? ''), hasta_texto: String(props.hasta ?? '') });
        continue;
      }
      if (tipo === 'bioma') {
        if (!props.bioma) throw new Fallo('dato.sin_bioma');
        // Entre «desde» y «pleno_desde» se va extendiendo; entre «pleno_hasta» y «hasta», retirando.
        const plenoDesde = props.pleno_desde ? periodo(leerFecha(String(props.pleno_desde)))[0] : desde;
        const plenoHasta = props.pleno_hasta ? periodo(leerFecha(String(props.pleno_hasta)))[1] : hasta;
        if (!(desde <= plenoDesde && plenoDesde <= plenoHasta && plenoHasta <= hasta)) throw new Fallo('dato.bioma_orden');
        if ((props.pleno_desde && !props.desde) || (props.pleno_hasta && !props.hasta)) throw new Fallo('dato.bioma_plenos');
        vistas.add(props.id);
        biomas.push({ id: props.id, bioma: String(props.bioma), desde, pleno_desde: plenoDesde, pleno_hasta: plenoHasta, hasta, geometria: feature.geometry, feature });
        continue;
      }
      if (props.ancho !== undefined && props.ancho !== '' && !(Number(props.ancho) > 0)) throw new Fallo('dato.ancho', { ancho: props.ancho });
      vistas.add(props.id);
      salida.push({ id: props.id, tipo, desde, hasta, zoom: Math.floor(zoom), feature });
    } catch (error) {
      avisar(error);
    }
  }
  return salida;
}

/**
 * Las áreas que sustituyen formas del mapa político, con los años en que lo
 * hacen: los de su elemento en plena opacidad (de nInicio a nFin, sin la
 * gestación ni la repercusión) y los suyos propios. Mientras la mancha aparece
 * o se desvanece, la forma del mapa político sigue: no hay un momento en que no
 * se vea ninguna de las dos. Por lo mismo, la de una mancha que solo se ve con
 * su elemento seleccionado (`soloSeleccion`: lo elegido en este dispositivo,
 * como en geojsonGeometrias) solo falta mientras lo está.
 */
export function sustitucionesDe(modelo, soloSeleccion = new Map(), seleccionado = '') {
  const salida = [];
  for (const el of modelo.elementos.values()) {
    for (const g of el.geometrias) {
      if (!g.sustituye?.length || ((soloSeleccion.get(el.id) ?? g.soloSeleccion) && el.id !== seleccionado)) continue;
      const desde = Math.max(el.span.nInicio, g.desde), hasta = Math.min(el.span.nFin, g.hasta);
      if (desde < hasta) salida.push({ patrones: g.sustituye, desde, hasta, forma: g.id });
    }
  }
  return salida;
}

/** Panel que corresponde al año t: el que lo contiene o, si ninguno, el más cercano. */
export function panelEn(elemento, t) {
  const paneles = elemento.paneles;
  if (!paneles.length) return null;
  // Entre los que contienen el año manda la fase que empieza más tarde; si
  // empiezan a la vez (paneles sin fechas propias, como páginas), el primero.
  const contienen = paneles.filter(p => t >= p.inicio && t < p.fin);
  if (contienen.length) return contienen.reduce((mejor, p) => (p.inicio > mejor.inicio ? p : mejor));
  return paneles.reduce((mejor, p) => {
    const distancia = t < p.inicio ? p.inicio - t : t - p.fin;
    return distancia < mejor.distancia ? { panel: p, distancia } : mejor;
  }, { panel: paneles[0], distancia: Infinity }).panel;
}

// ── GeoJSON para el mapa ──────────────────────────────────────────────────

/** El color de un elemento (su símbolo, su barra en el deslizador): el de su categoría. */
export const colorDeElemento = (cfg, elemento) => cfg.categorias.get(elemento.categoria)?.color || '#7a6a58';
/** El de una de sus formas (área, mancha, línea o ruta): el suyo propio, si lo tiene, o el de su elemento. */
export const colorDeForma = (cfg, elemento, forma) => forma.color || colorDeElemento(cfg, elemento);

const momentos = span => ({ vDesde: span.vDesde, nInicio: span.nInicio, nFin: span.nFin, vHasta: span.vHasta });

/** Lo que crece el radio de un icono con cada punto de impacto, en píxeles (`icon-size`, en mapa.js), y el margen normal. */
const POR_IMPACTO = 1.9, MARGEN_ICONO = 2;
/** Dos elementos más cerca que esto (en grados, unos 5 km) son el mismo sitio visto de lejos. */
const MISMO_SITIO = 0.045;

/**
 * El margen de cada icono al que otro más importante del mismo sitio le gana (el
 * cementerio de una ciudad): { id: píxeles }. Su icono es más pequeño, y donde
 * el de la ciudad chocaba por un píxel con el nombre de un vecino, él cabía y
 * se quedaba en su lugar. Con el margen que le falta, chocan los dos.
 */
function margenesDeIcono(elementos) {
  const margenes = new Map(), porLat = [...elementos].sort((a, b) => a.lat - b.lat);
  for (const [i, a] of porLat.entries()) {
    for (let j = i + 1; j < porLat.length && porLat[j].lat - a.lat < MISMO_SITIO; j++) {
      const b = porLat[j];
      if (a.impacto === b.impacto || Math.abs(a.lon - b.lon) * Math.cos(a.lat * Math.PI / 180) > MISMO_SITIO) continue;
      if (a.span.nInicio > b.span.nFin || b.span.nInicio > a.span.nFin) continue; // nunca coinciden
      const [menor, mayor] = a.impacto < b.impacto ? [a, b] : [b, a];
      margenes.set(menor.id, Math.max(margenes.get(menor.id) ?? 0, MARGEN_ICONO + 3 + POR_IMPACTO * (mayor.impacto - menor.impacto)));
    }
  }
  return margenes;
}

/** Un punto por elemento, con lo que necesitan su símbolo y su etiqueta. */
export function geojsonElementos(modelo, cfg) {
  const margenes = margenesDeIcono(modelo.elementos.values());
  return {
    type: 'FeatureCollection',
    features: [...modelo.elementos.values()].map(el => ({
      type: 'Feature',
      properties: {
        id: el.id, tipo: el.tipo, impacto: el.impacto, icono: `${el.categoria}|${el.tipo}`, margen: margenes.get(el.id) ?? MARGEN_ICONO,
        ...Object.fromEntries(cfg.idiomas.map(i => [`titulo_${i.codigo}`, el.fila[`titulo_${i.codigo}`] || ''])),
      },
      geometry: { type: 'Point', coordinates: [el.lon, el.lat] },
    })),
  };
}

/**
 * Dónde se escribe el nombre de un área. Buscarlo cuesta (décimas de segundo
 * en unas cuantas áreas detalladas) y los datos se recargan enteros cada vez
 * que se guarda algo en la app: se recuerdan los de las últimas áreas. Con
 * `aguas` (las geometrías que la tapan), en lo que asoma de ella.
 */
const nombresDeAreas = new Map(), MAX_NOMBRES = 400;
function puntoDelNombre(geometria, aguas = []) {
  const clave = JSON.stringify([geometria, ...aguas]);
  if (!nombresDeAreas.has(clave)) {
    if (nombresDeAreas.size >= MAX_NOMBRES) nombresDeAreas.delete(nombresDeAreas.keys().next().value);
    let asoma = null;
    try { asoma = aguas.length ? restarGeometria(geometria, prepararZonas(aguas)) : null; } catch { /* una forma con la que no puede la resta: entera */ }
    nombresDeAreas.set(clave, puntoParaNombre(asoma || geometria));
  }
  return nombresDeAreas.get(clave);
}

/**
 * Lo que tarda en desvanecerse una forma con fechas propias (años): una quinta parte de lo que dura y, como mucho, 10. Una
 * ruta, nada: hasta su último año no llega al final, y ahí tiene que verse entera.
 */
const fundidoDe = ({ forma, desde, hasta }) => (forma !== 'ruta' && hasta - desde < 1e6 ? Math.min(10, (hasta - desde) / 5) : 0);
const SE_SIGUEN = 1.01; // años de una a otra para que cuenten como seguidas («hasta 1899» y «desde 1900», o las dos en 1900)

/**
 * Los cuatro momentos de una forma con fechas propias (ver factorEn, en
 * tiempo.js). Se ve justo en ellas: aparece en su primer año y se desvanece en
 * los últimos. Si otra del mismo elemento le da paso o viene detrás, se funden:
 * una se apaga mientras la otra se enciende, a los dos lados de la fecha.
 */
function momentosDeForma(el, g) {
  const lineas = ({ forma }) => forma === 'linea' || forma === 'ruta', f = fundidoDe(g);
  const pegada = (hasta, desde, otra) => Math.abs(hasta - desde) <= Math.max(SE_SIGUEN, Math.min(f, fundidoDe(otra)) / 2);
  const otras = el.geometrias.filter(o => o !== g && lineas(o) === lineas(g));
  const llega = otras.some(o => pegada(o.hasta, g.desde, o)) ? f / 2 : 0, seVa = otras.some(o => pegada(g.hasta, o.desde, o)) ? f / 2 : 0;
  return { gDesde: g.desde - llega, gPleno: g.desde + llega, gDecae: g.hasta - (seVa || f), gHasta: g.hasta + seVa };
}

/** Líneas, áreas y manchas difusas (las rutas con tiempos se dibujan aparte, porque crecen). `clave`: la de cada rasgo, sin repetir. */
export function geojsonGeometrias(modelo, cfg, soloSeleccion = new Map()) {
  const features = [];
  for (const el of modelo.elementos.values()) {
    // Lo que se eligió en este dispositivo para el elemento manda sobre lo que digan sus áreas.
    const elegido = soloSeleccion.get(el.id);
    for (const g of el.geometrias) {
      if (g.forma === 'ruta') continue;
      const properties = {
        id: g.id, clave: g.id, elemento: el.id, forma: g.forma, color: colorDeForma(cfg, el, g), mar: g.mar, difusa: g.difusa, ...momentos(el.span),
        soloSel: g.forma !== 'linea' && (elegido ?? g.soloSeleccion),
        ...momentosDeForma(el, g),
        ...Object.fromEntries(cfg.idiomas.map(i => [`etiqueta_${i.codigo}`, g.feature.properties?.[`etiqueta_${i.codigo}`] || ''])),
      };
      // Las manchas difusas, con las esquinas redondeadas: no tienen bordes precisos.
      const geometry = g.forma === 'difusa' ? suavizar(g.feature.geometry) : g.feature.geometry;
      features.push({ type: 'Feature', properties, geometry });
      // El nombre de un área va en un punto propio: si MapLibre lo pusiera en el polígono, al acercarse
      // saldría una vez por cada tesela que toca el área. El de una forma pequeña lo coloca etiquetas.js (`pequena`).
      if (g.forma !== 'linea' && cfg.idiomas.some(i => properties[`etiqueta_${i.codigo}`])) {
        const pequena = esPequena(geometry) ? geometry : undefined;
        const { ancla, punto } = pequena ? sitioInicial(geometry) : { ancla: 'center', punto: puntoDelNombre(geometry)?.coordenadas };
        if (punto) features.push({ type: 'Feature', properties: { ...properties, clave: `${g.id}#nombre`, ancla }, geometry: { type: 'Point', coordinates: punto }, pequena });
      }
    }
  }
  return { type: 'FeatureCollection', features };
}

/**
 * Redondea un polígono cortando sus esquinas (algoritmo de Chaikin, tres
 * pasadas): cada lado se sustituye por dos puntos, a un cuarto y a tres
 * cuartos de su longitud.
 */
export function suavizar(geometria, pasadas = 3) {
  const anillo = puntos => {
    let p = puntos[0][0] === puntos.at(-1)[0] && puntos[0][1] === puntos.at(-1)[1] ? puntos.slice(0, -1) : puntos;
    if (p.length < 3) return puntos;
    for (let n = 0; n < pasadas; n++) {
      const nuevo = [];
      for (let i = 0; i < p.length; i++) {
        const [ax, ay] = p[i], [bx, by] = p[(i + 1) % p.length];
        nuevo.push([0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by], [0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by]);
      }
      p = nuevo;
    }
    return [...p, p[0]];
  };
  if (geometria?.type === 'Polygon') return { type: 'Polygon', coordinates: geometria.coordinates.map(anillo) };
  if (geometria?.type === 'MultiPolygon') return { type: 'MultiPolygon', coordinates: geometria.coordinates.map(pol => pol.map(anillo)) };
  return geometria;
}

/**
 * Rutas con tiempos en el año t: el tramo ya recorrido y un punto en la
 * posición actual. Se recalcula cada vez que se mueve el deslizador, pero solo
 * para las rutas de los elementos visibles, que son pocas.
 */
export function geojsonRutas(modelo, cfg, t, margen) {
  const features = [];
  for (const el of modelo.elementos.values()) {
    if (!seVe(t, el.span, margen)) continue;
    // El margen es para que un elemento breve no se escape al mirar siglos: fuera de sus años, hasta dónde se había llegado en el más cercano.
    const cuando = Math.max(el.span.vDesde, Math.min(el.span.vHasta, t));
    for (const g of el.geometrias) {
      // Además puede tener sus propias fechas (desde y hasta), como cualquier geometría.
      if (g.forma !== 'ruta' || !seVeForma(t, momentosDeForma(el, g))) continue;
      const coords = g.feature.geometry.coordinates;
      const recorrido = [];
      let actual = null;
      for (let i = 0; i < coords.length; i++) {
        if (g.tiempos[i] <= cuando) { recorrido.push(coords[i]); actual = coords[i]; continue; }
        if (i > 0 && g.tiempos[i - 1] <= cuando) {
          // Entre dos vértices: se interpola la posición.
          const f = (cuando - g.tiempos[i - 1]) / (g.tiempos[i] - g.tiempos[i - 1]);
          actual = [coords[i - 1][0] + f * (coords[i][0] - coords[i - 1][0]), coords[i - 1][1] + f * (coords[i][1] - coords[i - 1][1])];
          recorrido.push(actual);
        }
        break;
      }
      const props = { id: g.id, elemento: el.id, color: colorDeForma(cfg, el, g), opacidad: Math.round(opacidadEn(t, el.span, margen) * 50) / 50 };
      if (recorrido.length >= 2) features.push({ type: 'Feature', properties: { ...props, parte: 'tramo' }, geometry: { type: 'LineString', coordinates: recorrido } });
      if (actual) features.push({ type: 'Feature', properties: { ...props, parte: 'posicion' }, geometry: { type: 'Point', coordinates: actual } });
    }
  }
  return { type: 'FeatureCollection', features };
}

/** Las áreas que van debajo del agua: el mar y los lagos de los datos tapan lo que se mete en ellos (ver mapa.js). */
const BAJO_EL_AGUA = ['pantano', 'oasis', 'depresion'];

/**
 * La geografía de detalle para el mapa: cada forma con su tipo, sus años y su
 * zoom, y un punto para el nombre de las áreas y las cataratas (los ríos,
 * canales y uadis lo llevan a lo largo).
 */
export function geojsonGeografia(modelo, cfg) {
  const features = [], aguas = (modelo.geografia || []).filter(g => g.tipo === 'mar' || g.tipo === 'lago');
  for (const g of modelo.geografia || []) {
    const p = g.feature.properties || {};
    const properties = {
      id: g.id, tipo: g.tipo, desde: g.desde, hasta: g.hasta, zmin: g.zoom,
      ...Object.fromEntries(cfg.idiomas.map(i => [`nombre_${i.codigo}`, String(p[`nombre_${i.codigo}`] || '')])),
    };
    // Un río o un canal con su anchura (m): de cerca se dibuja con ella (como los de la capa base, ver anchoRio en mapa.js).
    if (Number(p.ancho) > 0) Object.assign(properties, { ancho: Number(p.ancho), k: 1 / Math.cos(latitudMedia(g.feature.geometry) * Math.PI / 180) });
    features.push({ type: 'Feature', properties, geometry: g.feature.geometry });
    const definicion = TIPOS_GEOGRAFIA[g.tipo];
    if (!cfg.idiomas.some(i => properties[`nombre_${i.codigo}`])) continue;
    if (definicion.geometria === 'area') {
      const punto = puntoDelNombre(g.feature.geometry, BAJO_EL_AGUA.includes(g.tipo) ? aguas.filter(a => a.desde < g.hasta && g.desde < a.hasta).map(a => a.feature.geometry) : []);
      if (punto) features.push({ type: 'Feature', properties: { ...properties, etiqueta: true }, geometry: { type: 'Point', coordinates: punto.coordenadas } });
    } else if (g.tipo === 'catarata') {
      const punto = puntoMedio(g.feature.geometry);
      if (punto) features.push({ type: 'Feature', properties: { ...properties, etiqueta: true }, geometry: { type: 'Point', coordinates: punto } });
    }
  }
  return { type: 'FeatureCollection', features };
}

/** La latitud media de los vértices de una geometría. */
function latitudMedia(geometria) {
  let suma = 0, n = 0;
  const recorrer = c => { if (typeof c[0] === 'number') { suma += c[1]; n++; } else c.forEach(recorrer); };
  recorrer(geometria.coordinates);
  return n ? suma / n : 0;
}

/** El punto de en medio (por número de vértices) de una línea, o de la primera de varias. */
function puntoMedio(geometria) {
  const linea = geometria.type === 'MultiLineString' ? geometria.coordinates[0] : geometria.coordinates;
  if (!linea?.length) return null;
  const a = linea[Math.floor((linea.length - 1) / 2)], b = linea[Math.ceil((linea.length - 1) / 2)];
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

/** Un punto por cada nombre de lugar, activo solo mientras se usó ese nombre y existió el lugar. */
export function geojsonLugares(modelo, cfg) {
  const features = [];
  for (const lugar of modelo.lugares.values()) {
    for (const nombre of modelo.nombres.get(lugar.id) || []) {
      const desde = Math.max(lugar.desde, nombre.desde), hasta = Math.min(lugar.hasta, nombre.hasta);
      if (hasta <= desde) continue;
      features.push({
        type: 'Feature',
        properties: {
          lugar: lugar.id, importancia: lugar.importancia, desde, hasta,
          ...Object.fromEntries(cfg.idiomas.map(i => [`nombre_${i.codigo}`, nombre.fila[`nombre_${i.codigo}`] || ''])),
          nombre_original: nombre.fila.nombre_original || '',
        },
        geometry: { type: 'Point', coordinates: [lugar.lon, lugar.lat] },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}
