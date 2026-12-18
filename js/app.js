/**
 * Arranque de la app y coordinación de sus piezas.
 *
 * Orden de arranque:
 *   1. Elige la fuente de datos (ejemplos, carpeta local o GitHub) y, si es la
 *      primera vez con GitHub, descarga la copia local.
 *   2. Carga la configuración, el modelo y los símbolos.
 *   3. Crea el mapa, el deslizador, el panel y los ajustes, y los conecta.
 *   4. Con GitHub y copia local ya existente, sincroniza en segundo plano y,
 *      si hay cambios, recarga los datos sin reiniciar la app.
 *
 * Los elementos hechos a mano (js/a-mano.js) se guardan como paquetes: con un
 * token que puede escribir, se suben a paquetes/entrada/ y la app vigila el
 * informe de la GitHub Action para sincronizar en cuanto se aplican.
 */

import { HttpSource, CacheSource, abrirFuenteDatos, leerConexion, guardarConexion, repoDesdeConexion } from './datos.js';
import { GitHubRepo, GitHubError, syncRepo } from './github.js';
import { store, requestPersistence } from './almacen.js';
import { cargarConfiguracion } from './config.js';
import { cargarModelo } from './modelo.js';
import { crearSimbolos } from './iconos.js';
import { Mapa } from './mapa.js';
import { Deslizador } from './deslizador.js';
import { Paneles } from './paneles.js';
import { Ajustes } from './ajustes.js';
import { formatearRango, leerFecha, astro } from './fechas.js';
import { opacidadEn } from './tiempo.js';
import { abrirPaquete } from './paquete.js';
import { Editor, esAMano, leerBorrador, paqueteBaja } from './a-mano.js';
import { exportarElemento, exportarIndice, compartirODescargar, descargar } from './exportar.js';
import { escribirZip } from './zip.js';
import { Visor } from './visor.js';

export const VERSION = '0.13.0';

const CLAVE_VISTA = 'mapa-historico.vista';
const CLAVE_IDIOMA = 'mapa-historico.idioma';
const CLAVE_FRONTERAS = 'mapa-historico.fronteras'; // estilo de las fronteras elegido en este dispositivo
const CLAVE_PAISAJE = 'mapa-historico.paisaje'; // paisaje de fondo elegido en este dispositivo
const CLAVE_RELIEVE = 'mapa-historico.relieve'; // relieve sombreado en este dispositivo ('si' o 'no')
const CLAVE_AHORRO = 'mapa-historico.ahorro'; // dibujar con menos resolución en este dispositivo ('si' o 'no')
const CLAVE_PENDIENTES = 'mapa-historico.pendientes'; // paquetes subidos cuyo informe aún no se ha visto
const $ = selector => document.querySelector(selector);

const fuenteApp = new HttpSource('./');

/** Estado compartido de la app. */
const app = { fuente: null, modo: 'ejemplo', cfg: null, modelo: null, mapa: null, deslizador: null, paneles: null, ajustes: null, editor: null, vistaPrevia: null, ultimaComprobacion: null };

// ── Pantalla de carga y avisos ────────────────────────────────────────────

function mostrarCarga(texto, fraccion = null) {
  const carga = $('#carga');
  carga.hidden = false;
  carga.querySelector('.carga-texto').textContent = texto;
  const barra = carga.querySelector('.carga-barra');
  barra.hidden = fraccion === null;
  if (fraccion !== null) barra.firstElementChild.style.width = `${Math.round(fraccion * 100)}%`;
}

function ocultarCarga() {
  $('#carga').hidden = true;
}

let temporizadorAviso = 0;
/** Mensaje breve en la parte de arriba. Con `accion`, añade un botón. */
function avisar(texto, { error = false, duracion = 5000, accion = null } = {}) {
  const aviso = $('#aviso');
  aviso.innerHTML = '';
  aviso.append(document.createTextNode(texto));
  if (accion) {
    const boton = Object.assign(document.createElement('button'), { type: 'button', textContent: accion.texto });
    boton.addEventListener('click', accion.alPulsar);
    aviso.append(boton);
  }
  aviso.classList.toggle('error', error);
  aviso.hidden = false;
  clearTimeout(temporizadorAviso);
  if (duracion) temporizadorAviso = setTimeout(() => { aviso.hidden = true; }, duracion);
}

/** Texto comprensible para un error de la conexión con GitHub. */
function mensajeError(error, cfg) {
  if (error instanceof GitHubError) return cfg.t(`error.${error.tipo}`);
  return cfg.t('error.otro', { detalle: error.message });
}

// ── Carga de datos ────────────────────────────────────────────────────────

