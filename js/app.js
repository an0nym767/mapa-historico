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
 * Lo que se cambia en la app (js/editor.js) se guarda primero en este
 * dispositivo (js/mis-cambios.js), por encima de los datos: `app.fuenteDatos`
 * son los datos tal como están en el repositorio (o los ejemplos) y
 * `app.fuente`, los mismos con esos cambios, que es lo que usa todo lo demás.
 * Con un token que puede escribir, se suben como un paquete a
 * paquetes/entrada/, y la app vigila el informe de la GitHub Action para
 * sincronizar en cuanto se aplica. Si el token puede escribir se comprueba al
 * conectar (y se ve en los ajustes).
 *
 * Hay dos modelos: el completo y el visible (app.modelo), sin los elementos
 * ocultos en este dispositivo (js/ocultos.js).
 */

import { HttpSource, CacheSource, abrirFuenteDatos, leerConexion, guardarConexion, repoDesdeConexion } from './datos.js';
import { GitHubRepo, GitHubError, syncRepo } from './github.js';
import { store, requestPersistence } from './almacen.js';
import { cargarConfiguracion } from './config.js';
import { cargarModelo, colorDeElemento } from './modelo.js';
import { crearSimbolos } from './iconos.js';
import { Mapa } from './mapa.js';
import { ANCHO_CAJA } from './escala.js';
import { Deslizador } from './deslizador.js';
import { Paneles } from './paneles.js';
import { Ajustes } from './ajustes.js';
import { formatearDecimal, formatearRango, leerFecha, astro, historico, periodo } from './fechas.js';
import { opacidadEn } from './tiempo.js';
import { Aplicacion, aplicarPaquete, leerPaquete } from './paquete.js';
import { MisPaquetes, CHOCA, ILEGIBLE } from './mis-paquetes.js';
import { conFormas, copia, empaquetar, fuenteConLoEnviado, iguales, instantanea, leerCambios, paqueteBaja } from './cambios.js';
import { almacenBorradores } from './cambios-almacen.js';
import { MisCambios } from './mis-cambios.js';
import { Editor, borradorAntiguo, borradorDe } from './editor.js';
import { SIN_ID, coordenadaComoTexto, elementoNuevo, fechaDe, idiomasDeFila, imagenesDe, ponerIds, tienePorTraducir } from './editor-datos.js';
import { colorDeFila } from './editor-formas.js';
import { geometriaDe, sustituyeDe, tiemposDe } from './formas.js';
import { kmDifusa } from './manchas.js';
import { Dibujo } from './dibujo.js';
import { elegirVersiones, verCambios } from './comparar.js';
import { exportarElementos, exportarIndice, exportarZona, compartirODescargar, descargar } from './exportar.js';
import { escribirZip } from './zip.js';
import { Visor } from './visor.js';
import { elegir } from './pregunta.js';
import { leerOcultos, guardarOcultos, soloVisibles } from './ocultos.js';
import { leerSoloSeleccion, ponerSoloSeleccion } from './solo-seleccion.js';
import { Descargas } from './descargas.js';
import { hablarCon } from './fallos.js';
import { zonaALaVista } from './horizonte.js';
import { Atajos, conTecla, encender as encenderAtajos, encendidos as atajosEncendidos } from './atajos.js';
import { Recorrido } from './recorrido.js';
import { Buscador } from './buscador.js';
import { anioCercano } from './busqueda.js';

export const VERSION = '0.23.0';

const CLAVE_VISTA = 'mapa-historico.vista';
const CLAVE_IDIOMA = 'mapa-historico.idioma'; // el elegido en los ajustes de este dispositivo
const CLAVE_IDIOMA_USADO = 'mapa-historico.idioma_usado'; // el último en el que se ha visto la app aquí: el de la pantalla de carga
const CLAVE_FRONTERAS = 'mapa-historico.fronteras'; // estilo de las fronteras elegido en este dispositivo
const CLAVE_PAISAJE = 'mapa-historico.paisaje'; // paisaje de fondo elegido en este dispositivo
const CLAVE_LEYENDA = 'mapa-historico.leyenda'; // la leyenda de los biomas, desplegada en este dispositivo ('si' o 'no')
const CLAVE_RELIEVE = 'mapa-historico.relieve'; // relieve sombreado en este dispositivo ('si' o 'no')
const CLAVE_TEXTURAS = 'mapa-historico.texturas'; // texturas de los biomas al acercarse ('si' o 'no')
const CLAVE_AVISO_FORMAS = 'mapa-historico.aviso_formas'; // cuándo sale el aviso de una forma (MODOS_AVISO, puntero.js)
const CLAVE_AHORRO = 'mapa-historico.ahorro'; // dibujar con menos resolución en este dispositivo ('si' o 'no')
const CLAVE_PENDIENTES = 'mapa-historico.pendientes'; // paquetes subidos cuyo informe aún no se ha visto
const CLAVE_ESCRITURA = 'mapa-historico.escritura'; // si el token de este dispositivo puede escribir: {repo, escribe}
const FRANJA_ZONA = 0.4; // al exportar una zona, la franja de alrededor: esta parte del ancho y del alto de la pantalla por cada lado
const VENTANA_ZONA = 300; // y sus años: la ventana del deslizador, como mucho estos a cada lado,
const MARGEN_ZONA = 50; // más un margen antes y después (la mitad de esa ventana, y al menos estos años)
const LARGO_TITULO = 90; // letras del título de un paquete en un aviso o en los ajustes
const $ = selector => document.querySelector(selector);

const fuenteApp = new HttpSource('./');

/** Estado compartido de la app. */
const app = {
  // Los datos, por capas: los del repositorio, con los paquetes de este dispositivo y con los cambios hechos en él.
  fuenteDatos: null, fuenteConPaquetes: null, fuente: null,
  modo: 'ejemplo', cfg: null, modelo: null, modeloCompleto: null, simbolos: null, paquetes: new MisPaquetes(), cambios: new MisCambios(), borradores: [],
  mapa: null, deslizador: null, paneles: null, ajustes: null, editor: null, vistaPrevia: null, ultimaComprobacion: null,
  formaPulsada: '', // la del último enlace a una forma que se ha pulsado, unos segundos (irAForma)
  descargas: null, // tener todo el mapa en el dispositivo (descargas.js)
  buscador: null, recorrido: null, atajos: null, // el buscador (buscador.js), los elementos que se han ido abriendo (recorrido.js) y los atajos de teclado (atajos.js)
  fronterasAntes: '', // el estilo de las fronteras antes de ocultarlas
  yaEnLosDatos: [], // paquetes de este dispositivo que se acaban de quitar porque los datos ya los tienen, por avisar
};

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
/** Mensaje breve en la parte de arriba. Con `accion`, añade un botón. Siempre se puede cerrar con su ✕. */
function avisar(texto, { error = false, duracion = 5000, accion = null } = {}) {
  const aviso = $('#aviso');
  aviso.innerHTML = '';
  aviso.append(Object.assign(document.createElement('span'), { className: 'aviso-texto', textContent: texto }));
  if (accion) {
    const boton = Object.assign(document.createElement('button'), { type: 'button', textContent: accion.texto });
    boton.addEventListener('click', accion.alPulsar);
    aviso.append(boton);
  }
  const cerrar = Object.assign(document.createElement('button'), { type: 'button', className: 'aviso-cerrar', title: app.cfg?.t('panel.cerrar') || '' });
  cerrar.setAttribute('aria-label', app.cfg?.t('panel.cerrar') || '×');
  cerrar.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  cerrar.addEventListener('click', () => { clearTimeout(temporizadorAviso); aviso.hidden = true; });
  aviso.append(cerrar);
  aviso.classList.toggle('error', error);
  aviso.hidden = false;
  clearTimeout(temporizadorAviso);
  if (duracion) temporizadorAviso = setTimeout(() => { aviso.hidden = true; }, duracion);
}

/** Texto comprensible para un error de la conexión con GitHub. */
/** Por qué ha fallado algo, para decirlo dentro de otra frase. Sin red, cada navegador lo dice a su manera y en inglés. */
const porQue = (error, cfg) => (error instanceof TypeError && /fetch|network|load failed/i.test(error.message) ? cfg.t('error.sin_red') : error.message);

function mensajeError(error, cfg) {
  if (error instanceof GitHubError) return cfg.t(`error.${error.tipo}`, { detalle: error.message });
  const motivo = porQue(error, cfg);
  return motivo === error.message ? cfg.t('error.otro', { detalle: motivo }) : motivo;
}

// ── Carga de datos ────────────────────────────────────────────────────────

/** El idioma elegido en este dispositivo o, si no se ha elegido, el de los ajustes o el del navegador. */
function ponerIdioma(cfg) {
  cfg.setIdioma(localStorage.getItem(CLAVE_IDIOMA) || cfg.ajuste('idioma.defecto', '') || navigator.language?.slice(0, 2));
  localStorage.setItem(CLAVE_IDIOMA_USADO, cfg.idioma);
}

async function cargarTodo() {
  const vista = app.vistaPrevia;
  await app.paquetes.abrir(claveFuente());
  if (!vista?.fuente) app.fuenteConPaquetes = await app.paquetes.poner(app.fuenteDatos);
  const datos = vista?.fuente || app.fuenteConPaquetes; // en la vista previa de un paquete, los datos con él aplicado
  // Los datos de ejemplo usan la configuración de la app; tus datos pueden traer la suya.
  const cfg = await cargarConfiguracion(app.modo === 'ejemplo' ? fuenteApp : datos, fuenteApp);
  ponerIdioma(cfg);
  hablarCon(cfg);
  // Los cambios de este dispositivo, por encima. Con los datos de verdad, los que ya están en ellos se quitan (y también
  // los paquetes); no los que están solo en un paquete de aquí, que se perderían al quitarlo.
  await app.cambios.abrir(claveFuente());
  app.fuente = await app.cambios.poner(datos, idiomasDe(cfg), vista?.cambio);
  if (!vista) {
    await app.cambios.asentar(id => !app.paquetes.elementos.has(id));
    app.yaEnLosDatos.push(...await app.paquetes.asentar());
  }
  app.borradores = await almacenBorradores.lista(claveFuente()).catch(() => []);
  const [completo, simbolos] = await Promise.all([cargarModelo(app.fuente, fuenteApp, cfg), crearSimbolos(cfg)]);
  return { cfg, modelo: soloVisibles(completo, leerOcultos(claveFuente())), modeloCompleto: completo, simbolos };
}

const idiomasDe = cfg => cfg.idiomas.map(i => i.codigo);
/** Un elemento (su instantánea, ver cambios.js) como se ve en este dispositivo, o null si no está. */
const elementoVisible = id => instantanea(new Aplicacion(app.fuente), id, idiomasDe(app.cfg));

/**
 * «Su área, solo al seleccionarlo», para el panel de un elemento: lo elegido
 * en este dispositivo o, si no se eligió nada, lo que dicen sus áreas en los
 * datos (`solo_seleccion`).
 */
function soloSeleccionDe(elemento) {
  const elegido = leerSoloSeleccion(claveFuente()).get(elemento.id);
  return elegido ?? elemento.geometrias.some(g => g.soloSeleccion);
}

/** Al marcarlo o desmarcarlo en el panel: se guarda en este dispositivo (o se olvida si es lo de los datos) y se aplica. */
function cambiarSoloSeleccion(id, valor) {
  const elemento = app.modelo.elementos.get(id);
  if (!elemento) return;
  const deDatos = elemento.geometrias.some(g => g.soloSeleccion);
  ponerSoloSeleccion(claveFuente(), id, valor === deDatos ? null : valor);
  app.mapa.setSoloSeleccion(leerSoloSeleccion(claveFuente()));
}

/** De qué datos son los ocultos y los cambios de este dispositivo: tu repositorio o los ejemplos. */
function claveFuente() {
  return app.modo === 'github' ? `github:${leerConexion().repo || ''}` : app.modo;
}

let recarga = null, siguienteRecarga = null; // la que está en marcha (o la última) y la que espera a que acabe

/**
 * Vuelve a leer configuración y contenido (tras sincronizar o cambiar de fuente) sin reiniciar la app. De una en una: si
 * se pide con otra en marcha, se hace otra al acabar esa (una sola, aunque se pida varias veces). Así, la que empezó
 * antes, con los datos de entonces, no puede ser la última en ponerlos.
 */
