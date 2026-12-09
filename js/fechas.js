/**
 * Fechas: lectura, conversión a años decimales, formato en cada idioma y
 * calendarios de la época.
 *
 * Dos numeraciones de años conviven aquí:
 *   - la histórica, la de los datos y la que se muestra: ..., -2, -1, 1, 2, ...
 *     (sin año 0; -44 es el 44 a. C.);
 *   - la astronómica, la que usa el motor de tiempo: ..., -1, 0, 1, 2, ...
 *     (el 1 a. C. es el año 0), porque así la resta de fechas no tiene saltos.
 *
 * Un "año decimal" es un año astronómico con fracción: 1789.53 es un momento
 * de julio de 1789. Todas las fechas son del calendario gregoriano
 * (proléptico antes de 1582), como dice el esquema.
 */

// ── Numeración de años ────────────────────────────────────────────────────

/** Año histórico (sin año 0) → año astronómico. */
export const astro = h => (h > 0 ? h : h + 1);

/** Año astronómico → año histórico. */
export const historico = a => (a > 0 ? a : a - 1);

const mod = (n, d) => ((n % d) + d) % d;
const esBisiesto = a => (mod(a, 4) === 0 && mod(a, 100) !== 0) || mod(a, 400) === 0;
const diasAnio = a => (esBisiesto(a) ? 366 : 365);
const DIAS_MES = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const diasMes = (a, m) => (m === 2 && esBisiesto(a) ? 29 : DIAS_MES[m - 1]);
const diasAntesDeMes = (a, m) => { let s = 0; for (let i = 1; i < m; i++) s += diasMes(a, i); return s; };

// ── Lectura ───────────────────────────────────────────────────────────────

const PRECISIONES = ['', 'decada', 'siglo', 'milenio'];

/**
 * Lee una fecha del esquema con su precisión y su marca de aproximada.
 * Lanza un Error con un mensaje claro si la fecha no es válida.
 * @returns {{anio: number, mes: number|null, dia: number|null, precision: string, aprox: boolean}}
 */