async function cargarTodo() {
  // Los datos de ejemplo usan la configuración de la app; tus datos pueden traer la suya.
  const cfg = await cargarConfiguracion(app.modo === 'ejemplo' ? fuenteApp : app.fuente, fuenteApp);
  cfg.setIdioma(localStorage.getItem(CLAVE_IDIOMA) || cfg.ajuste('idioma.defecto', '') || navigator.language?.slice(0, 2));
  const [modelo, simbolos] = await Promise.all([cargarModelo(app.fuente, fuenteApp, cfg), crearSimbolos(cfg)]);
  return { cfg, modelo, simbolos };
}

/** Vuelve a leer configuración y contenido (tras sincronizar o cambiar de fuente) sin reiniciar la app. */
async function recargarDatos() {
  const { cfg, modelo, simbolos } = await cargarTodo();
  Object.assign(app, { cfg, modelo });
  app.mapa.cfg = cfg;
  app.mapa.cargarDatos(modelo, simbolos);
  app.mapa.actualizarIdioma();
  app.deslizador.cfg = cfg;
  app.deslizador.setMarcas(marcasDeslizador());
  app.deslizador.refrescarTextos();
  app.paneles.setContexto(cfg, modelo, app.fuente);
  app.paneles.refrescar();
  aplicarIdiomaDocumento();
}

function marcasDeslizador() {
  return [...app.modelo.elementos.values()].map(el => ({
    inicio: el.span.nInicio, fin: el.span.nFin, color: app.cfg.categorias.get(el.categoria)?.color || '#7a6a58',
  }));
}

function aplicarIdiomaDocumento() {
  const { cfg } = app;
  document.documentElement.lang = cfg.idioma;
  document.title = cfg.t('app.titulo');
  $('#titulo').textContent = cfg.t('app.titulo');
  $('#boton-ajustes').title = cfg.t('ajustes.titulo');
  $('#boton-ajustes').setAttribute('aria-label', cfg.t('ajustes.titulo'));
  $('#modo-ejemplo').textContent = app.modo === 'ejemplo' ? cfg.t('ajustes.etiqueta_ejemplo') : '';
  $('#modo-ejemplo').hidden = app.modo !== 'ejemplo';
  if (app.vistaPrevia) mostrarBarraVistaPrevia();
}

// ── Vista previa de un paquete ────────────────────────────────────────────

/**
 * Muestra en el mapa un paquete (.zip) como si estuviera aplicado, sin
 * guardar nada. Se abre desde los ajustes o arrastrando el .zip sobre el mapa.
 */
async function verPaquete(archivo, { borrador = null } = {}) {
  const { cfg } = app;
  try {
    const base = app.vistaPrevia ? app.vistaPrevia.fuenteReal : app.fuente; // un paquete nuevo sustituye al anterior
    const paquete = await abrirPaquete(archivo, base);
    // `borrador`: el paquete sale del editor, y la barra ofrece volver a él.
    app.vistaPrevia = { ...paquete, fuenteReal: base, borrador };
    app.fuente = paquete.fuente;
    await recargarDatos();
    mostrarBarraVistaPrevia();
    // Se enseña lo primero que trae el paquete, en el panel que cambia si lo hay.
    const primero = paquete.tocados.find(t => app.modelo.elementos.has(t.elemento));
    if (primero) abrirElemento(primero.elemento, { saltar: true, panel: primero.panel });
  } catch (error) {
    avisar(cfg.t('vista.error', { detalle: error.message }), { error: true, duracion: 10000 });
  }
}

async function salirDeVistaPrevia() {
  if (!app.vistaPrevia) return;
  app.fuente = app.vistaPrevia.fuenteReal;
  app.vistaPrevia = null;
  $('#vista-previa').hidden = true;
  await recargarDatos();
}

function mostrarBarraVistaPrevia() {
  const { cfg, vistaPrevia: v } = app;
  const barra = $('#vista-previa');
  barra.innerHTML = '';
  const titulo = Object.assign(document.createElement('strong'), { textContent: cfg.t('vista.titulo', { descripcion: v.descripcion }) });
  const resumen = Object.assign(document.createElement('span'), { textContent: cfg.t('vista.resumen', { altas: v.cuenta.alta, cambios: v.cuenta.cambio, bajas: v.cuenta.baja }) });
  const salir = Object.assign(document.createElement('button'), { type: 'button', textContent: cfg.t('vista.salir') });
  salir.addEventListener('click', salirDeVistaPrevia);
  barra.append(titulo, resumen, salir);
  if (v.borrador) {
    // Se vuelve al editor con los datos de siempre: si no, el elemento que se ve en la vista previa ya «existiría».
    const volver = Object.assign(document.createElement('button'), { type: 'button', textContent: cfg.t('vista.volver_editor') });
    volver.addEventListener('click', async () => { const { borrador } = v; await salirDeVistaPrevia(); app.editor.abrir({ borrador }); });
    barra.append(volver);
  }
  if (v.problemas.length) {
    const detalles = document.createElement('details');
    detalles.append(Object.assign(document.createElement('summary'), { textContent: cfg.t('vista.problemas', { n: v.problemas.length }) }));
    const lista = document.createElement('ul');
    for (const p of v.problemas) lista.append(Object.assign(document.createElement('li'), { textContent: p }));
    detalles.append(lista);
    barra.append(detalles);
  }
  barra.hidden = false;
}