function recargarDatos() {
  siguienteRecarga ??= (async () => {
    await recarga?.catch(() => {}); // si ha fallado, ya lo sabe quien la pidió
    [recarga, siguienteRecarga] = [siguienteRecarga, null];
    await ponerDatos();
  })();
  return siguienteRecarga;
}

async function ponerDatos() {
  const { cfg, modelo, modeloCompleto, simbolos } = await cargarTodo();
  ponerIdioma(cfg); // otra vez: se puede haber cambiado mientras se leían
  Object.assign(app, { cfg, modelo, modeloCompleto, simbolos });
  app.mapa.cfg = cfg;
  app.mapa.soloSeleccion = leerSoloSeleccion(claveFuente());
  app.mapa.cargarDatos(modelo, simbolos, app.fuente);
  app.mapa.actualizarIdioma();
  app.deslizador.cfg = cfg;
  app.deslizador.setMarcas(marcasDeslizador());
  app.deslizador.refrescarTextos();
  app.paneles.setContexto(cfg, modelo, app.fuente);
  app.paneles.refrescar();
  app.buscador.olvidar();
  aplicarIdiomaDocumento();
  avisarDePaquetes();
}

/** Si un paquete de este dispositivo ha llegado a los datos y se ha quitado de aquí, lo dice. */
function avisarDePaquetes() {
  const [paquete] = app.yaEnLosDatos.splice(0);
  if (paquete) avisar(app.cfg.t('paquetes.en_los_datos', { titulo: tituloDePaquete(paquete) }), { duracion: 10000 });
}

function marcasDeslizador() {
  return [...app.modelo.elementos.values()].map(el => ({
    inicio: el.span.nInicio, fin: el.span.nFin, color: colorDeElemento(app.cfg, el),
  }));
}

function aplicarIdiomaDocumento() {
  const { cfg } = app;
  document.documentElement.lang = cfg.idioma;
  document.title = cfg.t('app.titulo');
  $('#titulo').textContent = cfg.t('app.titulo');
  $('#boton-ajustes').title = conTecla(cfg.t('ajustes.titulo'), 'ajustes');
  $('#boton-ajustes').setAttribute('aria-label', cfg.t('ajustes.titulo'));
  $('#boton-buscar').title = conTecla(cfg.t('buscar.titulo'), 'buscar');
  $('#boton-buscar').setAttribute('aria-label', cfg.t('buscar.titulo'));
  $('#modo-ejemplo').textContent = app.modo === 'ejemplo' ? cfg.t('ajustes.etiqueta_ejemplo') : '';
  $('#modo-ejemplo').hidden = app.modo !== 'ejemplo';
  if (app.vistaPrevia) mostrarBarraVistaPrevia();
}

// ── Vista previa de un paquete ────────────────────────────────────────────

/**
 * Muestra en el mapa un paquete (.zip) como si estuviera aplicado, sin
 * guardar nada. Se abre desde los ajustes o arrastrando el .zip sobre el mapa.
 * Si es una copia de los cambios de otro dispositivo, antes pregunta qué hacer
 * con ella.
 */
async function verPaquete(archivo) {
  const { cfg } = app;
  try {
    const leido = await leerPaquete(archivo);
    const cambios = leerCambios(leido.archivos);
    if (cambios && await recibirCambios(cambios) !== 'ver') return;
    // Encima de los paquetes de este dispositivo, menos los que este sustituye: otra versión suya, casi siempre.
    const sustituye = await app.paquetes.sustituidos(leido);
    const vista = await aplicarPaquete(leido, (await app.paquetes.capa(app.fuenteDatos, sustituye)).fuente);
    // Con algo de lo que añade ya en los datos, no se puede poner aquí: sería como volver a añadirlo.
    const yaEsta = await new Aplicacion(app.fuenteDatos).cuantasEstan(leido.altas) > 0;
    const [tienes, necesitas] = [cfg.ajusteNumero('esquema.version', 0), Number(leido.cabecera.esquema) || 0];
    if (app.modo === 'github' && necesitas > tienes) vista.problemas.unshift(cfg.t('vista.esquema', { tienes, necesitas }));
    // Un paquete nuevo sustituye al que se estuviera viendo.
    app.vistaPrevia = { ...vista, archivo, nombre: archivo.name, subido: '', sustituye, alDispositivo: !cambios && !yaEsta };
    await recargarDatos();
    mostrarBarraVistaPrevia();
    // Se enseña lo primero que trae el paquete, en el panel que cambia si lo hay.
    const primero = app.vistaPrevia.tocados.find(t => app.modelo.elementos.has(t.elemento));
    if (primero) abrirElemento(primero.elemento, { saltar: true, panel: primero.panel });
  } catch (error) {
    console.error(error);
    avisar(cfg.t('vista.error', { detalle: error.message }), { error: true, duracion: 10000 });
  }
}

/** «Ver en el mapa», en el editor: el elemento como va quedando, sin guardarlo. La barra ofrece volver al editor. */
async function verBorrador(borrador, ahora) {
  const { id, archivos, panel } = await conIds(borrador, ahora);
  const previo = app.cambios.deId(id);
  app.vistaPrevia = {
    borrador, cabecera: Object.fromEntries(Object.entries(ahora.fila).filter(([c]) => c.startsWith('titulo_')).map(([c, v]) => [c.replace('titulo', 'descripcion'), v])), problemas: [],
    cambio: { ...previo, id, base: previo ? previo.base : borrador.inicio, ahora, archivos: { ...previo?.archivos, ...archivos }, creado: previo?.creado ?? Date.now() },
  };
  await recargarDatos();
  mostrarBarraVistaPrevia();
  abrirElemento(id, { saltar: true, panel });
}

async function salirDeVistaPrevia() {
  if (!app.vistaPrevia) return;
  app.vistaPrevia = null;
  $('#vista-previa').hidden = true;
  await recargarDatos();
}

function mostrarBarraVistaPrevia() {
  const { cfg, vistaPrevia: v } = app;
  const barra = $('#vista-previa');
  barra.innerHTML = '';
  const nodo = (etiqueta, textContent, mas = {}) => Object.assign(document.createElement(etiqueta), { textContent, ...mas });
  const nota = (className, texto) => barra.append(nodo('span', texto, { className }));
  const acciones = nodo('div', '', { className: 'vista-acciones' });
  const boton = (texto, corto, alPulsar, mas = {}) => { // corto: en un móvil con un panel abierto (ver app.css)
    const b = nodo('button', texto, { type: 'button', ...mas });
    b.dataset.corto = corto;
    b.addEventListener('click', () => alPulsar(b));
    acciones.append(b);
  };
  const titulo = nodo('strong', cfg.t('vista.titulo', { descripcion: tituloDePaquete(v, false) }));
  titulo.addEventListener('click', () => titulo.classList.toggle('entero')); // uno largo se ve entero al pulsarlo
  const resumen = v.borrador ? cfg.t('vista.sin_guardar') : cfg.t('vista.resumen', { altas: v.cuenta.alta, cambios: v.cuenta.cambio, bajas: v.cuenta.baja });
  barra.append(titulo, nodo('span', resumen, { className: 'vista-resumen' }), acciones);
  boton(cfg.t('vista.salir'), cfg.t('vista.salir_corto'), salirDeVistaPrevia);
  if (v.borrador) boton(cfg.t('vista.volver_editor'), cfg.t('vista.volver_editor'), async () => { await salirDeVistaPrevia(); app.editor.abrir(v.borrador); }, { className: 'principal' });
  if (v.alDispositivo && !v.subido) boton(cfg.t('vista.anadir'), cfg.t('vista.anadir_corto'), anadirVistaPrevia, { title: cfg.t('vista.anadir_ayuda') });
  if (v.subido) nota('vista-subido', cfg.t('vista.subido'));
  // Con un token que puede escribir (o si aún no se sabe), el paquete se sube tal cual desde aquí.
  else if (app.modo === 'github' && leerEscritura() !== false && v.archivo) boton(cfg.t('vista.subir'), cfg.t('paquetes.subir_corto'), subirVistaPrevia, { className: 'principal' });
  if (v.sustituye?.length) nota('vista-nota', cfg.t('vista.sustituye', { titulos: v.sustituye.map(id => cfg.comillas(tituloDePaquete({ id, ...app.paquetes.estados.get(id) }))).join(', ') }));
  // Lo que cambia el paquete y también se ha cambiado aquí: se ve lo de aquí, y hay que saberlo.
  const chocan = v.borrador ? [] : [...app.cambios.estados].filter(([, e]) => e.choques.length).map(([id]) => cfg.comillas(tituloDe(id)));
  if (chocan.length) nota('vista-choques', cfg.t('vista.choques', { titulos: chocan.join(', ') }));
  if (v.problemas.length) {
    const detalles = document.createElement('details'), lista = document.createElement('ul');
    lista.append(...v.problemas.map(p => nodo('li', p)));
    detalles.append(nodo('summary', cfg.t('vista.problemas', { n: v.problemas.length })), lista);
    barra.append(detalles);
  }
  barra.hidden = false;
}

/** El título de un paquete: su descripción, en el idioma de la app si la trae, o el nombre del archivo. `corto`: para un aviso. */
function tituloDePaquete({ cabecera = {}, nombre, id }, corto = true) {
  const texto = app.cfg.comun(cabecera, 'descripcion') || nombre || id;
  return corto && texto.length > LARGO_TITULO ? `${texto.slice(0, LARGO_TITULO).replace(/\s+\S*$/, '')}…` : texto;
}

/**
 * «Subir al repositorio», en la barra de la vista previa. La vista previa
 * sigue hasta que la GitHub Action lo aplica: entonces la app sincroniza y sale
 * de ella (vigilarPendientes).
 */
async function subirVistaPrevia(boton) {
  const { vistaPrevia: v } = app;
  if (!v?.archivo || v.subido) return;
  boton.disabled = true;
  const nombre = await subirZip(v.archivo, v.nombre, tituloDePaquete(v), v.problemas.length);
  boton.disabled = false;
  if (nombre) v.subido = nombre;
  mostrarBarraVistaPrevia();
}

/**
 * Sube un .zip tal cual a paquetes/entrada/ (lo que harías en github.com), con
 * un nombre que no se haya usado, y se queda a la espera de la GitHub Action.
 * Devuelve el nombre, o null si no se ha podido (y ha dicho por qué) o si, con
 * `problemas`, se prefiere no subirlo.
 */
async function subirZip(archivo, nombreArchivo, titulo, problemas = 0) {
  const { cfg } = app;
  if (problemas && !window.confirm(cfg.t('vista.subir_con_problemas', { n: problemas }))) return null;
  try {
    const repo = repoDesdeConexion(leerConexion());
    const nombre = await nombreLibre(repo, nombreArchivo);
    await repo.subirArchivo(`paquetes/entrada/${nombre}`, archivo, titulo);
    guardarEscritura(true);
    guardarPendientes([...leerPendientes(), { nombre, titulo, subido: Date.now() }]);
    vigilarPendientes();
    return nombre;
  } catch (error) {
    const sinPermiso = error instanceof GitHubError && error.tipo === 'escritura';
    if (sinPermiso) guardarEscritura(false); // sin el botón: este token no puede
    avisar(sinPermiso ? cfg.t('error.escritura') : mensajeError(error, cfg), { error: true, duracion: 10000 });
    return null;
  }
}

// ── Los paquetes de este dispositivo ──────────────────────────────────────

/** «Añadir solo en este dispositivo», en la vista previa: el paquete se queda aquí, por encima de los datos, sin subirlo. */
async function anadirVistaPrevia(boton) {
  const { cfg, vistaPrevia: v } = app;
  boton.disabled = true;
  try {
    requestPersistence(); // hasta que se suba, no está en ningún otro sitio
    await app.paquetes.anadir(v.archivo, v.sustituye);
    await salirDeVistaPrevia();
    avisar(cfg.t('paquetes.anadido'), { duracion: 10000 });
  } catch (error) {
    console.error(error);
    boton.disabled = false;
    avisar(cfg.t('paquetes.sin_guardar', { detalle: error.message }), { error: true, duracion: 10000 });
  }
}

