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
 * El cálculo se hace en la tarjeta gráfica mediante expresiones de MapLibre
 * que leen el año y el margen del "estado global" del mapa; así mover el
 * deslizador no obliga a reconstruir los datos del mapa.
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

/** Opacidad de un elemento en el año t (la misma fórmula que las expresiones de abajo). */
export function opacidadEn(t, span, margen = 0) {
  if (t < span.vDesde - margen || t > span.vHasta + margen) return 0;
  if (t < span.nInicio - margen) return Math.min(1, (t - (span.vDesde - margen)) / Math.max(1e-9, span.nInicio - span.vDesde));
  if (t > span.nFin + margen) return Math.max(0, 1 - (t - (span.nFin + margen)) / Math.max(1e-9, span.vHasta - span.nFin));
  return 1;
}

// ── Expresiones de MapLibre ───────────────────────────────────────────────

const T = ['global-state', 'anio'];
const MARGEN = ['global-state', 'margen'];
const p = nombre => ['get', nombre];
const limitar = expr => ['max', 0, ['min', 1, expr]];

/** Filtro: el elemento está dentro de su ventana visible (con el margen). */
export const filtroVisible = ['all',
  ['>=', T, ['-', p('vDesde'), MARGEN]],
  ['<=', T, ['+', p('vHasta'), MARGEN]],
];

/** Opacidad: sube en la gestación, es 1 en el núcleo y baja en la repercusión. */
export const opacidadVisible = ['case',
  ['<', T, ['-', p('nInicio'), MARGEN]],
  limitar(['/', ['-', T, ['-', p('vDesde'), MARGEN]], ['max', 1e-9, ['-', p('nInicio'), p('vDesde')]]]),
  ['>', T, ['+', p('nFin'), MARGEN]],
  limitar(['-', 1, ['/', ['-', T, ['+', p('nFin'), MARGEN]], ['max', 1e-9, ['-', p('vHasta'), p('nFin')]]]]),
  1,
];

/**
 * Para geometrías con fechas propias (gDesde, gHasta): además de la ventana
 * del elemento, la suya, con un fundido centrado en cada límite de duración
 * gFundido. Así, cuando un área fechada da paso a la siguiente, una se apaga
 * mientras la otra se enciende.
 */
export const filtroGeometria = ['all',
  filtroVisible,
  ['>=', T, ['-', p('gDesde'), ['/', p('gFundido'), 2]]],
  ['<=', T, ['+', p('gHasta'), ['/', p('gFundido'), 2]]],
];

export const factorGeometria = ['*',
  limitar(['/', ['-', T, ['-', p('gDesde'), ['/', p('gFundido'), 2]]], ['max', 1e-9, p('gFundido')]]),
  limitar(['/', ['-', ['+', p('gHasta'), ['/', p('gFundido'), 2]], T], ['max', 1e-9, p('gFundido')]]),
];

/** Filtro de la capa base (nombres y lugares): visibles entre desde y hasta, sin fundidos. */
export const filtroBase = ['all', ['>=', T, p('desde')], ['<', T, p('hasta')]];