// ── Vista guardada (año, zoom del deslizador y posición del mapa) ─────────

function leerVista() {
  let guardada = {};
  try { guardada = JSON.parse(localStorage.getItem(CLAVE_VISTA)) || {}; } catch { /* sin vista guardada */ }
  return {
    anio: Number.isFinite(guardada.anio) ? guardada.anio : astro(app.cfg.ajusteNumero('tiempo.inicial', 1500)) + 0.5,
    ventana: Number.isFinite(guardada.ventana) ? guardada.ventana : 250,
    centro: Array.isArray(guardada.centro) ? guardada.centro : [15, 35],
    zoom: Number.isFinite(guardada.zoom) ? guardada.zoom : 1.6,
  };
}

function guardarVista() {
  if (!app.mapa || !app.deslizador) return;
  localStorage.setItem(CLAVE_VISTA, JSON.stringify({ anio: app.deslizador.anio, ventana: app.deslizador.ventana, ...app.mapa.vista }));
}

// ── Interacción ───────────────────────────────────────────────────────────

let ultimoGuardado = 0;
function alCambiarAnio(anio, aniosPorPixel) {
  // El margen (8 píxeles de la regla) hace visibles los sucesos muy breves al mirar épocas largas.
  app.mapa?.setAnio(anio, aniosPorPixel * 8);
  app.paneles?.alCambiarAnio(anio);
  const ahora = performance.now();
  if (ahora - ultimoGuardado > 1000) { ultimoGuardado = ahora; guardarVista(); }
}

/**
 * Abre el panel de un elemento (o su panel `panel`, si se da). Con `saltar`,
 * si el elemento no se ve en el año actual (por ejemplo, al seguir un
 * enlace), el deslizador va a su inicio, o al de la fase pedida.
 */
function abrirElemento(id, { saltar = false, panel: panelId = '' } = {}) {
  const el = app.modelo.elementos.get(id);
  if (!el) return;
  const panel = el.paneles.find(p => p.id === panelId);
  const t = app.deslizador.anio;
  if (saltar && panel && el.paneles.length > 1 && (t < panel.inicio || t >= panel.fin)) {
    app.deslizador.irA(panel.inicio + Math.min(0.5, (panel.fin - panel.inicio) / 2));
  } else if (saltar && opacidadEn(t, el.span, app.deslizador.aniosPorPixel * 8) === 0) {
    app.deslizador.irA(el.span.nInicio + Math.min(0.5, (el.span.nFin - el.span.nInicio) / 4));
  }
  app.paneles.abrir(id, app.deslizador.anio, panel?.id);
  app.mapa.seleccionar(id);
  app.mapa.mostrarPunto(el.lon, el.lat, huecoDelPanel());
}

/**
 * Al pulsar un enlace «forma:» de un panel: si la forma no se ve en el año del
 * deslizador, el deslizador va al momento más cercano en que se ve (en una
 * ruta, al final del recorrido, donde se ve entera); luego el mapa la encuadra
 * y la resalta un momento.
 */
function irAForma(id) {
  const entrada = app.modelo.formas.get(id);
  if (!entrada) return;
  const { elemento, forma } = entrada;
  let inicio = Math.max(forma.desde, elemento.span.nInicio);
  const fin = Math.min(forma.hasta, elemento.span.nFin);
  if (forma.tiempos) inicio = Math.max(inicio, forma.tiempos[0]); // una ruta no se ve antes de su primera parada
  const t = app.deslizador.anio;
  if (t < inicio || t > fin) {
    const destino = forma.tiempos ? forma.tiempos[forma.tiempos.length - 1] : Math.max(t, inicio);
    app.deslizador.irA(Math.min(Math.max(destino, inicio), Math.max(inicio, fin - 1e-6)));
  }
  app.mapa.resaltarForma(id);
  app.mapa.mostrarForma(id, huecoDelPanel());
  clearTimeout(app.temporizadorForma);
  app.temporizadorForma = setTimeout(() => app.mapa.resaltarForma(''), 2500);
}

/**
 * Lo que tapan el panel, el deslizador y la barra de la vista previa, para que
 * el mapa encuadre en el hueco que queda (la barra de arriba ya la cuenta el mapa).
 */
function huecoDelPanel() {
  const panel = $('#panel'), barra = $('#vista-previa'), deslizador = $('#deslizador').offsetHeight + 12;
  const top = barra.hidden ? 0 : Math.max(0, barra.getBoundingClientRect().bottom - 60);
  if (panel.hidden) return { top, bottom: deslizador };
  return window.innerWidth > 700 ? { top, right: panel.offsetWidth + 12, bottom: deslizador } : { top, bottom: panel.offsetHeight + deslizador };
}