/** Sube al repositorio un paquete de este dispositivo. Se sigue viendo aquí; cuando la GitHub Action lo aplique, se quitará solo. */
async function subirMiPaquete(id) {
  const { cfg } = app, p = app.paquetes.deId(id), estado = app.paquetes.estados.get(id);
  if (!p || p.subido) return;
  const nombre = await subirZip(p.archivo, id, tituloDePaquete({ id, ...estado }), estado?.problemas.length);
  if (nombre) { await app.paquetes.anotarSubido(id, nombre); avisar(cfg.t('editor.subido'), { duracion: 10000 }); }
  abrirAjustes(true);
}

/** Quita un paquete de este dispositivo, con los cambios hechos aquí en los elementos que solo están en él. El aviso permite recuperarlo. */
async function quitarMiPaquete(id) {
  const { cfg } = app, p = app.paquetes.deId(id), titulo = tituloDePaquete({ id, ...app.paquetes.estados.get(id) });
  const copia = { ...p, archivo: new Blob([await p.archivo.arrayBuffer()], { type: p.archivo.type }) }; // el de antes se va con la fila
  const suyos = app.cambios.lista.filter(c => { const e = app.paquetes.elementos.get(c.id); return e?.nuevo && e.paquete === id; });
  await app.paquetes.quitar(id);
  for (const c of suyos) await app.cambios.quitar(c.id);
  await recargarDatos();
  abrirAjustes(true);
  avisar(cfg.t('cambios.quitado', { titulo }), {
    duracion: 12000,
    accion: { texto: cfg.t('cambios.recuperar'), alPulsar: async () => {
      $('#aviso').hidden = true;
      await app.paquetes.apuntar(copia);
      for (const c of suyos) await app.cambios.apuntar(c);
      await recargarDatos();
      abrirAjustes(true);
    } },
  });
}

/**
 * Un nombre para el paquete en paquetes/entrada/ que no esté ya en entrada,
 * aplicados ni rechazados (la GitHub Action mueve allí cada paquete con su
 * informe): el suyo o, si ya se usó, con -2, -3…
 */
async function nombreLibre(repo, nombre) {
  const usados = new Set((await Promise.all(['entrada', 'aplicados', 'rechazados'].map(c => repo.listarCarpeta(`paquetes/${c}`)))).flat());
  let base = nombre.replace(/\.zip$/i, '').replace(/[^\p{L}\p{N}._-]+/gu, '-') || 'paquete';
  // Con la fecha delante, como la pone la GitHub Action en el nombre del informe si falta (si no, la app no lo encontraría).
  if (!/^\d{4}-\d{2}-\d{2}/.test(base)) base = `${new Date().toISOString().slice(0, 10)}_${base}`;
  let candidato = `${base}.zip`;
  for (let n = 2; usados.has(candidato) || usados.has(candidato.replace(/\.zip$/, '.informe.md')); n++) candidato = `${base}-${n}.zip`;
  return candidato;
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
 * Abre el panel de un elemento (o su panel `panel`, si se da). Con `saltar`
 * (al seguir un enlace, o el primero de un paquete en vista previa): si el
 * elemento no se ve en el año actual, el deslizador va a su inicio, o al de la
 * fase pedida, y el mapa va a él con el zoom que le toca (Mapa.irAElemento).
 */
function abrirElemento(id, { saltar = false, panel: panelId = '' } = {}) {
  const el = app.modelo.elementos.get(id);
  if (!el) return;
  app.recorrido.abrir(id); // antes de mover nada: apunta cómo se deja el que está abierto
  const panel = el.paneles.find(p => p.id === panelId);
  if (saltar) ponerEnSuAnio(el, panel);
  app.paneles.abrir(id, app.deslizador.anio, panel?.id);
  app.mapa.seleccionar(id);
  // Por un enlace, con el zoom que le toca (sus áreas o su importancia); al pulsarlo en el mapa, solo si no se ve.
  if (saltar) app.mapa.irAElemento(el, huecoDelPanel(), app.deslizador.anio);
  else app.mapa.mostrarPunto(el.lon, el.lat, huecoDelPanel());
  apuntarLlegada();
}

/** Si un elemento (o esa página suya, si se da) no se ve en el año del deslizador, lo lleva a uno en que sí. */
function ponerEnSuAnio(el, panel) {
  const t = app.deslizador.anio;
  if (panel && el.paneles.length > 1 && (t < panel.inicio || t >= panel.fin)) {
    app.deslizador.irA(panel.inicio + Math.min(0.5, (panel.fin - panel.inicio) / 2));
  } else if (opacidadEn(t, el.span, app.deslizador.aniosPorPixel * 8) === 0) {
    app.deslizador.irA(el.span.nInicio + Math.min(0.5, (el.span.nFin - el.span.nInicio) / 4));
  }
}

/**
 * Lo que se ve ahora, para poder volver a ello: el año, el mapa y, del panel
 * abierto, qué página es y por dónde se va leyendo.
 */
function loDeAhora() {
  const { elemento, panel } = app.paneles;
  return {
    id: elemento?.id ?? null, pagina: panel?.id, lectura: $('#panel').scrollTop, anio: app.deslizador.anio,
    vista: { ...app.mapa.vista, inclinacion: app.mapa.map.getPitch() },
  };
}

/** Para el recorrido: cómo está el elemento de un paso, si es el que está abierto, y si se le ve (con el mapa aún de camino, no). */
function comoEsta(paso) {
  const { elemento } = app.paneles, { anio, aniosPorPixel } = app.deslizador;
  if (elemento?.id !== paso.id) return null;
  const aLaVista = !app.mapa.map.isMoving() && opacidadEn(anio, elemento.span, aniosPorPixel * 8) > 0 && app.mapa.aLaVista(elemento, huecoDelPanel(), anio);
  return { ...loDeAhora(), aLaVista };
}

/** Cuando el mapa llegue adonde va (ya, si no se mueve), el recorrido apunta cómo se ve el elemento que se acaba de abrir. */
function apuntarLlegada() {
  const { paso } = app.recorrido;
  const apuntar = () => { if (app.recorrido.paso === paso) app.recorrido.apuntar(true); };
  if (app.mapa.map.isMoving()) app.mapa.map.once('moveend', apuntar); else apuntar();
}

/**
 * Vuelve a algo que se guardó con loDeAhora. A un elemento que no llegó a vérsele
 * (se pasó a otro con el mapa aún de camino), como si se llegase por un enlace.
 */
async function volverA({ id, pagina, lectura = 0, anio, vista }) {
  const el = id && app.modelo.elementos.get(id);
  if (anio !== undefined) app.deslizador.irA(anio);
  else if (el) ponerEnSuAnio(el, el.paneles.find(p => p.id === pagina));
  if (!el) {
    if (app.paneles.abierto) app.paneles.cerrar();
    if (vista) app.mapa.irAVista(vista);
    return;
  }
  const listo = app.paneles.abrir(id, app.deslizador.anio, pagina);
  app.mapa.seleccionar(id);
  if (vista) app.mapa.irAVista(vista);
  else app.mapa.irAElemento(el, huecoDelPanel(), app.deslizador.anio);
  await listo;
  if (app.paneles.elemento?.id === id) $('#panel').scrollTop = lectura;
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
  app.formaPulsada = id;
  senalarForma('');
  app.mapa.mostrarForma(id, huecoDelPanel());
  clearTimeout(app.temporizadorForma);
  // Dura un momento aunque el ratón se vaya; después, solo si sigue sobre un enlace. Con el dedo no hay «encima».
  const bajoElRaton = () => (window.matchMedia('(hover: hover)').matches ? $('#panel [data-forma]:hover')?.dataset.forma : '') || '';
  app.temporizadorForma = setTimeout(() => { app.formaPulsada = ''; senalarForma(bajoElRaton()); }, 4000);
}

/** Señala en el mapa la forma del enlace por el que pasa el ratón ('' al salir) o, si no es ninguno, la del que se acaba de pulsar. */
function senalarForma(id) { app.mapa.resaltarForma(id || app.formaPulsada); }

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
    const boton = Object.assign(document.createElement('button'), { type: 'button', className: 'aviso-abrir', textContent: cfg.t('mapa.abrir') });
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
  localStorage.setItem(CLAVE_IDIOMA, codigo);
  ponerIdioma(app.cfg);
  aplicarIdiomaDocumento();
  app.mapa.actualizarIdioma();
  app.deslizador.refrescarTextos();
  app.paneles.refrescar();
  abrirAjustes(true);
}

// ── Buscar ────────────────────────────────────────────────────────────────

/**
 * Va a lo que se ha elegido en el buscador: el mapa se mueve hasta ello y, si no
 * existe en el año que se ve, el deslizador va al más cercano en que sí. Un
 * elemento abre su panel; lo demás se señala un momento. Un aviso permite volver
 * adonde se estaba.
 */
async function irAlHallado(cosa) {
  const antes = loDeAhora(), { cfg, modelo, mapa, deslizador } = app;
  const nombre = cosa.nombres ? cfg.ordenIdiomas.map(i => cosa.nombres[i]).find(Boolean) || Object.values(cosa.nombres)[0] : '';
  if (cosa.que === 'anio') deslizador.irA(astro(cosa.anio) + 0.5);
  else if (cosa.que === 'elemento') abrirElemento(cosa.id, { saltar: true });
  else if (cosa.que === 'forma') {
    const { elemento } = modelo.formas.get(cosa.id);
    abrirElemento(elemento.id);
    irAForma(cosa.id);
    apuntarLlegada();
  } else {
    if (window.innerWidth <= 700 && app.paneles.abierto) app.paneles.cerrar(); // en el móvil, el panel taparía lo que se busca
    const lugar = cosa.que === 'lugar' && modelo.lugares.get(cosa.id);
    const { anio = anioCercano(cosa.periodos, deslizador.anio), ...sitio } = lugar ? { punto: [lugar.lon, lugar.lat], zoom: 7 - lugar.importancia / 2 }
      : cosa.que === 'geografia' ? { geometria: modelo.geografia.find(g => g.id === cosa.id)?.feature.geometry } : await mapa.cliente.sitio(cosa.clave, deslizador.anio);
    if (!sitio.geometria && !sitio.punto) { avisar(cfg.t('buscar.sin_sitio', { nombre })); return; }
    if (anio !== deslizador.anio) deslizador.irA(anio);
    mapa.irAHallado(sitio.geometria?.type === 'Point' ? { punto: sitio.geometria.coordinates, zoom: 9 } : sitio, huecoDelPanel(), cosa.que === 'base' && !['rio', 'lago'].includes(cosa.clase));
  }
  const cuando = deslizador.anio === antes.anio ? '' : formatearDecimal(deslizador.anio, 'y', cfg);
  avisar([nombre, cuando].filter(Boolean).join(' · '), { duracion: 10000, accion: { texto: cfg.t('buscar.volver'), alPulsar: () => { $('#aviso').hidden = true; mapa.hallado.quitar(); volverA(antes); } } });
}

// ── Editar elementos ──────────────────────────────────────────────────────

/**
 * Abre el editor con un elemento nuevo (en `lugar`, si se da) o con el
 * elemento `id`, para cambiarlo. Si se había dejado a medias, sigue donde
 * estaba.
 */
async function abrirEditor({ lugar = null, id = null } = {}) {
  if (app.vistaPrevia) await salirDeVistaPrevia(); // se edita sobre los datos de verdad
  app.mapa.quitarAviso();
  // Si también ha cambiado en los datos, primero hay que elegir con qué se sigue.
  if (id && app.cambios.estados.get(id)?.choques.length && !await decidirChoques(id)) return;
  const { cfg } = app;
  const aMedias = await almacenBorradores.leer(claveFuente(), id || SIN_ID).catch(() => null);
  if (aMedias) {
    // Los de antes de la 0.19 no llevan las formas del elemento: las que hay.
    if (!aMedias.ahora.formas) {
      const formas = (id && (await elementoVisible(id))?.formas) || [];
      for (const cual of ['inicio', 'partida', 'ahora']) aMedias[cual] = copia(conFormas(aMedias[cual], formas));
    }
    if (lugar) Object.assign(aMedias.ahora.fila, { lat: coordenadaComoTexto(lugar.lat, app.mapa.map.getZoom()), lon: coordenadaComoTexto(lugar.lng, app.mapa.map.getZoom()) });
    app.editor.abrir(aMedias);
    return;
  }
  if (!id) {
    const centro = app.mapa.map.getCenter();
    const categoria = [...cfg.categorias.values()].find(c => !c.tipo || c.tipo === 'todos' || c.tipo === 'evento')?.id || '';
    app.editor.abrir(borradorDe({ ahora: elementoNuevo({ idioma: cfg.idioma, categoria, lugar: lugar || centro.wrap(), zoom: app.mapa.map.getZoom() }), idioma: cfg.idioma }));
    return;
  }
  const inicio = await elementoVisible(id).catch(error => {
    // Con los datos de ejemplo, que no se descargan enteros, sin conexión puede faltar algún texto.
    console.warn('Editor', error);
    avisar(cfg.t('error.otro', { detalle: error.message }), { error: true });
  });
  if (!inicio) return;
  // En el idioma en que se está leyendo (si está en él) y en la página que se está leyendo.
  const suyos = idiomasDeFila(inicio.fila, idiomasDe(cfg));
  const panel = app.paneles.elemento?.id === id ? app.paneles.panel?.id : null;
  app.editor.abrir(borradorDe({ inicio, idioma: suyos.includes(cfg.idioma) ? cfg.idioma : inicio.fila.idioma_origen || suyos[0], panel }));
}