export function leerFecha(texto, precision = '', aprox = '') {
  const m = /^(-?)(\d+)(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(texto.trim());
  if (!m) throw new Error(`fecha mal escrita: «${texto}»`);
  const anio = Number(m[2]) * (m[1] ? -1 : 1);
  const mes = m[3] ? Number(m[3]) : null;
  const dia = m[4] ? Number(m[4]) : null;
  if (anio === 0) throw new Error('no existe el año 0');
  if (mes !== null && (mes < 1 || mes > 12)) throw new Error(`mes no válido en «${texto}»`);
  if (dia !== null && (dia < 1 || dia > diasMes(astro(anio), mes))) throw new Error(`día no válido en «${texto}»`);
  if (!PRECISIONES.includes(precision)) throw new Error(`precisión no válida: «${precision}»`);
  if (precision && mes !== null) throw new Error(`con precisión «${precision}» la fecha debe ser solo un año`);
  return { anio, mes, dia, precision, aprox: aprox === 'si' };
}

// ── Periodos en años decimales ────────────────────────────────────────────

/** Primer y último año históricos del periodo (década, siglo o milenio) que contiene el año h. */
function limitesPeriodo(h, tamano) {
  if (tamano === 10) {
    const d = Math.floor(Math.abs(h) / 10) * 10;
    if (h > 0) return [Math.max(d, 1), d + 9];
    return [-(d + 9), -Math.max(d, 1)];
  }
  const n = Math.ceil(Math.abs(h) / tamano);
  return h > 0 ? [(n - 1) * tamano + 1, n * tamano] : [-n * tamano, -((n - 1) * tamano + 1)];
}

const TAMANO_PERIODO = { decada: 10, siglo: 100, milenio: 1000 };

/**
 * Intervalo [inicio, fin) que cubre una fecha según su precisión, en años
 * decimales: el día entero, el mes entero, el año, o el periodo.
 */
export function periodo(f) {
  if (f.precision) {
    const [h1, h2] = limitesPeriodo(f.anio, TAMANO_PERIODO[f.precision]);
    return [astro(h1), astro(h2) + 1];
  }
  const a = astro(f.anio);
  if (f.dia !== null) {
    const inicio = a + (diasAntesDeMes(a, f.mes) + f.dia - 1) / diasAnio(a);
    return [inicio, inicio + 1 / diasAnio(a)];
  }
  if (f.mes !== null) {
    const antes = diasAntesDeMes(a, f.mes);
    return [a + antes / diasAnio(a), a + (antes + diasMes(a, f.mes)) / diasAnio(a)];
  }
  return [a, a + 1];
}

/** Año decimal → {anio (histórico), mes, dia}. */
export function partesDeDecimal(t) {
  const a = Math.floor(t);
  const total = diasAnio(a);
  const dia = Math.min(total - 1, Math.floor((t - a) * total));
  let mes = 1, acumulado = 0;
  while (mes < 12 && acumulado + diasMes(a, mes) <= dia) { acumulado += diasMes(a, mes); mes++; }
  return { anio: historico(a), mes, dia: dia - acumulado + 1 };
}

/** Año decimal en que empieza un día concreto (año histórico). */
export function decimalDeDia(anio, mes, dia) {
  return periodo({ anio, mes, dia, precision: '' })[0];
}

// ── Formato ───────────────────────────────────────────────────────────────

/** Año sin signo, con separador de miles a partir de 10 000 (100 000, no 100000). */
export function textoAnio(h) {
  const n = String(Math.abs(Math.round(h)));
  return n.length > 4 ? n.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') : n;
}

function romano(n) {
  const tabla = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let salida = '';
  for (const [valor, letras] of tabla) while (n >= valor) { salida += letras; n -= valor; }
  return salida;
}

function ordinalIngles(n) {
  const resto100 = n % 100;
  if (resto100 >= 11 && resto100 <= 13) return `${n}th`;
  return n + ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
}

/** Número de siglo o milenio en el estilo del idioma: XVIII, 18th o 18. */
function numeral(n, cfg) {
  const estilo = cfg.t('fecha.numeral');
  if (estilo === 'romano') return romano(n);
  if (estilo === 'ordinal') return ordinalIngles(n);
  return String(n);
}

const conEra = (texto, h, cfg, eraComun) => {
  if (h < 0) return `${texto} ${cfg.t('era.antes')}`;
  if (eraComun) return `${texto} ${cfg.t('era.despues')}`;
  return texto;
};

/**
 * Escribe una fecha según su precisión, sin la marca ≈.
 * @param {object} opciones
 * @param {boolean} [opciones.era=true]   añadir la era a los años antes de Cristo
 * @param {boolean} [opciones.eraComun]   añadir también la era a los años después de Cristo
 */
export function formatearFecha(f, cfg, { era = true, eraComun = false } = {}) {
  const h = f.anio;
  let texto;
  if (f.precision === 'milenio') texto = cfg.t('fecha.milenio', { n: numeral(Math.ceil(Math.abs(h) / 1000), cfg) });
  else if (f.precision === 'siglo') texto = cfg.t('fecha.siglo', { n: numeral(Math.ceil(Math.abs(h) / 100), cfg) });
  else if (f.precision === 'decada') texto = cfg.t('fecha.decada', { a: textoAnio(Math.floor(Math.abs(h) / 10) * 10) });
  else if (f.dia !== null) texto = cfg.t('fecha.dia', { d: f.dia, mes: cfg.t(`mes.${f.mes}`), a: textoAnio(h) });
  else if (f.mes !== null) texto = cfg.t('fecha.mes', { mes: cfg.t(`mes.${f.mes}`), a: textoAnio(h) });
  else texto = textoAnio(h);
  return era ? conEra(texto, h, cfg, eraComun) : texto;
}

/**
 * Escribe una fecha o un rango de fechas con sus marcas ≈.
 * "9500–8000 a. C." lleva la era una sola vez; "27 a. C. – 14 d. C." la lleva
 * en los dos lados porque cruza el cambio de era.
 */
export function formatearRango(desde, hasta, cfg) {
  const aprox = cfg.t('fecha.aprox');
  if (!hasta || (hasta.anio === desde.anio && hasta.mes === desde.mes && hasta.dia === desde.dia && hasta.precision === desde.precision)) {
    return (desde.aprox ? `${aprox} ` : '') + formatearFecha(desde, cfg);
  }
  const cruzaEra = desde.anio < 0 && hasta.anio > 0;
  const sinEraDesde = formatearFecha(desde, cfg, { era: false });
  const sinEraHasta = formatearFecha(hasta, cfg, { era: false });
  let textoDesde, textoHasta;
  if (cruzaEra) {
    textoDesde = formatearFecha(desde, cfg);
    textoHasta = formatearFecha(hasta, cfg, { eraComun: true });
  } else {
    textoDesde = sinEraDesde;
    textoHasta = formatearFecha(hasta, cfg);
  }
  const ambasAprox = desde.aprox && hasta.aprox;
  if (!ambasAprox) {
    if (desde.aprox) textoDesde = `${aprox} ${textoDesde}`;
    if (hasta.aprox) textoHasta = `${aprox} ${textoHasta}`;
  }
  const largo = cruzaEra || /\s/.test(sinEraDesde) || /\s/.test(sinEraHasta) || (!ambasAprox && (desde.aprox || hasta.aprox));
  const rango = cfg.t(largo ? 'fecha.rango_largo' : 'fecha.rango', { desde: textoDesde, hasta: textoHasta });
  return ambasAprox ? `${aprox} ${rango}` : rango;
}

/** Escribe un año decimal con la resolución del deslizador: 'd' (día), 'm' (mes) o 'y' (año). */
export function formatearDecimal(t, unidad, cfg) {
  const { anio, mes, dia } = partesDeDecimal(t);
  if (unidad === 'd') return formatearFecha({ anio, mes, dia, precision: '' }, cfg);
  if (unidad === 'm') {
    const texto = formatearFecha({ anio, mes, dia: null, precision: '' }, cfg);
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  }
  return formatearFecha({ anio, mes: null, dia: null, precision: '' }, cfg);
}

// ── Calendarios de la época ───────────────────────────────────────────────
// Se calculan a partir del número de día juliano (JDN), un contador de días
// que no depende de ningún calendario. Solo tienen sentido con fechas de día.

const floor = Math.floor;

function jdnDeGregoriano(a, m, d) {
  const x = floor((14 - m) / 12), y = a + 4800 - x, mm = m + 12 * x - 3;
  return d + floor((153 * mm + 2) / 5) + 365 * y + floor(y / 4) - floor(y / 100) + floor(y / 400) - 32045;
}

function julianoDeJdn(jdn) {
  const c = jdn + 32082, d = floor((4 * c + 3) / 1461), e = c - floor(1461 * d / 4), m = floor((5 * e + 2) / 153);
  return { a: d - 4800 + floor(m / 10), m: m + 3 - 12 * floor(m / 10), d: e - floor((153 * m + 2) / 5) + 1 };
}

// Calendario republicano francés: primer día (1 de vendimiario) de cada año,
// del I (1792) al XIV (1805), según la regla del equinoccio que se usó de verdad.
const INICIOS_REPUBLICANO = [[1792, 22], [1793, 22], [1794, 22], [1795, 23], [1796, 22], [1797, 22], [1798, 22],
  [1799, 23], [1800, 23], [1801, 23], [1802, 23], [1803, 24], [1804, 23], [1805, 23]].map(([a, d]) => jdnDeGregoriano(a, 9, d));
const FIN_REPUBLICANO = jdnDeGregoriano(1806, 1, 1); // abolido desde el 1 de enero de 1806

function republicano(jdn, cfg) {
  if (jdn < INICIOS_REPUBLICANO[0] || jdn >= FIN_REPUBLICANO) return null;
  let i = INICIOS_REPUBLICANO.length - 1;
  while (jdn < INICIOS_REPUBLICANO[i]) i--;
  const diaDelAnio = jdn - INICIOS_REPUBLICANO[i];
  const anio = romano(i + 1);
  if (diaDelAnio >= 360) return cfg.t('republicano.complementario', { d: diaDelAnio - 359, a: anio });
  return cfg.t('republicano.fecha', { d: (diaDelAnio % 30) + 1, mes: cfg.t(`republicano.mes.${floor(diaDelAnio / 30) + 1}`), a: anio });
}

function cuentaLargaMaya(jdn) {
  let dias = jdn - 584283; // correlación GMT: 13.0.0.0.0 = 11 de agosto de 3114 a. C.
  if (dias < 0) return null;
  const partes = [144000, 7200, 360, 20].map(tamano => { const n = floor(dias / tamano); dias -= n * tamano; return n; });
  return [...partes, dias].join('.');
}

/** Formatea con el calendario de otro sistema que trae el navegador (hebreo, islámico…). */
function conIntl(a, m, d, calendario, cfg) {
  const fecha = new Date(Date.UTC(2000, 0, 1));
  fecha.setUTCFullYear(a, m - 1, d);
  try {
    return new Intl.DateTimeFormat(cfg.idioma, { calendar: calendario, year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(fecha);
  } catch {
    return null;
  }
}

/**
 * La misma fecha en otro calendario ("25 de diciembre de 1642" en el juliano),
 * o null si no se puede calcular. Solo funciona con fechas de día. El texto
 * libre de fecha_epoca_* tiene prioridad (lo decide quien llama a esta función).
 */
export function fechaEnCalendario(f, calendarioId, cfg) {
  if (!calendarioId || f.dia === null || f.precision) return null;
  const a = astro(f.anio);
  if (a < -4000) return null;
  const jdn = jdnDeGregoriano(a, f.mes, f.dia);
  let texto = null;
  if (calendarioId === 'juliano') {
    const j = julianoDeJdn(jdn);
    texto = formatearFecha({ anio: historico(j.a), mes: j.m, dia: j.d, precision: '' }, cfg);
  } else if (calendarioId === 'hebreo') texto = conIntl(a, f.mes, f.dia, 'hebrew', cfg);
  else if (calendarioId === 'islamico') texto = conIntl(a, f.mes, f.dia, 'islamic-civil', cfg);
  else if (calendarioId === 'republicano_frances') texto = republicano(jdn, cfg);
  else if (calendarioId === 'maya_cuenta_larga') texto = cuentaLargaMaya(jdn);
  return texto || null;
}