/**
 * Contenido del aviso del mapa. Para un símbolo: título, fechas y resumen.
 * Para una forma (ruta, línea o área): su nombre, si lo tiene, y de qué
 * elemento es; una ruta dice además cuándo se recorrió. Con `abrir`, un botón
 * que abre el panel (en pantallas táctiles, donde no hay «pasar por encima»).
 */
function contenidoAviso(objetivo, { abrir } = {}) {
  const el = app.modelo.elementos.get(objetivo.elemento);
  if (!el) return null;
  const { cfg } = app;
  const titulo = cfg.campo(el.fila, 'titulo');
  let partes;
  if (objetivo.tipo === 'elemento') {
    partes = [['strong', titulo], ['span', formatearRango(el.inicio, el.fin, cfg)], ['p', cfg.campo(el.fila, 'resumen')]];
  } else {
    const forma = el.geometrias.find(g => g.id === objetivo.forma);
    const nombre = forma ? cfg.campo(forma.feature.properties || {}, 'etiqueta') : '';
    partes = nombre ? [['strong', nombre], ['span', titulo]] : [['strong', titulo], ['span', formatearRango(el.inicio, el.fin, cfg)]];
    if (forma?.forma === 'ruta') partes.push(['span', rangoDeRuta(forma, cfg)]);
  }
  const caja = document.createElement('div');
  for (const [etiqueta, texto] of partes) {
    if (texto) caja.append(Object.assign(document.createElement(etiqueta), { textContent: texto }));
  }
  if (abrir) {
    const boton = Object.assign(document.createElement('button'), { type: 'button', textContent: cfg.t('mapa.abrir') });
    boton.addEventListener('click', abrir);
    caja.append(boton);
  }
  return caja;
}

/** Fechas de la primera y la última parada de una ruta, con su precisión. */
function rangoDeRuta(forma, cfg) {
  const tiempos = forma.feature.properties?.tiempos || [];
  try {
    return formatearRango(leerFecha(String(tiempos[0])), leerFecha(String(tiempos[tiempos.length - 1])), cfg);
  } catch {
    return '';
  }
}

function cambiarIdioma(codigo) {
  app.cfg.setIdioma(codigo);
  localStorage.setItem(CLAVE_IDIOMA, codigo);
  aplicarIdiomaDocumento();
  app.mapa.actualizarIdioma();
  app.deslizador.refrescarTextos();
  app.paneles.refrescar();
  abrirAjustes(true);
}

// ── Elementos a mano y «Exportar para Claude» ─────────────────────────────

/**
 * Abre el editor de elementos: uno nuevo (en `lugar`, si se da), un borrador
 * que se había dejado a medias, o el elemento `id` para cambiarlo.
 */
async function abrirEditor({ lugar = null, id = null } = {}) {
  if (app.vistaPrevia) await salirDeVistaPrevia(); // se edita sobre los datos de verdad
  app.mapa.quitarAviso();
  const elemento = id ? app.modelo.elementos.get(id) : null;
  const borrador = leerBorrador();
  // Un borrador del mismo elemento (o de uno nuevo, si se pide uno nuevo) se retoma.
  if (borrador && (elemento ? borrador.id === elemento.id : !borrador.id)) {
    if (lugar) Object.assign(borrador.datos, { lat: lugar.lat, lon: lugar.lng });
    return app.editor.abrir({ borrador });
  }
  const centro = app.mapa.map.getCenter();
  return app.editor.abrir({ elemento, lugar: lugar || { lng: centro.lng, lat: centro.lat } });
}

/** Lo que sale al pulsar con el botón derecho (o mantener pulsado) en el mapa. */
function menuDelMapa(lngLat) {
  if (!app.cfg) return null;
  const boton = Object.assign(document.createElement('button'), { type: 'button', textContent: app.cfg.t('mapa.anadir_aqui') });
  boton.addEventListener('click', () => abrirEditor({ lugar: { lng: ((lngLat.lng + 540) % 360) - 180, lat: lngLat.lat } }));
  const caja = document.createElement('div');
  caja.className = 'menu-mapa';
  caja.append(boton);
  return caja;
}

/** Mientras el editor espera un lugar: un aviso arriba, con un botón para cancelar. */
function elegirLugar() {
  const promesa = app.mapa.elegirLugar();
  avisar(app.cfg.t('editor.lugar_aviso'), { duracion: 0, accion: { texto: app.cfg.t('editor.cancelar'), alPulsar: () => app.mapa.cancelarElegir() } });
  return promesa.finally(() => { $('#aviso').hidden = true; });
}

async function verPaqueteDelEditor(paquete, borrador) {
  const blob = await escribirZip(paquete.archivos);
  await verPaquete(new File([blob], paquete.nombre, { type: 'application/zip' }), { borrador });
}