/** Pone sus ids a lo que se ha añadido en el editor. Devuelve la del elemento, sus imágenes nuevas y la página que se editaba. */
async function conIds(borrador, ahora) {
  const datos = new Aplicacion(app.fuente), existentes = new Set((await datos.cargarTabla('elementos')).filas.map(f => f.id));
  const formas = new Set((await datos.cargarFeatures('geometrias')).map(f => f.properties?.id));
  const pagina = borrador.ahora.paneles.findIndex(p => p.panel_id === borrador.panel);
  const rutas = ponerIds(ahora, { existentes, formas, idiomas: [borrador.idioma, ...idiomasDe(app.cfg)] });
  const archivos = Object.fromEntries(Object.entries(borrador.archivos).map(([ruta, blob]) => [rutas.get(ruta) || ruta, blob]));
  return { id: ahora.fila.id, archivos, panel: ahora.paneles[pagina]?.panel_id };
}

/** Lo que hace el editor al guardar: siempre en este dispositivo y, si se ha pedido, además lo sube. */
async function guardarDelEditor(borrador, ahora, { subir }) {
  const { cfg } = app;
  const { id, archivos, panel } = await conIds(borrador, ahora);
  requestPersistence(); // hasta que se suban, estos cambios no están en ningún otro sitio
  const hecho = await app.cambios.guardar({ inicio: borrador.inicio, ahora, archivos, visible: borrador.inicio ? await elementoVisible(id) : null, decidir: preguntarChoques });
  if (!hecho) return false;
  await olvidarBorrador(borrador); // ya: subirlo puede tardar, y si la app se cierra entre tanto volvería a salir como algo a medias
  await recargarDatos();
  if (app.modelo.elementos.has(id)) abrirElemento(id, { saltar: !borrador.inicio, panel });
  if (subir) await subirCambios([id]);
  else avisar(cfg.t('cambios.guardado'), { duracion: 8000 });
  return true;
}

/** Los títulos de los otros elementos en cuyos textos sale una imagen. */
async function usosDeImagen(archivo, salvo) {
  const usan = [];
  for (const el of app.modeloCompleto.elementos.values()) {
    if (el.id === salvo) continue;
    const textos = await Promise.all(el.paneles.flatMap(p => idiomasDe(app.cfg).map(i => app.fuente.text(`contenido/textos/${el.id}/${p.id}.${i}.md`).catch(() => null))));
    if (textos.some(t => t && imagenesDe(t).includes(archivo))) usan.push(app.cfg.campo(el.fila, 'titulo') || el.id);
  }
  return usan;
}

/** Qué elementos tienen algo a medias en el editor: lo dicen su panel y los ajustes. */
function apuntarBorrador(borrador, hay = true) {
  const habia = app.borradores.some(b => b.id === borrador.id);
  app.borradores = [...app.borradores.filter(b => b.id !== borrador.id), ...(hay ? [borrador] : [])];
  if (habia !== hay) app.paneles.refrescarBotones();
}

/** Lo que había a medias en el editor ya no hace falta: se ha guardado o se ha descartado. */
function olvidarBorrador(borrador) {
  apuntarBorrador(borrador, false);
  return almacenBorradores.quitar(claveFuente(), borrador.id).catch(error => console.warn(error));
}

/** Cerrar el editor con algo a medias no lo pierde: se dice una vez, con un botón para seguir. */
function avisarBorrador(borrador) {
  avisar(app.cfg.t('editor.a_medias'), { duracion: 7000, accion: { texto: app.cfg.t('editor.seguir'), alPulsar: () => { $('#aviso').hidden = true; app.editor.abrir(borrador); } } });
}

// ── Los cambios de este dispositivo ───────────────────────────────────────

const contextoCambios = () => ({ cfg: app.cfg, modelo: app.modeloCompleto });
const tituloDe = id => { const el = app.modeloCompleto.elementos.get(id); return el ? app.cfg.campo(el.fila, 'titulo') || id : id; };

/** Pregunta con qué se queda uno cuando un elemento ha cambiado aquí y también en los datos (o en otro dispositivo). */
const preguntarChoques = (choques, instantaneas) =>
  elegirVersiones({ titulo: app.cfg.campo(instantaneas.find(Boolean).fila, 'titulo'), choques, instantaneas, contexto: contextoCambios() });

async function decidirChoques(id) {
  const elegido = await preguntarChoques(app.cambios.estados.get(id).choques, [app.cambios.deId(id).ahora, app.cambios.estados.get(id).datos]);
  if (!elegido) return false;
  await app.cambios.decidir(id, elegido);
  await recargarDatos();
  abrirAjustes(true);
  return true;
}

/** Cómo está un elemento en este dispositivo respecto a los datos, para su panel y los ajustes: '' si no ha cambiado aquí. */
function estadoDeCambio(id) {
  const cambio = app.cambios.deId(id);
  if (!cambio || app.vistaPrevia) return '';
  if (app.cambios.estados.get(id)?.choques.length) return 'choque';
  if (cambio.enviado && iguales(cambio.enviado.ahora, cambio.ahora)) return 'enviado'; // si se ha vuelto a cambiar, no
  return cambio.base ? 'cambiado' : 'nuevo';
}

/** Al pulsar esa marca en el panel (o en los ajustes): qué has cambiado, y qué hacer con ello. */
async function abrirCambio(id) {
  const { cfg } = app;
  const estado = estadoDeCambio(id);
  if (!estado) return;
  if (estado === 'choque') { await decidirChoques(id); return; }
  const { datos, resultado } = app.cambios.estados.get(id);
  verCambios({
    titulo: tituloDe(id), antes: datos, ahora: resultado, contexto: contextoCambios(),
    // Lo que ya se ha subido llegará a los datos: aquí ya no hay nada que hacer con ello.
    acciones: estado === 'enviado' ? [] : [
      { texto: cfg.t(datos ? 'cambios.deshacer' : 'cambios.quitar'), peligro: true, accion: () => deshacerCambio(id) },
      ...(puedeSubir() !== false ? [{ texto: cfg.t('guardar.subir'), accion: () => subirCambios([id]) }] : []),
    ],
  });
}

/** Olvida lo cambiado aquí en un elemento: vuelve a verse como está en los datos. El aviso permite recuperarlo. */
async function deshacerCambio(id) {
  const { cfg } = app;
  const cambio = app.cambios.deId(id);
  const titulo = tituloDe(id);
  await app.cambios.quitar(id);
  await recargarDatos();
  abrirAjustes(true);
  avisar(cfg.t(cambio.base ? 'cambios.deshecho' : 'cambios.quitado', { titulo }), {
    duracion: 12000,
    accion: { texto: cfg.t('cambios.recuperar'), alPulsar: async () => { $('#aviso').hidden = true; await app.cambios.apuntar(cambio); await recargarDatos(); abrirAjustes(true); } },
  });
}

/** La descripción de un paquete con cambios hechos en la app, en un idioma. */
const descripcionDeCambios = (titulos, idioma) => app.cfg.t('cambios.paquete', { titulos: titulos.join(', ') }, idioma);

/** Si desde aquí se puede subir al repositorio: sí, no, o null si aún no se sabe (se intenta). */
const puedeSubir = () => (app.modo === 'github' ? leerEscritura() : false);

/**
 * El paquete de este dispositivo que hay que subir antes que el cambio de un elemento, o null: por él mismo o por uno
 * nuevo con el que se relaciona, que iría con él (ver empaquetar).
 */
function paqueteDelQueDepende(id, vistos = new Set()) {
  if (vistos.has(id)) return null;
  vistos.add(id);
  const cambio = app.cambios.deId(id), suyo = app.paquetes.delQueDepende(cambio || { id });
  if (suyo) return suyo;
  const nuevos = (cambio?.ahora.relaciones || []).flatMap(r => [r.origen, r.destino]).filter(otro => { const c = app.cambios.deId(otro); return c && !c.base && !c.enviado; });
  return nuevos.map(otro => paqueteDelQueDepende(otro, vistos)).find(Boolean) || null;
}

/**
 * Sube los cambios de esos elementos (todos, sin decir cuáles) en un paquete.
 * Siguen viéndose como cambios de este dispositivo hasta que la GitHub Action
 * los aplica y se sincroniza. Si algo falla, no se pierde nada: se quedan aquí.
 * Los de elementos que vienen en un paquete de este dispositivo esperan a que
 * se suba el paquete: en el repositorio aún no hay nada que cambiar.
 */
async function subirCambios(ids = null) {
  const { cfg } = app;
  const elegidos = ids || app.cambios.lista.map(c => c.id);
  const [espera] = elegidos.filter(id => paqueteDelQueDepende(id));
  ids = elegidos.filter(id => !paqueteDelQueDepende(id));
  const avisarDeLosQueEsperan = () => {
    const id = paqueteDelQueDepende(espera), paquete = { id, ...app.paquetes.estados.get(id) };
    avisar(cfg.t('paquetes.antes', { titulo: tituloDe(espera), paquete: tituloDePaquete(paquete) }), {
      duracion: 0, accion: app.paquetes.deId(id).subido ? null : { texto: cfg.t('paquetes.subir'), alPulsar: () => { $('#aviso').hidden = true; subirMiPaquete(id); } },
    });
  };
  if (espera && !ids.length) { avisarDeLosQueEsperan(); return; }
  for (const id of ids) {
    if (app.cambios.estados.get(id)?.choques.length && !await decidirChoques(id)) return;
  }
  const opciones = { ids, idiomas: idiomasDe(cfg), idioma: cfg.idioma, descripcion: descripcionDeCambios };
  try {
    const paquete = await empaquetar(app.fuenteDatos, app.cambios.lista, opciones);
    if (!paquete) { avisar(cfg.t('cambios.ya_subidos'), { duracion: 8000 }); return; }
    if (Number(paquete.esquema) > cfg.ajusteNumero('esquema.version', 0)) {
      avisar(cfg.t('cambios.esquema', { tienes: cfg.ajuste('esquema.version'), necesitas: paquete.esquema }), { error: true, duracion: 0 });
      return;
    }
    await subirPaquete(paquete, { titulo: paquete.ids.map(tituloDe).join(', '), cambios: paquete.ids });
    await app.cambios.anotarEnviados(paquete.nombre, paquete.quedan);
    if (espera) avisarDeLosQueEsperan(); else avisar(cfg.t('editor.subido'), { duracion: 10000 });
  } catch (error) {
    console.error(error);
    avisar(cfg.t('cambios.sin_subir', { motivo: error.message }), { error: true, duracion: 0 });
  }
  app.paneles.refrescar();
  abrirAjustes(true);
}

/** Descarga (o comparte, ver exportar.js) todos los cambios en un archivo: una copia, o para subirlos desde otro dispositivo. */
async function descargarCambios() {
  const { cfg } = app;
  try {
    const paquete = await empaquetar(app.fuenteConPaquetes, app.cambios.lista, {
      idiomas: idiomasDe(cfg), idioma: cfg.idioma, descripcion: descripcionDeCambios, conCambios: { app: VERSION, fuente: claveFuente() },
    });
    if (!paquete) { avisar(cfg.t('cambios.ya_subidos')); return; }
    const resultado = await compartirODescargar(paquete.nombre, await escribirZip(paquete.archivos), cfg.t('cambios.copia_titulo'));
    if (resultado === 'cancelado') return;
    await app.cambios.anotarExportados(paquete.ids);
    avisar(cfg.t('cambios.copia_hecha'), { duracion: 12000 });
  } catch (error) {
    console.error(error);
    avisar(cfg.t('exportar.error', { detalle: porQue(error, cfg) }), { error: true, duracion: 10000 });
  }
}

