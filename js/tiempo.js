/**
 * Motor de tiempo: para un año del deslizador, decide qué se ve y con qué
 * opacidad.
 *
 * Cada elemento tiene cuatro momentos (en años decimales):
 *
 *   vDesde ──gestación──▶ nInicio ═══núcleo═══ nFin ──repercusión──▶ vHasta
 *   (empieza a verse)      (opacidad plena)          (se ha desvanecido del todo)
 *
 * Además se usa un margen que depende del zoom del deslizador (unos pocos
 * píxeles de la regla): sin él, un suceso de un día sería invisible al mirar
 * siglos, porque el deslizador casi nunca caería justo en ese día.
 *
 * Lo que se ve en cada año lo deciden los filtros de las capas de MapLibre, las
 * expresiones de abajo: las del final de este archivo leen el año (y el margen)
 * del reloj de su fuente, que solo avanza cuando algo cambia en ella (ver
 * relojes.js); así mover el deslizador no obliga a rehacer todo el mapa. La
 * opacidad se calcula aquí y va en el estado de cada rasgo.
 */

import { periodo } from './fechas.js';

/** Sin límite: valores que el deslizador nunca alcanza. */
export const SIEMPRE_ANTES = -1e7;
export const SIEMPRE_DESPUES = 1e7;

/** Calcula los cuatro momentos de un elemento a partir de sus fechas. */
export function calcularSpan(inicio, fin, gestacion = 0, repercusion = 0) {
  const [nInicio, finInicio] = periodo(inicio);
  const nFin = fin ? periodo(fin)[1] : finInicio;
  return { vDesde: nInicio - gestacion, nInicio, nFin, vHasta: nFin + repercusion };
}

/** ¿Se ve un elemento en el año t? (Lo mismo que filtroVisible, abajo.) */
export const seVe = (t, span, margen = 0) => t >= span.vDesde - margen && t <= span.vHasta + margen;

/** Opacidad de un elemento en el año t: sube en la gestación, es 1 en el núcleo y baja en la repercusión. */
export function opacidadEn(t, span, margen = 0) {
  if (!seVe(t, span, margen)) return 0;
  if (t < span.nInicio - margen) return Math.min(1, (t - (span.vDesde - margen)) / Math.max(1e-9, span.nInicio - span.vDesde));
  if (t > span.nFin + margen) return Math.max(0, 1 - (t - (span.nFin + margen)) / Math.max(1e-9, span.vHasta - span.nFin));
  return 1;
}

/**
 * Una geometría puede tener además sus propias fechas (gDesde, gHasta), con un
 * fundido centrado en cada una, de duración gFundido: así, cuando un área
 * fechada da paso a la siguiente, una se apaga mientras la otra se enciende.
 * Cuánto se ve por ellas en el año t (de 0 a 1), y si se ve algo.
 */
export function factorEn(t, { gDesde, gHasta, gFundido }) {
  const limitar = x => Math.max(0, Math.min(1, x)), fundido = Math.max(1e-9, gFundido);
  return limitar((t - (gDesde - gFundido / 2)) / fundido) * limitar((gHasta + gFundido / 2 - t) / fundido);
}
export const seVeForma = (t, { gDesde, gHasta, gFundido }) => t >= gDesde - gFundido / 2 && t <= gHasta + gFundido / 2;

// ── Expresiones de MapLibre ───────────────────────────────────────────────

/** Los relojes: uno por cada fuente (o par de ellas) que cambia con los años. Los que llevan también el margen del deslizador, aparte. */
const CON_FECHAS = ['rios', 'lagos', 'costas', 'geografia', 'geografia-nombres', 'aguas', 'lugares', 'fronteras', 'pantanos', 'biomas'];
const CON_MARGEN = ['elementos', 'geometrias'];

/** El estado del mapa con todos los relojes en un año, para empezar. */
export const estadoInicial = anio => Object.fromEntries([...CON_FECHAS.map(r => [r, anio]), ...CON_MARGEN.map(r => [r, [anio, 0]])]
  .map(([reloj, valor]) => [`reloj-${reloj}`, { default: valor }]));

const p = nombre => ['get', nombre];
const deReloj = (reloj, k) => ['at', k, ['array', 'number', 2, ['global-state', `reloj-${reloj}`]]];

/** Filtro: dentro de sus años, sin fundidos (los ríos, los nombres, las fronteras propias…). `desde` y `hasta` pueden faltar: siempre. */
export function filtroBase(reloj) {
  const t = ['global-state', `reloj-${reloj}`];
  return ['all', ['<=', ['coalesce', p('desde'), SIEMPRE_ANTES], t], ['<', t, ['coalesce', p('hasta'), SIEMPRE_DESPUES]]];
}

/** Filtro: el elemento está dentro de su ventana visible (con el margen). */
export function filtroVisible(reloj) {
  const [t, margen] = [deReloj(reloj, 0), deReloj(reloj, 1)];
  return ['all', ['>=', t, ['-', p('vDesde'), margen]], ['<=', t, ['+', p('vHasta'), margen]]];
}

/** Filtro de una geometría: la ventana de su elemento y la suya (ver factorEn). */
export function filtroGeometria(reloj) {
  const t = deReloj(reloj, 0);
  return ['all', filtroVisible(reloj), ['>=', t, ['-', p('gDesde'), ['/', p('gFundido'), 2]]], ['<=', t, ['+', p('gHasta'), ['/', p('gFundido'), 2]]]];
}

/** La opacidad de un rasgo, la que le ha puesto relojes.js. */
export const opacidadDelRasgo = ['number', ['feature-state', 'opacidad'], 0];