/**
 * Sube el paquete a paquetes/entrada/ (o lo descarga, con `descargar` o sin
 * conexión con GitHub). Lanza un Error con un mensaje para el editor si falla.
 * `baja`: el paquete borra un elemento (`titulo`), y el aviso de cuando se
 * aplica lo dice.
 */
async function guardarPaquete(paquete, borrador, { descargar: soloDescargar = false, baja = false, titulo = '', id = '' } = {}) {
  const { cfg } = app;
  const blob = await escribirZip(paquete.archivos);
  if (soloDescargar || app.modo !== 'github') {
    descargar(paquete.nombre, blob);
    avisar(cfg.t('editor.descargado'), { duracion: 12000 });
    return;
  }
  try {
    await repoDesdeConexion(leerConexion()).subirArchivo(`paquetes/entrada/${paquete.nombre}`, blob, paquete.descripcion);
  } catch (error) {
    if (error instanceof GitHubError && error.tipo === 'escritura') throw new Error(cfg.t('error.escritura'));
    throw new Error(mensajeError(error, cfg));
  }
  const pendientes = leerPendientes();
  pendientes.push({ nombre: paquete.nombre, titulo: titulo || borrador?.datos?.titulo || paquete.descripcion, borrador, baja, id, subido: Date.now() });
  guardarPendientes(pendientes);
  avisar(cfg.t(baja ? 'borrar.subido' : 'editor.subido'), { duracion: 10000 });
  vigilarPendientes();
}

/**
 * «Borrar» en el panel de un elemento de tus datos: tras un aviso, sube a tu
 * repositorio el paquete que lo borra con todo lo suyo (como el editor con los
 * hechos a mano). Si el token de este dispositivo solo puede leer, lo dice y
 * ofrece descargar el paquete para subirlo en github.com.
 */
async function borrarElemento(id) {
  const elemento = app.modelo.elementos.get(id);
  if (!elemento) return;
  const { cfg } = app;
  const titulo = cfg.campo(elemento.fila, 'titulo') || id;
  // Ya se pidió (y la Action aún no lo ha aplicado): un segundo paquete se rechazaría porque el elemento ya no existiría.
  if (leerPendientes().some(p => p.baja && p.id === id)) {
    avisar(cfg.t('borrar.ya_pedido', { titulo }), { duracion: 8000 });
    return;
  }
  const otros = new Set(elemento.relaciones.map(r => r.otro)).size;
  const pregunta = cfg.t('borrar.seguro', { titulo, paneles: elemento.paneles.length, formas: elemento.geometrias.length, relaciones: otros });
  if (!window.confirm(pregunta)) return;
  const paquete = paqueteBaja(elemento, { idioma: cfg.idioma, descripcion: t => cfg.t('borrar.paquete', { titulo: t }) });
  try {
    await guardarPaquete(paquete, null, { baja: true, titulo, id });
  } catch (error) {
    avisar(error.message, {
      error: true, duracion: 0,
      accion: { texto: cfg.t('borrar.descargar'), alPulsar: () => { $('#aviso').hidden = true; guardarPaquete(paquete, null, { descargar: true }); } },
    });
  }
}

/** «Exportar el índice para Claude» (en los ajustes): la lista de todo lo tuyo, para enlazarlo, cambiarlo o borrarlo. */
async function exportarIndiceDeDatos() {
  const { cfg } = app;
  try {
    const { nombre, blob } = await exportarIndice({ modelo: app.modelo, fuente: app.fuente, cfg, version: VERSION });
    const resultado = await compartirODescargar(nombre, blob, cfg.t('indice.titulo'));
    if (resultado !== 'cancelado') avisar(cfg.t('indice.hecho'), { duracion: 10000 });
  } catch (error) {
    console.error(error);
    avisar(cfg.t('exportar.error', { detalle: error.message }), { error: true, duracion: 10000 });
  }
}

function leerPendientes() {
  try { return JSON.parse(localStorage.getItem(CLAVE_PENDIENTES)) || []; } catch { return []; }
}

function guardarPendientes(lista) {
  if (lista.length) localStorage.setItem(CLAVE_PENDIENTES, JSON.stringify(lista));
  else localStorage.removeItem(CLAVE_PENDIENTES);
}

const VIGILAR_CADA_MS = 20000; // cada cuánto se mira si la Action ha dejado el informe
const VIGILAR_HASTA_MS = 20 * 60000; // después, se deja de mirar (el informe estará en paquetes/ igualmente)

/**
 * Mira si la GitHub Action ya aplicó (o rechazó) los paquetes subidos: su
 * informe aparece en paquetes/aplicados/ o paquetes/rechazados/. Si alguno se
 * aplicó, sincroniza; si se rechazó, lo dice y ofrece volver al editor.
 */