/**
 * Se ha abierto una copia de los cambios de otro dispositivo: se guardan aquí,
 * se suben al repositorio o solo se ven. Devuelve 'ver' en este último caso.
 */
async function recibirCambios(cambios) {
  const { cfg } = app;
  const titulos = cambios.map(c => cfg.comillas(cfg.campo(c.ahora.fila, 'titulo') || c.id)).join(', ');
  const eleccion = await elegir({
    titulo: cfg.t('cambios.recibir', { n: cambios.length }), texto: titulos,
    opciones: [
      ...(puedeSubir() !== false ? [{ id: 'subir', texto: cfg.t('guardar.subir'), ayuda: cfg.t('guardar.subir_ayuda') }] : []),
      { id: 'aqui', texto: cfg.t('guardar.aqui'), ayuda: cfg.t('cambios.recibir_aqui') },
      { id: 'ver', texto: cfg.t('cambios.recibir_ver'), ayuda: cfg.t('cambios.recibir_ver_ayuda') },
    ],
    cancelar: cfg.t('editor.cancelar'),
  });
  if (!eleccion || eleccion === 'ver') return eleccion;
  if (app.vistaPrevia) await salirDeVistaPrevia();
  requestPersistence();
  const puestos = await app.cambios.anadir(cambios, elementoVisible, preguntarChoques);
  await recargarDatos();
  const primero = puestos.find(id => app.modelo.elementos.has(id));
  if (primero) abrirElemento(primero, { saltar: true });
  if (eleccion === 'subir') await subirCambios(puestos);
  else avisar(cfg.t('cambios.recibidos', { n: puestos.length }), { duracion: 8000 });
  return eleccion;
}

/** Lo que sale al pulsar con el botón derecho (o mantener pulsado) en el mapa. */
function menuDelMapa(lngLat) {
  if (!app.cfg) return null;
  const boton = Object.assign(document.createElement('button'), { type: 'button', textContent: app.cfg.t('mapa.anadir_aqui') });
  boton.addEventListener('click', () => abrirEditor({ lugar: { lng: ((lngLat.lng + 540) % 360) - 180, lat: lngLat.lat } }));
  const zona = Object.assign(document.createElement('button'), { type: 'button', textContent: app.cfg.t('mapa.exportar_zona') });
  zona.addEventListener('click', exportarZonaDelMapa);
  const caja = document.createElement('div');
  caja.className = 'menu-mapa';
  caja.append(boton, zona);
  return caja;
}

/**
 * «Exportar esta zona para Claude»: lo que se ve en pantalla, con una franja
 * alrededor, en los años de la ventana del deslizador (como mucho VENTANA_ZONA
 * a cada lado) y un margen antes y después: para que lo redibujado empalme con
 * lo de alrededor, en el espacio y en el tiempo.
 */
async function exportarZonaDelMapa() {
  const { cfg } = app;
  app.mapa.quitarAviso();
  const [oeste, sur, este, norte] = zonaALaVista(app.mapa.map);
  const zona = [Math.max(-180, oeste), Math.max(-85, sur), Math.min(180, este), Math.min(85, norte)];
  const [dx, dy] = [(zona[2] - zona[0]) * FRANJA_ZONA, (zona[3] - zona[1]) * FRANJA_ZONA];
  const franja = [Math.max(-180, zona[0] - dx), Math.max(-85, zona[1] - dy), Math.min(180, zona[2] + dx), Math.min(85, zona[3] + dy)];
  const anio = app.deslizador.anio;
  const medio = Math.min(app.deslizador.ventana, VENTANA_ZONA);
  const margen = Math.max(MARGEN_ZONA, Math.round(medio / 2));
  avisar(cfg.t('zona.exportando'), { duracion: 0 });
  try {
    const { nombre, blob } = await exportarZona({
      fronteras: app.mapa.fronteras, costas: app.mapa.costas, nombres: app.modelo?.nombres, relieve: app.mapa.relievePropio, zona, franja, desde: anio - medio, hasta: anio + medio, margen, anio,
      fuente: app.fuente, cfg, version: VERSION, base: new URL('./', location.href).href,
    });
    const resultado = await compartirODescargar(nombre, blob, cfg.t('zona.titulo'));
    const fecha = t => ({ anio: historico(Math.floor(t)), mes: null, dia: null, precision: '', aprox: false });
    if (resultado === 'cancelado') $('#aviso').hidden = true;
    else avisar(cfg.t('zona.hecho', { anios: formatearRango(fecha(anio - medio), fecha(anio + medio), cfg) }), { duracion: 12000 });
  } catch (error) {
    console.error(error);
    avisar(mensajeError(error, cfg), { error: true, duracion: 10000 });
  }
}

/** Un elemento que se dejó a medias en el editor de antes de la 0.18, que lo guardaba de otra forma: pasa a este. */
async function traerBorradorAntiguo() {
  const antiguo = localStorage.getItem('mapa-historico.borrador');
  if (!antiguo) return;
  try {
    const borrador = await borradorAntiguo(JSON.parse(antiguo), elementoVisible);
    if (borrador) { await almacenBorradores.guardar(claveFuente(), borrador); apuntarBorrador(borrador); }
    localStorage.removeItem('mapa-historico.borrador');
  } catch (error) {
    console.warn('No se puede leer el borrador de una versión anterior', error);
  }
}

// ── Las formas del mapa, desde el editor ──────────────────────────────────

/** Desde cuándo y hasta cuándo (años decimales) según dos columnas de una fila; vacías o sin entender, siempre. */
function aniosDe(fila, [desde, hasta] = ['desde', 'hasta']) {
  const limite = (columna, k) => { const fecha = fechaDe(fila, columna); return fecha && !(fecha instanceof Error) ? periodo(fecha)[k] : [-Infinity, Infinity][k]; };
  return [limite(desde, 0), limite(hasta, 1)];
}

/** Lleva el deslizador a un año en que se ve una forma de un elemento (su fila, ver formas.js), si no está en uno. */
function irASusAnios(forma, fila) {
  const suyos = [aniosDe(forma), aniosDe(fila, ['inicio', fila.fin ? 'fin' : 'inicio'])], [desde, hasta] = [Math.max(...suyos.map(a => a[0])), Math.min(...suyos.map(a => a[1]))];
  const t = app.deslizador.anio, dentro = Math.min(0.5, (hasta - desde) / 2);
  if (t < desde) app.deslizador.irA(desde + dentro); else if (t >= hasta && desde < hasta) app.deslizador.irA(hasta - dentro);
}

/**
 * «Dibujar», en el editor: una forma del borrador, en el mapa (dibujo.js), con las demás suyas a la vista. Devuelve cómo
 * queda, o null si se cancela.
 */
function dibujarForma(borrador, forma, clase, { extremos, alPaso }) {
  const { cfg, mapa } = app, { fila, formas } = borrador.ahora, geometria = geometriaDe(forma);
  irASusAnios(forma, fila);
  $('#aviso').hidden = true;
  const dibujo = new Dibujo({
    mapa, cfg, clase, elemento: borrador.id, geometria, tiempos: tiemposDe(forma), sustituye: sustituyeDe(forma), extremos, alPaso,
    titulo: forma[`etiqueta_${borrador.idioma}`] || cfg.campo(forma, 'etiqueta') || fila[`titulo_${borrador.idioma}`] || cfg.campo(fila, 'titulo') || cfg.t('editor.nuevo'),
    color: colorDeFila(cfg, borrador.ahora, forma), km: clase !== 'area' ? 0 : geometria ? kmDifusa(forma.difusa) : null, mar: forma.mar === 'si',
    otras: formas.filter(f => f !== forma && f.geometria).map(f => { const [desde, hasta] = aniosDe(f); return { geometria: geometriaDe(f), color: colorDeFila(cfg, borrador.ahora, f), desde, hasta }; }),
  });
  const hecho = dibujo.abrir();
  // Encuadrada en el hueco que dejan la barra de herramientas y el deslizador.
  const hueco = { top: Math.max(0, dibujo.barra.nodo.getBoundingClientRect().bottom - 50), bottom: $('#deslizador').offsetHeight + 12 };
  if (geometria) mapa.encuadrar(geometria, hueco, true);
  else if (fila.lat && fila.lon) mapa.mostrarPunto(Number(fila.lon), Number(fila.lat), hueco);
  return hecho;
}

/** Un estado del mapa político, tocándolo, para que no se dibuje mientras se ve una forma: null si ahí no hay, undefined si se cancela. */
async function elegirEstado(borrador, forma) {
  irASusAnios(forma, borrador.ahora.fila);
  const lugar = await elegirLugar('formas.sustituye_aviso');
  return lugar ? app.mapa.cliente?.estadoEn([((lugar.lng + 540) % 360) - 180, lugar.lat], app.mapa.anio) ?? null : undefined;
}

/** Mientras el editor espera un lugar: un aviso arriba, con un botón para cancelar. */
function elegirLugar(clave = 'editor.lugar_aviso') {
  const promesa = app.mapa.elegirLugar();
  avisar(app.cfg.t(clave), { duracion: 0, accion: { texto: app.cfg.t('editor.cancelar'), alPulsar: () => app.mapa.cancelarElegir() } });
  return promesa.finally(() => { $('#aviso').hidden = true; });
}

/**
 * Sube un paquete a paquetes/entrada/ y apunta que hay que esperar a la GitHub
 * Action. Lanza un Error con un mensaje para enseñar si falla.
 * @param {object} espera  qué es: {titulo, baja: true, id} si borra un elemento; {titulo, cambios: ids} si son cambios
 */
async function subirPaquete(paquete, espera) {
  const { cfg } = app;
  const blob = await escribirZip(paquete.archivos);
  try {
    await repoDesdeConexion(leerConexion()).subirArchivo(`paquetes/entrada/${paquete.nombre}`, blob, paquete.descripcion);
    guardarEscritura(true);
  } catch (error) {
    if (error instanceof GitHubError && error.tipo === 'escritura') {
      guardarEscritura(false);
      throw new Error(cfg.t('error.escritura'));
    }
    throw new Error(mensajeError(error, cfg));
  }
  guardarPendientes([...leerPendientes(), { nombre: paquete.nombre, ...espera, subido: Date.now() }]);
  vigilarPendientes();
}

/** Descarga un paquete, para subirlo a mano en github.com. */
async function descargarPaquete(paquete) {
  descargar(paquete.nombre, await escribirZip(paquete.archivos));
  avisar(app.cfg.t('editor.descargado'), { duracion: 12000 });
}

/**
 * «Borrar» en el panel de un elemento de tus datos: pregunta qué hacer, con
 * las salidas que permite el token de este dispositivo. Con uno que puede
 * escribir (o si aún no se sabe), borrarlo del repositorio (sube el paquete que
 * lo borra con todo lo suyo) u ocultarlo aquí. Con uno de solo lectura,
 * ocultarlo aquí, descargar ese paquete para subirlo en github.com o exportar
 * el índice para que lo haga Claude. Uno nuevo que aún no se ha subido solo
 * está en este dispositivo: se quita y ya está.
 */
