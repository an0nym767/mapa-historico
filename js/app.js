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

export const VERSION = '0.2.1';

const CLAVE_VISTA = 'mapa-historico.vista';
const CLAVE_IDIOMA = 'mapa-historico.idioma';
const $ = selector => document.querySelector(selector);

const fuenteApp = new HttpSource('./');

/** Estado compartido de la app. */
const app = { fuente: null, modo: 'ejemplo', cfg: null, modelo: null, mapa: null, deslizador: null, paneles: null, ajustes: null };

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
 * Abre el panel de un elemento. Con `saltar`, si el elemento no se ve en el
 * año actual (por ejemplo, al seguir un enlace), el deslizador va a su inicio.
 */
function abrirElemento(id, { saltar = false } = {}) {
  const el = app.modelo.elementos.get(id);
  if (!el) return;
  if (saltar && opacidadEn(app.deslizador.anio, el.span, app.deslizador.aniosPorPixel * 8) === 0) {
    app.deslizador.irA(el.span.nInicio + Math.min(0.5, (el.span.nFin - el.span.nInicio) / 4));
  }
  app.paneles.abrir(id, app.deslizador.anio);
  app.mapa.seleccionar(id);
  app.mapa.mostrarPunto(el.lon, el.lat);
}

/** Contenido del aviso que aparece al pasar el ratón por encima de un símbolo. */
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
  abrirAjustes();
}

// ── Conexión con GitHub ───────────────────────────────────────────────────

async function abrirAjustes() {
  const conexion = leerConexion();
  app.ajustes.abrir(app.cfg, {
    modo: app.modo,
    repo: conexion.repo || '',
    ultimaSincronizacion: await store.getMeta('ultimaComprobacion'),
    avisos: app.modelo.avisos,
    version: VERSION,
  });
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
    if (resultado.cambios || app.modo !== 'github') {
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
  if ($('#ajustes').open) abrirAjustes();
}

async function desconectar() {
  guardarConexion({ modo: 'ejemplo' });
  await store.clear();
  app.fuente = new HttpSource('ejemplo/');
  app.modo = 'ejemplo';
  await recargarDatos();
  abrirAjustes();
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
  app.mapa = new Mapa($('#mapa'), cfg, { onSeleccion: id => abrirElemento(id), contenidoAviso });
  await app.mapa.iniciar({ anio: vista.anio, centro: vista.centro, zoom: vista.zoom });
  app.mapa.cargarDatos(modelo, simbolos);

  app.paneles = new Paneles($('#panel'), {
    onIrAElemento: id => abrirElemento(id, { saltar: true }),
    onIrAAnio: anio => app.deslizador.irA(anio),
    onCerrar: () => app.mapa.seleccionar(''),
  });
  app.paneles.setContexto(cfg, modelo, app.fuente);

  app.deslizador = new Deslizador($('#deslizador'), cfg, { anio: vista.anio, ventana: vista.ventana, onCambio: alCambiarAnio });
  app.deslizador.setMarcas(marcasDeslizador());

  app.ajustes = new Ajustes($('#ajustes'), { onIdioma: cambiarIdioma, onConectar: conectar, onSincronizar: () => sincronizar(true), onDesconectar: desconectar });
  $('#boton-ajustes').addEventListener('click', abrirAjustes);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && app.paneles.abierto && !$('#ajustes').open) app.paneles.cerrar();
  });
  app.mapa.map.on('moveend', guardarVista);
  window.addEventListener('online', () => { if (app.modo === 'github') sincronizar(false); });

  ocultarCarga();
  if (apertura.pendienteSincronizar) sincronizar(false);
  if (modelo.avisos.length) console.info('Avisos de datos:', modelo.avisos);
  window.mapaHistorico = app; // para depurar desde la consola del navegador
}

iniciar().catch(error => {
  console.error(error);
  mostrarCarga(`⚠ ${error.message}`);
});