function vigilarPendientes() {
  if (app.vigilando || app.modo !== 'github' || !leerPendientes().length) return;
  app.vigilando = setTimeout(async () => {
    app.vigilando = null;
    const { cfg } = app;
    const repo = repoDesdeConexion(leerConexion());
    let aplicados = 0;
    const quedan = [];
    for (const p of leerPendientes()) {
      const base = p.nombre.replace(/\.zip$/, '');
      try {
        if (await repo.leerArchivo(`paquetes/aplicados/${base}.informe.md`) !== null) {
          aplicados++;
          avisar(cfg.t(p.baja ? 'borrar.aplicado' : 'editor.aplicado', { titulo: p.titulo }), { duracion: 8000 });
          continue;
        }
        const informe = await repo.leerArchivo(`paquetes/rechazados/${base}.informe.md`);
        if (informe !== null) {
          const motivo = (informe.split('\n').find(l => l.startsWith('- ')) || '').slice(2);
          avisar(cfg.t('editor.rechazado', { titulo: p.titulo, motivo }), {
            error: true, duracion: 0,
            accion: p.borrador ? { texto: cfg.t('editor.reabrir'), alPulsar: () => { $('#aviso').hidden = true; app.editor.abrir({ borrador: p.borrador }); } } : null,
          });
          continue;
        }
      } catch (error) {
        console.warn('No se pudo mirar el informe de', p.nombre, error);
      }
      if (Date.now() - p.subido < VIGILAR_HASTA_MS) quedan.push(p);
    }
    guardarPendientes(quedan);
    if (aplicados) await sincronizar(false);
    vigilarPendientes();
  }, VIGILAR_CADA_MS);
}

/** «Exportar para Claude»: el elemento en un .zip, compartido (en el móvil) o descargado. */
async function exportar(id) {
  const elemento = app.modelo.elementos.get(id);
  if (!elemento) return;
  const { cfg } = app;
  try {
    const { nombre, blob } = await exportarElemento(elemento, { modelo: app.modelo, fuente: app.fuente, cfg, version: VERSION });
    const resultado = await compartirODescargar(nombre, blob, cfg.campo(elemento.fila, 'titulo'));
    if (resultado !== 'cancelado') avisar(cfg.t('exportar.hecho'), { duracion: 10000 });
  } catch (error) {
    console.error(error);
    avisar(cfg.t('exportar.error', { detalle: error.message }), { error: true, duracion: 10000 });
  }
}

// ── Conexión con GitHub ───────────────────────────────────────────────────

/**
 * Abre el diálogo de ajustes. Con `soloRefrescar` solo lo vuelve a dibujar si
 * está abierto. Se abre enseguida, con la fecha de la última comprobación que
 * se conoce: la de verdad está en IndexedDB (asíncrono) y, cuando llega, solo
 * se cambia ese texto (si el diálogo esperara a leerla, podría abrirse cuando
 * el usuario ya está en otra cosa, como la vista previa de un paquete).
 */
async function abrirAjustes(soloRefrescar = false) {
  if (soloRefrescar && !$('#ajustes').open) return;
  const conexion = leerConexion();
  app.ajustes.abrir(app.cfg, {
    modo: app.modo,
    repo: conexion.repo || '',
    ultimaSincronizacion: app.ultimaComprobacion ?? null,
    avisos: [...app.modelo.avisos, ...(app.mapa.fronteras?.avisos || [])],
    version: VERSION,
    fronteras: app.mapa.estiloFronteras,
    paisaje: app.mapa.modoPaisaje,
    relieve: app.mapa.relieve,
    ahorro: app.mapa.ahorro,
    densidad: window.devicePixelRatio || 1,
    borrador: Boolean(leerBorrador() && !leerBorrador().id), // un elemento nuevo a medias (los cambios a medias se retoman desde su panel)
  });
  const fecha = await store.getMeta('ultimaComprobacion');
  if (fecha !== app.ultimaComprobacion) {
    app.ultimaComprobacion = fecha;
    app.ajustes.actualizarEstado({ ultimaSincronizacion: fecha });
  }
}

function cambiarFronteras(modo) {
  localStorage.setItem(CLAVE_FRONTERAS, modo);
  app.mapa.setEstiloFronteras(modo);
}

/** Menos resolución (en pantallas de mucha densidad, dibuja menos píxeles): se guarda en este dispositivo. */
function cambiarAhorro(encendido) {
  localStorage.setItem(CLAVE_AHORRO, encendido ? 'si' : 'no');
  app.mapa.setAhorro(encendido);
}

/** Relieve sombreado: se guarda en este dispositivo. */
function cambiarRelieve(encendido) {
  localStorage.setItem(CLAVE_RELIEVE, encendido ? 'si' : 'no');
  app.mapa.setRelieve(encendido);
}

/** Paisaje de fondo ('ninguno' o 'biomas'): se guarda en este dispositivo. */
async function cambiarPaisaje(modo) {
  localStorage.setItem(CLAVE_PAISAJE, modo);
  try {
    await app.mapa.setPaisaje(modo);
  } catch (error) {
    console.warn(error);
    avisar(app.cfg.t('paisaje.error'), { error: true });
  }
}