async function borrarElemento(id) {
  // Del modelo completo: el borrado en el repositorio necesita sus relaciones con los ocultos también.
  const elemento = app.modeloCompleto.elementos.get(id);
  if (!elemento) return;
  const { cfg } = app;
  if (estadoDeCambio(id) === 'nuevo') { await deshacerCambio(id); return; }
  const titulo = cfg.campo(elemento.fila, 'titulo') || id;
  // Ya se pidió (y la Action aún no lo ha aplicado): un segundo paquete se rechazaría porque el elemento ya no existiría.
  if (leerPendientes().some(p => p.baja && p.id === id)) {
    avisar(cfg.t('borrar.ya_pedido', { titulo }), { duracion: 8000 });
    return;
  }
  const otros = new Set(elemento.relaciones.map(r => r.otro)).size;
  const soloLee = leerEscritura() === false;
  const ocultar = { id: 'ocultar', texto: cfg.t('borrar.ocultar'), ayuda: cfg.t('borrar.ocultar_ayuda') };
  // El que solo está en un paquete de este dispositivo no se puede borrar del repositorio, donde aún no está.
  const dePaquete = app.paquetes.elementos.get(id)?.nuevo && app.paquetes.elementos.get(id).paquete;
  const opciones = dePaquete ? [ocultar] : soloLee
    ? [ocultar,
      { id: 'descargar', texto: cfg.t('borrar.descargar_paquete'), ayuda: cfg.t('borrar.descargar_ayuda') },
      { id: 'indice', texto: cfg.t('borrar.indice'), ayuda: cfg.t('borrar.indice_ayuda') }]
    : [{ id: 'borrar', texto: cfg.t('borrar.repositorio'), ayuda: cfg.t('borrar.repositorio_ayuda'), peligro: true }, ocultar];
  const contenido = cfg.t('borrar.contenido', { paneles: elemento.paneles.length, formas: elemento.geometrias.length, relaciones: otros });
  const eleccion = await elegir({
    titulo: cfg.t('borrar.titulo', { titulo }),
    texto: dePaquete ? [contenido, cfg.t('borrar.de_paquete', { paquete: tituloDePaquete({ id: dePaquete, ...app.paquetes.estados.get(dePaquete) }) })]
      : soloLee ? [contenido, cfg.t('borrar.solo_lectura')] : contenido,
    opciones,
    cancelar: cfg.t('editor.cancelar'),
  });
  if (!eleccion) return;
  if (eleccion === 'ocultar') { ocultarElemento(id); return; }
  if (eleccion === 'indice') { exportarIndiceDeDatos(); return; }
  const paquete = paqueteBaja(id, { idioma: cfg.idioma, descripciones: Object.fromEntries(idiomasDe(cfg).map(i => [i, cfg.t('borrar.paquete', { titulo: elemento.fila[`titulo_${i}`] || titulo }, i)])) });
  if (eleccion === 'descargar') { descargarPaquete(paquete); return; }
  try {
    await subirPaquete(paquete, { baja: true, titulo, id });
    avisar(cfg.t('borrar.subido'), { duracion: 10000 });
    // Lo que se hubiera cambiado aquí se va con él.
    await almacenBorradores.quitar(claveFuente(), id);
    if (app.cambios.deId(id)) { await app.cambios.quitar(id); await recargarDatos(); }
  } catch (error) {
    avisar(error.message, {
      error: true, duracion: 0,
      accion: { texto: cfg.t('borrar.descargar'), alPulsar: () => { $('#aviso').hidden = true; descargarPaquete(paquete); } },
    });
  }
}

/** Oculta un elemento en este dispositivo (sigue en tus datos), con un aviso que lo deshace. */
function ocultarElemento(id) {
  const { cfg } = app;
  const elemento = app.modeloCompleto.elementos.get(id);
  const titulo = elemento ? cfg.campo(elemento.fila, 'titulo') || id : id;
  const ocultos = leerOcultos(claveFuente());
  ocultos.add(id);
  guardarOcultos(claveFuente(), ocultos);
  if (app.paneles.elemento?.id === id) app.paneles.cerrar();
  aplicarOcultos();
  avisar(cfg.t('ocultar.hecho', { titulo }), { duracion: 10000, accion: { texto: cfg.t('ocultar.deshacer'), alPulsar: () => mostrarOcultos([id]) } });
}

/** Vuelve a mostrar en este dispositivo los elementos ocultos que se digan (o todos, sin lista). */
function mostrarOcultos(ids = null) {
  const ocultos = leerOcultos(claveFuente());
  for (const id of ids || [...ocultos]) ocultos.delete(id);
  guardarOcultos(claveFuente(), ocultos);
  $('#aviso').hidden = true;
  aplicarOcultos();
  abrirAjustes(true);
}

/** Rehace el modelo visible con la lista de ocultos de ahora, sin volver a leer los datos. */
function aplicarOcultos() {
  app.modelo = soloVisibles(app.modeloCompleto, leerOcultos(claveFuente()));
  app.mapa.soloSeleccion = leerSoloSeleccion(claveFuente());
  app.mapa.cargarDatos(app.modelo, app.simbolos, app.fuente);
  app.deslizador.setMarcas(marcasDeslizador());
  app.paneles.setContexto(app.cfg, app.modelo, app.fuente);
  app.paneles.refrescar();
}

/** Si el token de este dispositivo puede escribir en el repositorio conectado: true, false o null (no se sabe). */
function leerEscritura() {
  try {
    const guardado = JSON.parse(localStorage.getItem(CLAVE_ESCRITURA));
    return guardado && guardado.repo === leerConexion().repo ? guardado.escribe : null;
  } catch {
    return null;
  }
}

function guardarEscritura(escribe) {
  if (escribe === null) localStorage.removeItem(CLAVE_ESCRITURA);
  else localStorage.setItem(CLAVE_ESCRITURA, JSON.stringify({ repo: leerConexion().repo, escribe }));
  app.ajustes?.actualizarEstado({ escritura: escribe });
}

/** Pregunta a GitHub (sin escribir nada) si el token de este dispositivo puede escribir, y lo guarda. */
async function comprobarEscritura(repo = repoDesdeConexion(leerConexion())) {
  const escribe = await repo.puedeEscribir();
  if (escribe !== null || leerEscritura() === null) guardarEscritura(escribe); // un fallo de red no borra lo que ya se sabía
  return escribe;
}

/** «Exportar el índice para Claude» (en los ajustes): la lista de todo lo tuyo, para enlazarlo, cambiarlo o borrarlo. */
async function exportarIndiceDeDatos() {
  const { cfg } = app;
  try {
    const sinSubir = new Map([
      ...app.cambios.lista.filter(c => !c.enviado).map(c => [c.id, c.base ? 'cambiado' : 'nuevo']),
      ...[...app.paquetes.elementos].map(([id, { nuevo }]) => [id, nuevo ? 'nuevo' : 'cambiado']),
    ]);
    const { nombre, blob } = await exportarIndice({ modelo: app.modeloCompleto, fuente: app.fuente, cfg, version: VERSION, sinSubir, paquetes: app.paquetes.lista.map(p => p.id) });
    const resultado = await compartirODescargar(nombre, blob, cfg.t('indice.titulo'));
    if (resultado !== 'cancelado') avisar(cfg.t('indice.hecho'), { duracion: 10000 });
  } catch (error) {
    console.error(error);
    avisar(cfg.t('exportar.error', { detalle: porQue(error, cfg) }), { error: true, duracion: 10000 });
  }
}

/** «Medir rendimiento» (en los ajustes): el código de medir se carga solo entonces. */
async function medirRendimiento() {
  try {
    const { medirRendimiento: medir } = await import('./medir.js');
    await medir({ app, version: VERSION });
  } catch (error) {
    console.error(error);
    avisar(app.cfg.t('medir.error', { detalle: error.message }), { error: true, duracion: 10000 });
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
 * aplicó, sincroniza; si se rechazó, lo dice: los cambios siguen aquí.
 */
function vigilarPendientes() {
  if (app.vigilando || app.modo !== 'github' || !leerPendientes().length) return;
  app.vigilando = setTimeout(async () => {
    app.vigilando = null;
    const { cfg } = app;
    const repo = repoDesdeConexion(leerConexion());
    let aplicados = 0;
    const nombresAplicados = new Set();
    const quedan = [];
    for (const p of leerPendientes()) {
      const base = p.nombre.replace(/\.zip$/, '');
      try {
        if (await repo.leerArchivo(`paquetes/aplicados/${base}.informe.md`) !== null) {
          aplicados++;
          nombresAplicados.add(p.nombre);
          avisar(cfg.t(p.baja ? 'borrar.aplicado' : 'editor.aplicado', { titulo: p.titulo }), { duracion: 8000 });
          continue;
        }
        const informe = await repo.leerArchivo(`paquetes/rechazados/${base}.informe.md`);
        if (informe !== null) {
          const motivo = (informe.split('\n').find(l => l.startsWith('- ')) || '').slice(2);
          if (app.vistaPrevia?.subido === p.nombre) { app.vistaPrevia.subido = ''; mostrarBarraVistaPrevia(); }
          await app.cambios.olvidarEnviados(nombre => nombre === p.nombre);
          await app.paquetes.olvidarSubidos(nombre => nombre === p.nombre);
          const [id] = p.cambios?.length === 1 ? p.cambios : [];
          avisar(cfg.t('editor.rechazado', { titulo: p.titulo, motivo }), {
            error: true, duracion: 0,
            accion: id ? { texto: cfg.t('editor.reabrir'), alPulsar: () => { $('#aviso').hidden = true; abrirEditor({ id }); } } : null,
          });
          app.paneles.refrescar();
          continue;
        }
      } catch (error) {
        console.warn('No se pudo mirar el informe de', p.nombre, error);
      }
      if (Date.now() - p.subido < VIGILAR_HASTA_MS) { quedan.push(p); continue; }
      // No se sabe qué fue de él: se podrá volver a subir.
      await app.cambios.olvidarEnviados(nombre => nombre === p.nombre);
      await app.paquetes.olvidarSubidos(nombre => nombre === p.nombre);
    }
    guardarPendientes(quedan);
    if (aplicados) {
      await sincronizar(false);
      // Si era el de la vista previa, ya está en tus datos: se sale de ella para verlos.
      if (app.vistaPrevia?.subido && nombresAplicados.has(app.vistaPrevia.subido)) await salirDeVistaPrevia();
    }
    vigilarPendientes();
  }, VIGILAR_CADA_MS);
}

/**
 * «Exportar para Claude»: uno o varios elementos en un .zip, compartido o
 * descargado, tal como se ven aquí. Si tienen cambios sin subir, van también
 * aparte, para que Claude los meta en su paquete.
 */
async function exportar(ids) {
  // Para Claude, con sus relaciones con los elementos ocultos en este dispositivo.
  const elementos = ids.map(id => app.modeloCompleto.elementos.get(id)).filter(Boolean);
  if (!elementos.length) return;
  const { cfg } = app;
  try {
    const suyos = app.cambios.lista.filter(c => ids.includes(c.id)).map(c => c.id);
    const sinSubir = suyos.length && !app.vistaPrevia
      ? await empaquetar(app.fuenteConPaquetes, app.cambios.lista, { ids: suyos, idiomas: idiomasDe(cfg), idioma: cfg.idioma, descripcion: descripcionDeCambios }) : null;
    const { nombre, blob } = await exportarElementos(elementos, { modelo: app.modeloCompleto, fuente: app.fuente, datos: await fuenteConLoEnviado(app.fuenteConPaquetes, app.cambios.lista, idiomasDe(cfg)), cfg, version: VERSION, sinSubir,
      paquetes: [...new Set(ids.map(id => app.paquetes.elementos.get(id)?.paquete).filter(Boolean))] });
    const resultado = await compartirODescargar(nombre, blob, elementos.length > 1 ? cfg.t('traducir.titulo') : cfg.campo(elementos[0].fila, 'titulo'));
    if (resultado !== 'cancelado') avisar(cfg.t(elementos.length > 1 ? 'traducir.hecho' : 'exportar.hecho'), { duracion: 10000 });
  } catch (error) {
    console.error(error);
    avisar(cfg.t('exportar.error', { detalle: porQue(error, cfg) }), { error: true, duracion: 10000 });
  }
}

/** Los elementos con algo por traducir: marcado al cambiarlo en la app, o escrito en un solo idioma. */
const porTraducir = () => [...app.modeloCompleto.elementos.values()].filter(el => tienePorTraducir(el, idiomasDe(app.cfg))).map(el => el.id);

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
    avisos: [...app.modelo.fallos, ...(app.mapa.fronteras?.avisos || [])],
    version: VERSION,
    fronteras: app.mapa.estiloFronteras,
    paisaje: app.mapa.modoPaisaje,
    relieve: app.mapa.relieve,
    texturas: app.mapa.texturas,
    ahorro: app.mapa.ahorro,
    densidad: window.devicePixelRatio || 1,
    avisoFormas: app.mapa.puntero.modo,
    conRaton: app.mapa.puntero.conRaton,
    atajos: atajosEncendidos(),
    descarga: app.descargas.estado,
    borradores: app.borradores.map(b => ({ id: b.inicio ? b.id : '', titulo: app.cfg.campo(b.ahora.fila, 'titulo') })),
    cambios: app.cambios.lista.map(c => ({ id: c.id, titulo: tituloDe(c.id), estado: estadoDeCambio(c.id) })),
    paquetes: app.paquetes.lista.map(p => {
      const { estado, cabecera } = app.paquetes.estados.get(p.id) || {};
      return { id: p.id, titulo: tituloDePaquete({ id: p.id, cabecera }), estado: [CHOCA, ILEGIBLE].includes(estado) ? estado : p.subido ? 'subido' : '' };
    }),
    porTraducir: porTraducir().length,
    puedeSubir: puedeSubir(),
    escritura: app.modo === 'github' ? leerEscritura() : undefined,
    ocultos: [...leerOcultos(claveFuente())].map(id => {
      const elemento = app.modeloCompleto.elementos.get(id);
      return { id, titulo: elemento ? app.cfg.campo(elemento.fila, 'titulo') || id : id };
    }),
  });
  if (!soloRefrescar) app.descargas.mirar();
  const fecha = await store.getMeta('ultimaComprobacion');
  if (fecha !== app.ultimaComprobacion) {
    app.ultimaComprobacion = fecha;
    app.ajustes.actualizarEstado({ ultimaSincronizacion: fecha });
  }
}