/** Comprueba el token, guarda la conexión y descarga los datos. Lanza un Error con mensaje si algo falla. */
async function conectar(repo, token) {
  const anterior = leerConexion();
  const tokenFinal = token || (anterior.repo === repo ? anterior.token : '');
  const api = new URLSearchParams(location.search).get('api') || undefined; // solo para pruebas
  try {
    await new GitHubRepo({ repo, token: tokenFinal, api }).verify();
  } catch (error) {
    throw new Error(mensajeError(error, app.cfg));
  }
  // Justo después de pulsar «Conectar»: si el navegador pregunta (Firefox), se entiende por qué.
  requestPersistence();
  if (anterior.repo && anterior.repo !== repo) await store.clear();
  guardarConexion({ modo: 'github', repo, token: tokenFinal });
  await sincronizar(true);
}

/**
 * Sincroniza con GitHub. Si hay cambios (o si antes se mostraban los
 * ejemplos), recarga los datos. Con `manual`, los errores se lanzan para que
 * los muestre el diálogo de ajustes; si no, se avisan arriba.
 */
async function sincronizar(manual) {
  const conexion = leerConexion();
  if (conexion.modo !== 'github') return;
  const { cfg } = app;
  try {
    const resultado = await syncRepo(repoDesdeConexion(conexion), progreso => {
      if (manual && progreso.fase === 'descargando') avisar(cfg.t('carga.descargando', { n: progreso.hechos, total: progreso.total }), { duracion: 0 });
    });
    if (app.vistaPrevia && (resultado.cambios || app.modo !== 'github')) {
      // Durante una vista previa no se recarga: los datos nuevos se ven al salir de ella.
      app.vistaPrevia.fuenteReal = new CacheSource();
      app.modo = 'github';
    } else if (resultado.cambios || app.modo !== 'github') {
      app.fuente = new CacheSource();
      app.modo = 'github';
      await recargarDatos();
      avisar(cfg.t('aviso.datos_actualizados'));
    } else if (manual) {
      avisar(cfg.t('aviso.sin_cambios'));
    }
  } catch (error) {
    const texto = mensajeError(error, cfg);
    if (manual) { $('#aviso').hidden = true; throw new Error(texto); }
    // En segundo plano, un fallo de red solo significa que se sigue con la copia guardada.
    avisar(error.tipo === 'red' ? cfg.t('aviso.sin_conexion') : texto, { error: error.tipo !== 'red', duracion: 8000 });
  }
  abrirAjustes(true);
}

async function desconectar() {
  guardarConexion({ modo: 'ejemplo' });
  await store.clear();
  app.fuente = new HttpSource('ejemplo/');
  app.modo = 'ejemplo';
  await recargarDatos();
  abrirAjustes(true);
}

// ── Service worker (funcionamiento sin conexión y actualizaciones) ────────

function registrarServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const habiaControlador = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.register('sw.js').catch(error => console.warn('Service worker no registrado', error));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Una versión nueva de la app se acaba de instalar: se ofrece recargar.
    if (habiaControlador && app.cfg) avisar(app.cfg.t('aviso.version_nueva'), { duracion: 0, accion: { texto: app.cfg.t('aviso.recargar'), alPulsar: () => location.reload() } });
  });
}

// ── Arranque ──────────────────────────────────────────────────────────────

async function iniciar() {
  registrarServiceWorker();
  // Almacenamiento permanente: a una app instalada, Chrome se lo concede sin preguntar. Firefox
  // pregunta, así que en una pestaña normal solo se pide al conectar los datos (ver conectar()).
  if (window.matchMedia('(display-mode: standalone)').matches) requestPersistence();

  // Configuración de la app, solo para los textos de la pantalla de carga.
  const cfgCarga = await cargarConfiguracion(fuenteApp, fuenteApp);
  cfgCarga.setIdioma(localStorage.getItem(CLAVE_IDIOMA) || navigator.language?.slice(0, 2));
  mostrarCarga(cfgCarga.t('carga.abriendo'));

  const apertura = await abrirFuenteDatos(progreso => {
    if (progreso.fase === 'descargando') mostrarCarga(cfgCarga.t('carga.descargando', { n: progreso.hechos, total: progreso.total }), progreso.total ? progreso.hechos / progreso.total : 0);
    else mostrarCarga(cfgCarga.t('carga.comprobando'));
  });
  app.fuente = apertura.fuente;
  app.modo = apertura.modo;

  const { cfg, modelo, simbolos } = await cargarTodo();
  Object.assign(app, { cfg, modelo });
  aplicarIdiomaDocumento();
  if (apertura.error) avisar(mensajeError(apertura.error, cfg), { error: true, duracion: 10000 });

  const vista = leerVista();
  app.mapa = new Mapa($('#mapa'), cfg, { onSeleccion: id => abrirElemento(id), contenidoAviso, menuEn: menuDelMapa });
  await app.mapa.iniciar({ anio: vista.anio, centro: vista.centro, zoom: vista.zoom });
  app.mapa.setEstiloFronteras(localStorage.getItem(CLAVE_FRONTERAS) || cfg.ajuste('mapa.fronteras', 'auto'));
  const paisaje = localStorage.getItem(CLAVE_PAISAJE) || cfg.ajuste('mapa.paisaje', 'ninguno');
  if (paisaje !== 'ninguno') app.mapa.setPaisaje(paisaje).catch(error => console.warn('Biomas no disponibles', error));
  app.mapa.setRelieve((localStorage.getItem(CLAVE_RELIEVE) || cfg.ajuste('mapa.relieve', 'si')) === 'si');
  app.mapa.setAhorro((localStorage.getItem(CLAVE_AHORRO) || cfg.ajuste('mapa.ahorro', 'no')) === 'si');
  app.mapa.cargarDatos(modelo, simbolos);

  app.visor = new Visor($('#visor'), () => app.cfg);
  app.paneles = new Paneles($('#panel'), {
    onIrAElemento: id => abrirElemento(id, { saltar: true }),
    onIrAAnio: anio => app.deslizador.irA(anio),
    onResaltarForma: id => app.mapa.resaltarForma(id),
    onIrAForma: irAForma,
    onCerrar: () => app.mapa.seleccionar(''),
    onExportar: exportar,
    onEditar: id => abrirEditor({ id }),
    editable: elemento => esAMano(elemento, app.cfg),
    // Borrar solo los elementos de tus datos (no los de ejemplo), y no en la vista previa de un paquete.
    onBorrar: borrarElemento,
    borrable: () => app.modo === 'github' && !app.vistaPrevia,
    onVerImagen: (contenedor, nodo) => app.visor.abrirDesde(contenedor, nodo),
    sustituidas: elemento => app.mapa.sustituidasPor(elemento),
  });
  app.paneles.setContexto(cfg, modelo, app.fuente);
  // Las formas que sustituyen las manchas se saben cuando están las fronteras: entonces el panel abierto lo dice.
  app.mapa.onFronteras = () => app.paneles.dibujarSustituidas();

  app.deslizador = new Deslizador($('#deslizador'), cfg, { anio: vista.anio, ventana: vista.ventana, onCambio: alCambiarAnio });
  app.deslizador.setMarcas(marcasDeslizador());

  app.ajustes = new Ajustes($('#ajustes'), { onIdioma: cambiarIdioma, onFronteras: cambiarFronteras, onPaisaje: cambiarPaisaje, onRelieve: cambiarRelieve, onAhorro: cambiarAhorro, onConectar: conectar, onSincronizar: () => sincronizar(true), onDesconectar: desconectar, onPaquete: archivo => verPaquete(archivo), onAnadir: () => abrirEditor(), onIndice: exportarIndiceDeDatos });
  app.editor = new Editor($('#editor'), {
    onGuardar: guardarPaquete,
    onVer: verPaqueteDelEditor,
    onElegirLugar: elegirLugar,
    contexto: () => ({ cfg: app.cfg, modelo: app.modelo, fuente: app.fuente, puedeSubir: app.modo === 'github' }),
  });
  // Un paquete .zip arrastrado sobre la app se abre en vista previa.
  window.addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
  window.addEventListener('drop', e => {
    if (!e.dataTransfer?.files.length) return;
    e.preventDefault(); // que el navegador no abra el archivo en lugar de la app
    const archivo = [...e.dataTransfer.files].find(f => /\.zip$/i.test(f.name));
    if (archivo) verPaquete(archivo);
  });
  $('#boton-ajustes').addEventListener('click', () => abrirAjustes());
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && app.mapa.eligiendo) { app.mapa.cancelarElegir(); return; }
    if (e.key !== 'Escape' || !app.paneles.abierto || $('#ajustes').open || $('#editor').open || $('#visor').open) return;
    // Esc sale primero de la pantalla completa; otra vez, cierra el panel.
    if (app.paneles.completo) app.paneles.setCompleto(false);
    else app.paneles.cerrar();
  });
  app.mapa.map.on('moveend', guardarVista);
  window.addEventListener('online', () => { if (app.modo === 'github') sincronizar(false); });

  ocultarCarga();
  if (apertura.pendienteSincronizar) sincronizar(false);
  vigilarPendientes(); // paquetes subidos antes de cerrar la app, cuyo informe aún no se había visto
  if (modelo.avisos.length) console.info('Avisos de datos:', modelo.avisos);
  window.mapaHistorico = app; // para depurar desde la consola del navegador
}

iniciar().catch(error => {
  console.error(error);
  mostrarCarga(`⚠ ${error.message}`);
});