function cambiarFronteras(modo) {
  if (modo === 'ocultas') app.fronterasAntes = app.mapa.estiloFronteras; // para volver a ellas con su tecla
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

/** Texturas de los biomas al acercarse (texturas.js): se guarda en este dispositivo. */
function cambiarTexturas(encendido) {
  localStorage.setItem(CLAVE_TEXTURAS, encendido ? 'si' : 'no');
  app.mapa.setTexturas(encendido);
}

/** Los atajos de teclado (atajos.js), encendidos o no en este dispositivo: también cambia lo que dicen los botones al pasar por encima. */
function cambiarAtajos(encendidos) {
  encenderAtajos(encendidos);
  app.mapa.dejarTeclas(!encendidos);
  aplicarIdiomaDocumento();
  app.mapa.ponerControles();
  app.deslizador.refrescarTextos();
  app.paneles.ponerBotonCompleto();
}

/** Cuándo sale el aviso de las rutas, las líneas y las áreas (puntero.js): se guarda en este dispositivo. */
function cambiarAvisoFormas(modo) {
  localStorage.setItem(CLAVE_AVISO_FORMAS, modo);
  app.mapa.setAvisoFormas(modo);
}

/** Paisaje de fondo ('ninguno' o 'biomas'): se guarda en este dispositivo. */
async function cambiarPaisaje(modo) {
  localStorage.setItem(CLAVE_PAISAJE, modo);
  try {
    await app.mapa.setPaisaje(modo);
  } catch (error) {
    console.warn(error);
    avisar(app.cfg.t(app.descargas.faltaban.has('biomas') ? 'sin_red.biomas' : 'paisaje.error'), { error: true, duracion: 8000 });
  }
}

/** Comprueba el token, guarda la conexión y descarga los datos. Lanza un Error con mensaje si algo falla. */
async function conectar(repo, token) {
  const anterior = leerConexion();
  const tokenFinal = token || (anterior.repo === repo ? anterior.token : '');
  const api = new URLSearchParams(location.search).get('api') || undefined; // solo para pruebas
  const github = new GitHubRepo({ repo, token: tokenFinal, api });
  try {
    await github.verify();
  } catch (error) {
    throw new Error(mensajeError(error, app.cfg));
  }
  // Justo después de pulsar «Conectar»: si el navegador pregunta (Firefox), se entiende por qué.
  requestPersistence();
  if (anterior.repo && anterior.repo !== repo) await store.clear();
  guardarConexion({ modo: 'github', repo, token: tokenFinal });
  guardarEscritura(null); // un token nuevo: lo que se sabía era del anterior
  await comprobarEscritura(github);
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
      app.fuenteDatos = new CacheSource();
      app.modo = 'github';
      // Durante una vista previa no se recarga: los datos nuevos se ven al salir de ella.
      if (!app.vistaPrevia) {
        await recargarDatos();
        avisar(cfg.t('aviso.datos_actualizados'));
        avisarChoques();
      }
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

/** Si tus datos han cambiado en lo mismo que se había cambiado aquí, lo dice (una vez, con el primero; los demás, en los ajustes). */
function avisarChoques() {
  const [id] = [...app.cambios.estados].find(([, e]) => e.choques.length) || [];
  if (id) avisar(app.cfg.t('choque.aviso', { titulo: tituloDe(id) }), { duracion: 0, accion: { texto: app.cfg.t('choque.elegir'), alPulsar: () => { $('#aviso').hidden = true; decidirChoques(id); } } });
}

async function desconectar() {
  guardarEscritura(null);
  guardarConexion({ modo: 'ejemplo' });
  await store.clear();
  app.fuenteDatos = new HttpSource('ejemplo/');
  app.modo = 'ejemplo';
  await recargarDatos();
  abrirAjustes(true);
}

// ── Service worker (funcionamiento sin conexión y actualizaciones) ────────

/** Todo el mapa, en el dispositivo: desde los ajustes o, si se pide, desde el aviso de que falta algo. */
function descargarTodo() {
  requestPersistence(); // que el navegador no lo borre cuando le falte espacio
  return app.descargas.empezar();
}

/** Quien se encarga de ello (descargas.js), con lo que la app hace en cada caso. */
function crearDescargas() {
  const mb = (bytes = 0, decimales = 1) => (bytes / 1e6).toLocaleString(app.cfg.idioma, { maximumFractionDigits: decimales });
  let bajaba = false;
  return new Descargas({
    alCambiar: estado => {
      app.ajustes?.ponerDescarga(estado);
      // Se cerraron los ajustes mientras tanto: al acabar, lo dice un aviso.
      if (bajaba && ['completo', 'falta'].includes(estado.fase) && !$('#ajustes').open && !app.descargas.parado) avisar(app.cfg.t(`descarga.${estado.error || estado.fase}`, { mb: mb(estado.ocupa, 0) }), { duracion: 10000 });
      bajaba = estado.fase === 'bajando';
    },
    alFaltar: cosa => { if (app.cfg) avisar(app.cfg.t(`sin_red.${cosa}`), { duracion: 12000 }); },
    alVolver: cosas => {
      app.mapa?.reintentar(cosas);
      if (cosas.has('biomas') && localStorage.getItem(CLAVE_PAISAJE) === 'biomas') cambiarPaisaje('biomas');
    },
    alPreguntar: bytes => avisar(app.cfg.t('descarga.pregunta', { mb: mb(bytes) }), { duracion: 0, accion: { texto: app.cfg.t('descarga.ya'), alPulsar: () => { $('#aviso').hidden = true; descargarTodo(); } } }),
  });
}

function registrarServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  let habia = Boolean(navigator.serviceWorker.controller); // en la primera visita, el primero en llegar no es una versión nueva
  navigator.serviceWorker.register('sw.js').catch(error => console.warn('Service worker no registrado', error));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Una versión nueva de la app se acaba de instalar: se ofrece recargar.
    if (habia && app.cfg) avisar(app.cfg.t('aviso.version_nueva'), { duracion: 0, accion: { texto: app.cfg.t('aviso.recargar'), alPulsar: () => location.reload() } });
    habia = true;
    app.descargas.mirar();
  });
}

// ── Lo de abajo: escala, leyenda y créditos junto al deslizador ──────────

/**
 * Coloca la escala (abajo a la izquierda) y, abajo a la derecha, el ⓘ de los
 * créditos en la esquina con la leyenda de los biomas a su izquierda, según
 * dónde está el deslizador: a su lado, abajo del todo, si caben sin tocarlo
 * (en una pantalla ancha, o con el deslizador recogido en su pastilla); si en
 * fila no cabe pero sí la leyenda sola, en columna, encima del ⓘ; y si no,
 * justo encima del deslizador, con aire (en fila o, en un móvil con las fuentes
 * del mapa abiertas, que ocupan todo el ancho, la leyenda encima de ellas). La
 * caja de la escala mide lo que quepa en su hueco, así que no depende del zoom.
 * El deslizador se mide de verdad, porque su alto cambia con el idioma, la letra
 * y la pantalla: --alto-deslizador es lo que ocupa desde el borde de abajo, y lo
 * usa también el panel.
 */
function colocarLoDeAbajo() {
  const d = $('#deslizador')?.getBoundingClientRect();
  if (!d?.height) return;
  const AIRE = 10, HUECO = 6, ENTRE = 8, ESCALA_MINIMA = 90; // px: encima del deslizador, a su lado, entre la leyenda y el ⓘ, y la caja de la escala más estrecha
  const margen = parseFloat(getComputedStyle(document.body).getPropertyValue('--margen-lado')) || 12;
  const medida = selector => {
    const e = $(selector);
    const caja = e && !e.hidden ? e.getBoundingClientRect() : null;
    return { ancho: caja?.width || 0, alto: caja?.height || 0 };
  };
  const alto = Math.ceil(innerHeight - d.top);
  const borde = Math.max(0, Math.round(innerHeight - d.bottom)); // abajo del todo: a la altura del deslizador o de la pastilla
  const encima = alto + AIRE;
  const libreHasta = d.left - HUECO + 0.5, libreDesde = d.right + HUECO - 0.5; // fuera de esto se tocaría el deslizador (medio píxel de tolerancia)

  const hueco = Math.floor(libreHasta - margen), cabe = hueco >= ESCALA_MINIMA, izquierda = cabe ? borde : encima;
  app.mapa.escala.ponerAncho(cabe ? Math.min(ANCHO_CAJA, hueco) : 0);

  const creditos = medida('.maplibregl-ctrl-bottom-right .maplibregl-ctrl');
  const leyenda = medida('.leyenda-paisaje'), enFila = creditos.ancho + (leyenda.ancho ? ENTRE + leyenda.ancho : 0);
  let derecha = encima, abajoLeyenda = encima, derechaLeyenda = margen + creditos.ancho + ENTRE;
  if (innerWidth - margen - enFila >= libreDesde) {
    derecha = abajoLeyenda = borde; // en fila, abajo del todo
  } else if (innerWidth - margen - Math.max(creditos.ancho, leyenda.ancho) >= libreDesde) {
    derecha = borde; // en columna: el ⓘ en la esquina y la leyenda encima
    abajoLeyenda = borde + creditos.alto + ENTRE;
    derechaLeyenda = margen;
  } else if (2 * margen + enFila > innerWidth) {
    abajoLeyenda = encima + creditos.alto + ENTRE; // en fila se saldría de la pantalla
    derechaLeyenda = margen;
  }
  const estilo = document.body.style;
  estilo.setProperty('--alto-deslizador', `${alto}px`);
  estilo.setProperty('--abajo-izquierda', `${izquierda}px`);
  estilo.setProperty('--abajo-derecha', `${derecha}px`);
  estilo.setProperty('--abajo-leyenda', `${abajoLeyenda}px`);
  estilo.setProperty('--derecha-leyenda', `${derechaLeyenda}px`);
}

/** colocarLoDeAbajo en el siguiente fotograma (una vez, aunque se pida varias veces), con todo ya en su sitio. */
let fotogramaAbajo = 0;
function recolocarLoDeAbajo() {
  cancelAnimationFrame(fotogramaAbajo);
  fotogramaAbajo = requestAnimationFrame(colocarLoDeAbajo);
}

// ── Arranque ──────────────────────────────────────────────────────────────

async function iniciar() {
  app.descargas = crearDescargas();
  registrarServiceWorker();
  // Almacenamiento permanente: a una app instalada, Chrome se lo concede sin preguntar. Firefox
  // pregunta, así que en una pestaña normal solo se pide al conectar los datos (ver conectar()).
  if (window.matchMedia('(display-mode: standalone)').matches) requestPersistence();

  // Configuración de la app, solo para los textos de la pantalla de carga.
  const cfgCarga = await cargarConfiguracion(fuenteApp, fuenteApp);
  // Los ajustes de tus datos, que pueden decir el idioma, aún no se han leído: el de la última vez. La primera, el de la app.
  cfgCarga.setIdioma(localStorage.getItem(CLAVE_IDIOMA) || localStorage.getItem(CLAVE_IDIOMA_USADO) || cfgCarga.ajuste('idioma.defecto', '') || navigator.language?.slice(0, 2));
  hablarCon(cfgCarga);
  mostrarCarga(cfgCarga.t('carga.abriendo'));

  const apertura = await abrirFuenteDatos(progreso => {
    if (progreso.fase === 'descargando') mostrarCarga(cfgCarga.t('carga.descargando', { n: progreso.hechos, total: progreso.total }), progreso.total ? progreso.hechos / progreso.total : 0);
    else mostrarCarga(cfgCarga.t('carga.comprobando'));
  });
  app.fuenteDatos = apertura.fuente;
  app.modo = apertura.modo;

  const { cfg, modelo, modeloCompleto, simbolos } = await cargarTodo();
  Object.assign(app, { cfg, modelo, modeloCompleto, simbolos });
  aplicarIdiomaDocumento();
  if (apertura.error) avisar(mensajeError(apertura.error, cfg), { error: true, duracion: 10000 });

  const vista = leerVista();
  app.mapa = new Mapa($('#mapa'), cfg, { onSeleccion: id => abrirElemento(id), contenidoAviso, menuEn: menuDelMapa });
  await app.mapa.iniciar({ anio: vista.anio, centro: vista.centro, zoom: vista.zoom });
  app.mapa.setEstiloFronteras(localStorage.getItem(CLAVE_FRONTERAS) || cfg.ajuste('mapa.fronteras', 'auto'));
  app.mapa.leyendaAbierta = { si: true, no: false }[localStorage.getItem(CLAVE_LEYENDA)]; // sin elegir, según la pantalla
  app.mapa.alPlegarLeyenda = abierta => localStorage.setItem(CLAVE_LEYENDA, abierta ? 'si' : 'no');
  const paisaje = localStorage.getItem(CLAVE_PAISAJE) || cfg.ajuste('mapa.paisaje', 'ninguno');
  if (paisaje !== 'ninguno') app.mapa.setPaisaje(paisaje).catch(error => console.warn('Biomas no disponibles', error));
  app.mapa.setRelieve((localStorage.getItem(CLAVE_RELIEVE) || cfg.ajuste('mapa.relieve', 'si')) === 'si');
  app.mapa.setTexturas((localStorage.getItem(CLAVE_TEXTURAS) || cfg.ajuste('mapa.texturas', 'si')) === 'si');
  app.mapa.setAhorro((localStorage.getItem(CLAVE_AHORRO) || cfg.ajuste('mapa.ahorro', 'no')) === 'si');
  app.mapa.setAvisoFormas(localStorage.getItem(CLAVE_AVISO_FORMAS) || cfg.ajuste('mapa.aviso_formas'));
  app.mapa.soloSeleccion = leerSoloSeleccion(claveFuente());
  app.mapa.cargarDatos(modelo, simbolos, app.fuente);

  app.visor = new Visor($('#visor'), () => app.cfg);
  app.recorrido = new Recorrido({
    leer: comoEsta,
    poner: volverA,
    existe: id => app.modelo.elementos.has(id),
  });
  app.paneles = new Paneles($('#panel'), {
    onIrAElemento: id => abrirElemento(id, { saltar: true }),
    onIrAAnio: anio => app.deslizador.irA(anio),
    onResaltarForma: senalarForma,
    // Cuenta en el recorrido: con Z se vuelve al mapa de antes.
    onIrAForma: id => { app.recorrido.saltar(); irAForma(id); apuntarLlegada(); app.paneles.dibujarRecorrido(); },
    onMarcarFormas: ids => app.mapa.marcarFormas(ids),
    onDejar: () => app.recorrido.apuntar(),
    onCerrar: () => { app.formaPulsada = ''; app.mapa.resaltarForma(''); app.mapa.seleccionar(''); },
    hayPaso: sentido => { const id = app.recorrido.hay(sentido); return id === null ? null : id === app.paneles.elemento?.id ? app.cfg.t('panel.el_mismo') : tituloDe(id); },
    onPaso: sentido => app.recorrido.ir(sentido),
    onExportar: id => exportar([id]),
    onEditar: id => abrirEditor({ id }),
    editable: () => !app.vistaPrevia,
    aMedias: id => app.borradores.some(b => b.id === id),
    // Borrar solo los elementos de tus datos (no los de ejemplo) y los nuevos de aquí, y no en una vista previa.
    onBorrar: borrarElemento,
    borrable: elemento => !app.vistaPrevia && (app.modo === 'github' || estadoDeCambio(elemento.id) === 'nuevo'),
    cambio: estadoDeCambio,
    onCambio: abrirCambio,
    onVerImagen: (contenedor, nodo) => app.visor.abrirDesde(contenedor, nodo),
    sustituidas: elemento => app.mapa.sustituidasPor(elemento),
    soloSeleccion: elemento => soloSeleccionDe(elemento),
    onSoloSeleccion: cambiarSoloSeleccion,
  });
  app.paneles.setContexto(cfg, modelo, app.fuente);
  // Las formas que sustituyen las manchas se saben cuando están las fronteras: entonces el panel abierto lo dice.
  app.mapa.onFronteras = () => app.paneles.dibujarSustituidas();

  app.deslizador = new Deslizador($('#deslizador'), cfg, { anio: vista.anio, ventana: vista.ventana, onCambio: alCambiarAnio });
  app.deslizador.setMarcas(marcasDeslizador());
  // La escala, la leyenda y los créditos, al lado del deslizador o encima: cuando cambia su tamaño (al recogerlo,
  // al girar el móvil), al abrir o plegar la leyenda y cuando la escala cambia de ancho.
  new ResizeObserver(recolocarLoDeAbajo).observe($('#deslizador'));
  new MutationObserver(recolocarLoDeAbajo).observe($('#deslizador'), { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('resize', recolocarLoDeAbajo);
  document.addEventListener('toggle', recolocarLoDeAbajo, true);
  app.mapa.onLeyenda = recolocarLoDeAbajo;
  recolocarLoDeAbajo();

  app.ajustes = new Ajustes($('#ajustes'), { onIdioma: cambiarIdioma, onFronteras: cambiarFronteras, onPaisaje: cambiarPaisaje, onRelieve: cambiarRelieve, onTexturas: cambiarTexturas, onAhorro: cambiarAhorro, onAvisoFormas: cambiarAvisoFormas, onDescargar: descargarTodo, onPararDescarga: () => app.descargas.parar(), onAtajos: cambiarAtajos, onListaAtajos: () => app.atajos.verLista(), onConectar: conectar, onSincronizar: () => sincronizar(true), onDesconectar: desconectar, onPaquete: archivo => verPaquete(archivo), onSubirPaquete: subirMiPaquete, onQuitarPaquete: quitarMiPaquete, onEditar: id => abrirEditor({ id }), onIndice: exportarIndiceDeDatos, onMedir: medirRendimiento,
    onCambio: abrirCambio, onSubirCambios: () => subirCambios(), onDescargarCambios: descargarCambios, onPorTraducir: () => exportar(porTraducir()),
    onComprobarToken: () => comprobarEscritura(), onMostrar: ids => mostrarOcultos(ids) });
  app.editor = new Editor($('#editor'), {
    contexto: () => ({ cfg: app.cfg, modelo: app.modeloCompleto, fuente: app.fuente, puedeSubir: puedeSubir() }),
    onBorrador: borrador => { apuntarBorrador(borrador); almacenBorradores.guardar(claveFuente(), borrador).catch(error => console.warn('Borrador sin guardar', error)); },
    onOlvidar: olvidarBorrador,
    onGuardar: guardarDelEditor,
    onVer: verBorrador,
    onElegirLugar: () => elegirLugar(),
    onDibujar: dibujarForma,
    onElegirEstado: elegirEstado,
    nombresDeEstados: patrones => app.mapa.cliente?.nombresDePatrones(patrones).catch(() => null) ?? null,
    usosDeImagen,
    onCerrar: avisarBorrador,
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
  app.buscador = new Buscador($('#buscador'), {
    cfg: () => app.cfg, modelo: () => app.modelo, anio: () => app.deslizador.anio,
    base: () => app.mapa.indiceDeNombres(),
    valeAnio: t => t >= app.deslizador.tMin && t <= app.deslizador.tMax,
    onElegir: cosa => irAlHallado(cosa).catch(error => { console.error(error); avisar(mensajeError(error, app.cfg), { error: true }); }),
  });
  $('#boton-buscar').addEventListener('click', () => (app.buscador.abierto ? app.buscador.cerrar() : app.buscador.abrir()));
  const leer = sentido => $('#panel').scrollBy({ top: sentido * 90, behavior: 'smooth' });
  app.atajos = new Atajos({
    buscar: () => app.buscador.abrir(),
    ajustes: () => abrirAjustes(),
    // ← → ↑ ↓. Con el panel a pantalla completa no hay mapa a la vista: ↑ y ↓ mueven el texto.
    mover: cual => { if (!app.paneles.completo) app.mapa.mover([-1, 1, 0, 0][cual], [0, 0, -1, 1][cual]); else if (cual > 1) leer(cual === 2 ? -1 : 1); },
    zoom: sentido => app.mapa.map[sentido > 0 ? 'zoomIn' : 'zoomOut'](),
    inclinar: grados => app.mapa.inclinar(grados),
    fronteras: () => cambiarFronteras(app.mapa.estiloFronteras === 'ocultas' ? app.fronterasAntes || cfg.ajuste('mapa.fronteras', 'auto') : 'ocultas'),
    biomas: () => cambiarPaisaje(app.mapa.modoPaisaje === 'biomas' ? 'ninguno' : 'biomas'),
    leyenda: () => { if (!app.mapa.alternarLeyenda()) avisar(app.cfg.t('paisaje.sin_leyenda'), { duracion: 4000 }); },
    relieve: () => cambiarRelieve(!app.mapa.relieve),
    tiempo: pasos => app.deslizador.mover(pasos),
    linea: () => app.deslizador.setRecogido(!app.deslizador.recogido),
    recorrido: sentido => { if (!app.recorrido.ir(sentido, app.paneles.abierto)) avisar(app.cfg.t(sentido < 0 ? 'panel.sin_atras' : 'panel.sin_adelante'), { duracion: 3000 }); },
    pagina: sentido => { if (app.paneles.abierto) app.paneles.irAFase(sentido); },
    leer,
    completo: () => { if (app.paneles.abierto) app.paneles.setCompleto(!app.paneles.completo); },
  }, $('#atajos'), () => app.cfg, () => !app.mapa.trazando && !app.mapa.eligiendo);
  app.mapa.dejarTeclas(!atajosEncendidos());
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && app.mapa.eligiendo) { app.mapa.cancelarElegir(); return; }
    if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
    if (app.mapa.avisoFijo) { app.mapa.quitarAviso(); return; } // el menú, o un aviso que salió con un clic
    if (!app.paneles.abierto) return;
    // Esc sale primero de la pantalla completa; otra vez, cierra el panel.
    if (app.paneles.completo) app.paneles.setCompleto(false);
    else app.paneles.cerrar();
  });
  app.mapa.map.on('moveend', guardarVista);
  window.addEventListener('online', () => { if (app.modo === 'github') sincronizar(false); });

  ocultarCarga();
  avisarDePaquetes();
  // Lo que se subió y ya no se está esperando (se dejó de mirar): se podrá volver a subir.
  const esperados = new Set(leerPendientes().map(x => x.nombre));
  await app.cambios.olvidarEnviados(nombre => !esperados.has(nombre));
  await app.paquetes.olvidarSubidos(nombre => !esperados.has(nombre));
  await traerBorradorAntiguo();
  if (apertura.pendienteSincronizar) sincronizar(false);
  vigilarPendientes(); // paquetes subidos antes de cerrar la app, cuyo informe aún no se había visto
  // Un token conectado con una versión anterior de la app: se comprueba ahora si puede escribir (sin escribir nada).
  if (app.modo === 'github' && leerEscritura() === null) comprobarEscritura().catch(error => console.warn('Token sin comprobar', error));
  if (modelo.avisos.length) console.info('Avisos de datos:', modelo.avisos);
  setTimeout(() => app.descargas.completar(), 8000); // si se quería todo el mapa aquí y falta algo; sin estorbar a lo que se ve al abrir
  window.mapaHistorico = app; // para depurar desde la consola del navegador
}

iniciar().catch(error => {
  console.error(error);
  mostrarCarga(`⚠ ${error.message}`);
});
