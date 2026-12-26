/**
 * Lo que hace falta para editar un elemento sin tener que ver con la pantalla
 * (que está en editor.js): entender las fechas como las escribe la gente,
 * poner ids, añadir, mover y quitar páginas, saber qué idiomas quedan por
 * traducir y revisar que no falte nada antes de guardar.
 *
 * Se trabaja sobre la instantánea del elemento (ver cambios.js): `inicio` es
 * como estaba al abrir el editor y `ahora`, como va quedando. Las reglas son
 * las de herramientas/validar.py del repositorio de datos: lo que aquí se da
 * por bueno, la GitHub Action no lo rechaza.
 */

import { leerFecha, partesDeDecimal, periodo } from './fechas.js';
import { claseDe, geometriaDe, problemaDeRuta, tiemposDe } from './formas.js';
import { TABLAS } from './paquete.js';

/** Id de un elemento nuevo mientras se escribe: la suya sale del título al guardarlo (con «_», que ningún título da). */
export const SIN_ID = '_nuevo';
const PANEL_PRINCIPAL = 'principal';
/** Gestación y repercusión por defecto, en años: lo que tarda el icono en aparecer antes del inicio y en irse después del fin. */
export const DEFECTOS = { evento: [0.5, 5], desarrollo: [10, 20], persona: [0, 10], periodo: [0, 10] };
export const PRECISIONES = ['', 'decada', 'siglo', 'milenio'];
export const TIPOS_FUENTE = ['libro', 'articulo', 'web', 'usuario', 'otro'];

const lista = texto => (texto ? String(texto).split('|').map(s => s.trim()).filter(Boolean) : []);

// ── Fechas, números e ids ───────────────────────────────────────────────────

const ANTES = /\s*(a\.?\s?C\.?|a\.?\s?n\.?\s?e\.?|v\.?\s?u\.?\s?Z\.?|v\.?\s?Chr\.?|B\.?C\.?E?\.?)$/i;
const DESPUES = /\s*(d\.?\s?C\.?|n\.?\s?e\.?|u\.?\s?Z\.?|n\.?\s?Chr\.?|A\.?D\.?|C\.?E\.?)$/i;

/**
 * Una fecha como la escribe la gente (1618-5-23, 23/5/1618, 23.5.1618,
 * 44 a. C., 44 v. Chr., 44 BCE) en el formato de los datos (1618-05-23, -44).
 * Lo que no reconoce lo deja como está, y leerFecha() dirá que está mal.
 */
export function normalizarFecha(texto) {
  let t = String(texto ?? '').trim().replace(/\s+/g, ' ');
  let antes = false;
  if (ANTES.test(t)) { antes = true; t = t.replace(ANTES, ''); } else t = t.replace(DESPUES, '');
  let m;
  if ((m = /^(\d{1,2})[/.](\d{1,2})[/.](\d+)$/.exec(t))) t = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  else if ((m = /^(-?\d+)-(\d{1,2})(?:-(\d{1,2}))?$/.exec(t))) t = `${m[1]}-${m[2].padStart(2, '0')}${m[3] ? `-${m[3].padStart(2, '0')}` : ''}`;
  if (antes && t && !t.startsWith('-')) t = `-${t}`;
  return t;
}

/** La fecha de una columna (con su precisión y su ≈), null si está vacía, o un Error si no se entiende. */
export function fechaDe(fila, columna) {
  if (!fila[columna]) return null;
  try { return leerFecha(fila[columna], fila[`${columna}_precision`] || '', fila[`${columna}_aprox`] || ''); } catch (error) { return error; }
}

/** Un número para una celda: con 4 decimales como mucho. */
export const numeroComoTexto = n => (Number.isFinite(n) ? String(Math.round(n * 1e4) / 1e4) : '');

/**
 * Una latitud o una longitud para una celda: con los decimales que trae, hasta
 * 7 (un centímetro). La de un sitio que se ha pulsado en el mapa, con los que se
 * distinguen en ese `zoom`: 4 (unos 11 m) de lejos y 6 o 7 encima de una tumba.
 */
export function coordenadaComoTexto(n, zoom = Infinity) {
  const decimales = Math.min(7, Math.max(4, Math.ceil(Math.log10(512 * 2 ** zoom / 360))));
  return Number.isFinite(n) ? String(Number(n.toFixed(decimales))) : '';
}

/** «25.74, 32.60», «25,74 / 32,60» o «25.74 N 32.60 E» → {lat, lon}; null si no se entiende. */
export function leerCoordenadas(texto) {
  const m = /^\s*([-−]?\d+(?:[.,]\d+)?)\s*°?\s*([NSns])?\s*(?:[,;/]\s*|\s+)([-−]?\d+(?:[.,]\d+)?)\s*°?\s*([EWOewo])?\s*$/.exec(texto);
  if (!m) return null;
  const numero = (t, letra, negativas) => Number(t.replace(',', '.').replace('−', '-')) * (letra && negativas.includes(letra.toUpperCase()) ? -1 : 1);
  // La «O» es el este en alemán (Ost) y el oeste en español: con «O» no se adivina.
  if (m[4]?.toUpperCase() === 'O') return null;
  const lat = numero(m[1], m[2], 'S'), lon = numero(m[3], m[4], 'W');
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

/** Una id nueva a partir del título: minúsculas sin acentos, cifras y guiones, que no esté ya en `existentes`. */
export function idDesdeTitulo(titulo, existentes, porDefecto = 'elemento') {
  const base = titulo.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/œ/g, 'oe').replace(/ø/g, 'o').replace(/ł/g, 'l')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || porDefecto;
  let id = base;
  for (let n = 2; existentes.has(id); n++) id = `${base}-${n}`;
  return id;
}

// ── El elemento y sus páginas ───────────────────────────────────────────────

/** La instantánea de un elemento nuevo, con lo mínimo puesto. `zoom`: el del mapa, si `lugar` se ha pulsado en él. */
export function elementoNuevo({ idioma, tipo = 'evento', categoria, lugar, zoom }) {
  return {
    fila: {
      id: SIN_ID, tipo, categoria, impacto: '2', lat: coordenadaComoTexto(lugar.lat, zoom), lon: coordenadaComoTexto(lugar.lng, zoom),
      gestacion: String(DEFECTOS[tipo][0]), repercusion: String(DEFECTOS[tipo][1]), idioma_origen: idioma, revisado: 'si',
    },
    paneles: [{ panel_id: PANEL_PRINCIPAL, orden: '1', origen: 'usuario' }],
    textos: {}, relaciones: [], fuentes: [], imagenes: [], formas: [],
  };
}

const PANEL_SIN_ID = /^_nueva_\d+$/;
const numerar = inst => inst.paneles.forEach((p, k) => { p.orden = String(k + 1); });

/** Añade una página al final y devuelve su id (de momento; la suya sale de su título, en ponerIds). */
export function anadirPanel(inst) {
  let n = 1;
  while (inst.paneles.some(p => p.panel_id === `_nueva_${n}`)) n++;
  inst.paneles.push({ panel_id: `_nueva_${n}`, origen: 'usuario' });
  numerar(inst);
  return `_nueva_${n}`;
}

export function quitarPanel(inst, id) {
  inst.paneles = inst.paneles.filter(p => p.panel_id !== id);
  for (const clave of Object.keys(inst.textos)) if (clave.startsWith(`${id}.`)) delete inst.textos[clave];
  numerar(inst);
}

export function moverPanel(inst, id, pasos) {
  const de = inst.paneles.findIndex(p => p.panel_id === id), a = de + pasos;
  if (de < 0 || a < 0 || a >= inst.paneles.length) return;
  inst.paneles.splice(a, 0, ...inst.paneles.splice(de, 1));
  numerar(inst);
}

// ── Las formas del elemento ─────────────────────────────────────────────────

const FORMA_SIN_ID = /^_forma_\d+$/;

/** Añade una forma con esas celdas y devuelve su id (de momento; la suya sale de su nombre, en ponerIds). */
export function anadirForma(inst, celdas) {
  let n = 1;
  while (inst.formas.some(f => f.id === `_forma_${n}`)) n++;
  inst.formas.push({ ...celdas, id: `_forma_${n}` });
  return `_forma_${n}`;
}

/** Quita una forma, también de las que marcan las páginas; sus enlaces en los textos se quedan en su texto. */
export function quitarForma(inst, id) {
  inst.formas = inst.formas.filter(f => f.id !== id);
  for (const p of inst.paneles) if (p.resaltar) p.resaltar = lista(p.resaltar).filter(x => x !== id).join('|');
  const enlace = new RegExp(`\\[([^\\]\\n]*)\\]\\(forma:${id}\\)`, 'g');
  for (const [clave, texto] of Object.entries(inst.textos)) inst.textos[clave] = texto.replace(enlace, '$1');
}

/** Las páginas cuyos textos enlazan una forma. */
export const usosDeForma = (inst, id) => inst.paneles.filter(p => Object.entries(inst.textos).some(([c, t]) => c.startsWith(`${p.panel_id}.`) && t.includes(`](forma:${id})`)));

/** Marca o desmarca una forma entre las que resalta una página mientras se lee, en el orden de las formas. */
export function resaltarEnPagina(inst, panel, id, si) {
  const elegidas = new Set(lista(panel.resaltar));
  if (si) elegidas.add(id); else elegidas.delete(id);
  const propias = inst.formas.map(f => f.id); // y las que hubiera de otros elementos, detrás
  panel.resaltar = [...propias.filter(x => elegidas.has(x)), ...[...elegidas].filter(x => !propias.includes(x))].join('|');
}

/** La víspera de una fecha: el año, el mes o el día de antes, según con qué detalle esté escrita. */
export function vispera(fecha) {
  const f = leerFecha(fecha), { anio, mes, dia } = partesDeDecimal(periodo(f)[0] - (f.dia !== null ? 0.5 : f.mes !== null ? 10 : 100) / 365);
  return [String(anio), ...(f.mes !== null ? [String(mes).padStart(2, '0')] : []), ...(f.dia !== null ? [String(dia).padStart(2, '0')] : [])].join('-');
}

/**
 * Sigue una forma con otra desde una fecha: la de antes acaba la víspera y la
 * nueva, igual para empezar, sigue desde entonces hasta cuando acababa aquella.
 * Así se cuenta cómo algo crece o se mueve: la app pasa de una a otra con un
 * fundido. Devuelve la id de la nueva.
 */
export function continuarForma(inst, id, desde) {
  const forma = inst.formas.find(f => f.id === id), { hasta, ...resto } = forma;
  forma.hasta = vispera(desde);
  return anadirForma(inst, { ...resto, desde, ...(hasta ? { hasta } : {}) });
}

/**
 * Al guardar, las ids de lo que se ha añadido: la del elemento, si es nuevo
 * (y con ella, las rutas de sus imágenes y sus relaciones), y las de las
 * páginas y las formas nuevas, de sus títulos y sus nombres. Cambia `ahora`;
 * devuelve las rutas de las imágenes que han cambiado: antigua → nueva.
 * @param {Set<string>} p.existentes  las ids de los elementos que hay
 * @param {Set<string>} [p.formas]    las de todas las formas que hay, de cualquier elemento
 */
export function ponerIds(ahora, { existentes, formas = new Set(), idiomas }) {
  const titulo = (fila, celda = 'titulo') => idiomas.map(i => fila[`${celda}_${i}`]).find(Boolean) || '';
  for (const p of ahora.paneles.filter(x => PANEL_SIN_ID.test(x.panel_id))) {
    const otras = new Set(ahora.paneles.filter(x => x !== p).map(x => x.panel_id));
    const id = idDesdeTitulo(titulo(p), otras, 'pagina');
    for (const clave of Object.keys(ahora.textos).filter(k => k.startsWith(`${p.panel_id}.`))) {
      ahora.textos[`${id}.${clave.slice(p.panel_id.length + 1)}`] = ahora.textos[clave];
      delete ahora.textos[clave];
    }
    p.panel_id = id;
  }
  const rutas = new Map();
  if (ahora.fila.id === SIN_ID) {
    const id = idDesdeTitulo(titulo(ahora.fila), existentes);
    ahora.fila.id = id;
    for (const r of ahora.relaciones) for (const c of ['origen', 'destino']) if (r[c] === SIN_ID) r[c] = id;
    for (const imagen of ahora.imagenes) {
      const nueva = imagen.archivo.replace(`imagenes/${SIN_ID}/`, `imagenes/${id}/`);
      rutas.set(imagen.archivo, nueva);
      imagen.archivo = nueva;
    }
    for (const clave of Object.keys(ahora.textos)) ahora.textos[clave] = ahora.textos[clave].replaceAll(`](imagenes/${SIN_ID}/`, `](imagenes/${id}/`);
  }
  for (const f of ahora.formas.filter(x => FORMA_SIN_ID.test(x.id))) {
    const nombre = titulo(f, 'etiqueta') || `${ahora.fila.id}-${{ difusa: 'mancha' }[claseDe(f)] || claseDe(f)}`;
    const antes = f.id;
    f.id = idDesdeTitulo(nombre, new Set([...formas, ...ahora.formas.map(x => x.id)]), 'forma');
    for (const p of ahora.paneles) if (p.resaltar) p.resaltar = lista(p.resaltar).map(x => (x === antes ? f.id : x)).join('|');
    for (const clave of Object.keys(ahora.textos)) ahora.textos[clave] = ahora.textos[clave].replaceAll(`](forma:${antes})`, `](forma:${f.id})`);
  }
  return rutas;
}

/** Las rutas de las imágenes que usa un texto. */
export const imagenesDe = texto => [...String(texto || '').matchAll(/!\[[^\]]*\]\(([^)\s]+)/g)].map(m => m[1]);

// ── Idiomas ─────────────────────────────────────────────────────────────────

/** Los idiomas en que está un elemento (su fila de elementos.csv): los que tienen título o resumen. */
export const idiomasDeFila = (fila, idiomas) => idiomas.filter(i => fila[`titulo_${i}`] || fila[`resumen_${i}`]);
/** Lo mismo, para un elemento del modelo. */
export const idiomasDe = (elemento, cfg) => idiomasDeFila(elemento.fila, cfg.idiomas.map(i => i.codigo));

/** Los idiomas marcados en una fila (de un elemento o de una página): los que faltan o no están al día. */
export const porTraducirDe = fila => lista(fila?.por_traducir);
/** Si a un elemento del modelo le queda algo por traducir: marcado al cambiarlo, o porque está solo en algún idioma. */
export const tienePorTraducir = (elemento, idiomas) => Boolean([elemento, ...elemento.paneles].some(x => x.fila.por_traducir) || idiomasDeFila(elemento.fila, idiomas).length < idiomas.length);

// Los textos de una fuente o de una imagen que pueden ser los mismos en todos los idiomas o ir en cada uno (desde el esquema 14).

/**
 * En qué celda se escribe uno en un idioma. Un título, un autor o una licencia no suelen traducirse: van en un solo
 * texto para todos, salvo que ya estén por idiomas (los de Claude que llevan una frase). La nota de una fuente es una
 * frase: siempre en la de su idioma.
 */
export function celdaComun(fila, columna, idioma) {
  const suya = `${columna}_${idioma}`;
  if (columna === 'nota' || fila[suya]) return suya;
  return !fila[columna] && Object.keys(fila).some(c => c.startsWith(`${columna}_`) && fila[c]) ? suya : columna;
}

/**
 * La nota de una fuente de antes del esquema 14 es la misma en todos los
 * idiomas. Al escribir la de uno (`nueva`), esa queda como la del idioma del
 * elemento; si lo que se hace es borrarla, se va de todos.
 */
export function separarNota(fuente, origen, nueva) {
  if (nueva.trim() && origen && !fuente[`nota_${origen}`]) fuente[`nota_${origen}`] = fuente.nota;
  delete fuente.nota;
}

/** Una fuente en la que no se ha escrito nada. */
export const enBlanco = fuente => !Object.entries(fuente).some(([c, v]) => c !== 'orden' && c !== 'tipo' && String(v ?? '').trim());

const NOTA = /^:::(nota|nota-traducida)[ \t]*$/gm;
export const cuantasNotas = texto => (String(texto || '').match(NOTA) || []).length;

/** Los textos por idiomas de las fuentes y las imágenes de `inst` que siguen en `ahora` (quitar una no deja nada por traducir). */
function textosComunes(inst, ahora, idioma) {
  // Una fuente no tiene id: es la misma si lo es su dirección o su referencia, aunque sea en un solo idioma.
  const misma = (f, g) => Object.keys(f).some(c => /^(archivo|url|referencia)/.test(c) && f[c] && f[c] === g[c]);
  return ['fuentes', 'imagenes'].flatMap(tabla => (inst[tabla] || []).filter(f => (ahora[tabla] || []).some(g => misma(f, g))).map(f => TABLAS[tabla].comunes
    // Una nota de las de antes, sin idioma, es del idioma en que se escribió el elemento.
    .map(c => f[`${c}_${idioma}`] || (c === 'nota' && idioma === inst.fila.idioma_origen ? f.nota : '')).filter(Boolean).join(' · ')).filter(Boolean).sort());
}

/**
 * Los textos de una fila en un idioma, juntos, para ver si han cambiado.
 * `unica`: el elemento tenía o tiene una sola página; `ahora`: cómo queda.
 */
function textosDe(inst, panel, idioma, unica, ahora) {
  if (!inst) return '';
  const fila = panel ? inst.paneles.find(p => p.panel_id === panel) : inst.fila;
  const suyos = ['titulo', 'resumen', 'fecha_epoca'].map(c => fila?.[`${c}_${idioma}`] || '');
  // El título de la única página es el del elemento: ya cuenta en la fila del elemento.
  if (panel && unica && suyos[0] === inst.fila[`titulo_${idioma}`]) suyos[0] = '';
  if (panel) suyos.push((inst.textos[`${panel}.${idioma}`] || '').trim());
  else {
    suyos.push(...inst.relaciones.map(r => (r[`nota_${idioma}`] ? `${r.origen}|${r.destino}|${r.tipo}: ${r[`nota_${idioma}`]}` : '')).filter(Boolean).sort());
    suyos.push(...(inst.formas || []).map(f => (f[`etiqueta_${idioma}`] ? `${f.id}: ${f[`etiqueta_${idioma}`]}` : '')).filter(Boolean).sort());
    suyos.push(...textosComunes(inst, ahora, idioma));
  }
  return suyos.join('\n¶\n');
}

/**
 * Qué queda por traducir después de lo que se ha escrito en esta sesión, fila
 * a fila (el elemento, con '' como panel, y cada página).
 *
 * Si en una fila se ha cambiado el texto de un idioma que estaba al día, los
 * demás idiomas del elemento que no se han tocado dejan de estarlo; si se ha
 * cambiado el de uno que estaba por traducir, o se ha escrito en uno que no
 * tenía, es que se acaba de traducir. Y el que no tiene texto (en una página
 * nueva), o no las mismas notas, está siempre por traducir.
 *
 * @returns {{panel: string, marcas: string[], opcionales: string[], obligadas: string[]}[]}
 *   `marcas`, como quedan; `opcionales`, las que pone esta sesión y se pueden
 *   quitar (si solo se ha corregido una errata); `obligadas`, las que no.
 */
export function pendientesDe(inicio, ahora, { idiomas, idioma }) {
  const suyos = idiomasDeFila(ahora.fila, idiomas), unica = [inicio, ahora].some(inst => inst?.paneles.length === 1);
  return ['', ...ahora.paneles.map(p => p.panel_id)].map(panel => {
    const fila = panel ? ahora.paneles.find(p => p.panel_id === panel) : ahora.fila;
    const antes = porTraducirDe(panel ? inicio?.paneles.find(p => p.panel_id === panel) : inicio?.fila);
    const tocados = suyos.filter(i => textosDe(inicio, panel, i, unica, ahora) !== textosDe(ahora, panel, i, unica, ahora));
    const tenia = i => /[^\n¶]/.test(textosDe(inicio, panel, i, unica, ahora));
    const cambiados = tocados.filter(i => !antes.includes(i) && tenia(i)); // estaban al día, y han cambiado
    const falta = i => !fila[`titulo_${i}`] || (panel ? !(ahora.textos[`${panel}.${i}`] || '').trim() : !fila[`resumen_${i}`]);
    // El idioma que manda en esta fila: el que se acaba de escribir o, si solo se ha traducido, uno que estuviera al día.
    const referencia = [...(cambiados.includes(idioma) ? [idioma] : cambiados), ...suyos.filter(i => !antes.includes(i) && tenia(i)), idioma, ...tocados].find(i => suyos.includes(i) && !falta(i));
    const notas = i => (panel ? cuantasNotas(ahora.textos[`${panel}.${i}`]) : 0);
    const obligadas = suyos.filter(i => falta(i) || (referencia && i !== referencia && notas(i) !== notas(referencia)));
    const siguen = antes.filter(i => suyos.includes(i) && !tocados.includes(i));
    const opcionales = cambiados.length ? suyos.filter(i => !tocados.includes(i) && !antes.includes(i) && !obligadas.includes(i)) : [];
    return { panel, marcas: suyos.filter(i => obligadas.includes(i) || siguen.includes(i) || opcionales.includes(i)), opcionales, obligadas };
  });
}

/**
 * Escribe en `ahora` las marcas de «por traducir», menos las opcionales de los
 * idiomas de `sinMarcar` (solo era una errata), y quién ha escrito cada texto:
 * uno de Claude que has cambiado pasa a «retocado».
 */
function marcar(inicio, ahora, { idiomas, idioma, sinMarcar = new Set() }) {
  for (const { panel, marcas, opcionales } of pendientesDe(inicio, ahora, { idiomas, idioma })) {
    const fila = panel ? ahora.paneles.find(p => p.panel_id === panel) : ahora.fila;
    fila.por_traducir = marcas.filter(i => !(opcionales.includes(i) && sinMarcar.has(i))).join('|');
    const cambiado = panel && idiomas.some(i => (inicio?.textos[`${panel}.${i}`] || '').trim() !== (ahora.textos[`${panel}.${i}`] || '').trim());
    if (cambiado && fila.origen === 'claude') fila.origen = 'retocado';
  }
}

// ── Revisar antes de guardar ────────────────────────────────────────────────

/** Si los bloques ``` y ::: de un texto están bien cerrados. */
function bloquesCerrados(texto) {
  if ((texto.match(/```/g) || []).length % 2) return false;
  let abierto = false;
  for (const linea of texto.split('\n')) {
    if (/^:::(nota|nota-traducida)\s*$/.test(linea)) { if (abierto) return false; abierto = true; } else if (/^:::\s*$/.test(linea)) abierto = false;
  }
  return !abierto;
}

/**
 * Lo que falta o está mal, con las reglas del validador de los datos.
 * `imagenes`: las rutas de todas las que hay en los datos; un texto puede usar la de otro elemento.
 * @returns {{pestana: string, campo: string, panel?: string, indice?: number, idioma?: string, clave: string, datos?: object}[]}
 *   dónde está cada problema, y la clave de interfaz.csv que lo dice
 */
function revisar(inicio, inst, { idioma, idiomas, categorias, imagenes = [] }) {
  const problemas = [];
  const mal = (pestana, campo, clave, resto = {}) => problemas.push({ pestana, campo, clave, ...resto });
  const { fila } = inst;
  const vacio = v => !String(v ?? '').trim();
  const primeroElActual = [idioma, ...idiomas.filter(i => i !== idioma)];

  // Tiene que haber al menos un idioma con el título y el resumen; en los que ya los tenían, no se pueden borrar; y
  // si hay algo escrito en un idioma, también ahí.
  if (!idiomas.some(i => fila[`titulo_${i}`] && fila[`resumen_${i}`])) mal('datos', vacio(fila[`titulo_${idioma}`]) ? 'titulo' : 'resumen', 'editor.mal_falta', { idioma });
  else {
    for (const i of primeroElActual) {
      const escrito = inst.paneles.some(p => p[`titulo_${i}`] || inst.textos[`${p.panel_id}.${i}`]);
      for (const c of ['titulo', 'resumen']) {
        if (vacio(fila[`${c}_${i}`]) && (inicio?.fila[`${c}_${i}`] || (escrito && !idiomasDeFila(fila, [i]).length))) mal('datos', c, 'editor.mal_falta', { idioma: i });
      }
    }
  }
  if (!categorias.has(fila.categoria)) mal('datos', 'categoria', 'editor.mal_falta');
  const [empieza, acaba] = ['inicio', 'fin'].map(c => fechaDe(fila, c));
  if (!empieza) mal('datos', 'inicio', 'editor.mal_falta');
  if (empieza instanceof Error) mal('datos', 'inicio', 'editor.fecha_mal');
  if (acaba instanceof Error) mal('datos', 'fin', 'editor.fecha_mal');
  const buena = f => f && !(f instanceof Error);
  if (buena(empieza) && buena(acaba) && periodo(acaba)[1] <= periodo(empieza)[0]) mal('datos', 'fin', 'editor.fin_antes');
  if (vacio(fila.lat) || vacio(fila.lon) || !(Math.abs(fila.lat) <= 90 && Math.abs(fila.lon) <= 180)) mal('datos', 'lugar', 'editor.lugar_mal');
  for (const c of ['gestacion', 'repercusion']) if (fila[c] && !(Number(fila[c]) >= 0)) mal('datos', c, 'editor.numero_mal');

  const rutas = new Set([...imagenes, ...inst.imagenes.map(i => i.archivo)]);
  for (const p of inst.paneles) {
    const panel = p.panel_id, textos = Object.entries(inst.textos).filter(([k, t]) => k.startsWith(`${panel}.`) && t.trim());
    const enteros = textos.filter(([k]) => p[`titulo_${k.slice(panel.length + 1)}`]);
    if (!enteros.length) mal('textos', vacio(p[`titulo_${idioma}`]) ? 'panel_titulo' : 'texto', 'editor.mal_falta', { panel, idioma });
    else {
      const antes = inicio?.paneles.find(x => x.panel_id === panel);
      for (const i of primeroElActual) {
        if (antes?.[`titulo_${i}`] && vacio(p[`titulo_${i}`])) mal('textos', 'panel_titulo', 'editor.mal_falta', { panel, idioma: i });
        if (inicio?.textos[`${panel}.${i}`] && vacio(inst.textos[`${panel}.${i}`])) mal('textos', 'texto', 'editor.texto_vacio', { panel, idioma: i });
      }
    }
    const [desde, hasta] = ['desde', 'hasta'].map(c => fechaDe(p, c));
    if (desde instanceof Error) mal('textos', 'desde', 'editor.fecha_mal', { panel });
    if (hasta instanceof Error) mal('textos', 'hasta', 'editor.fecha_mal', { panel });
    if (buena(desde) && buena(hasta) && periodo(hasta)[1] <= periodo(desde)[0]) mal('textos', 'hasta', 'editor.fin_antes', { panel });
    for (const [clave, texto] of textos) {
      const enIdioma = { panel, idioma: clave.slice(panel.length + 1) };
      if (!bloquesCerrados(texto)) mal('textos', 'texto', 'editor.bloque_mal', enIdioma);
      for (const ruta of imagenesDe(texto)) {
        if (/^https?:/.test(ruta)) mal('textos', 'texto', 'editor.imagen_externa', enIdioma);
        else if (!rutas.has(ruta)) mal('textos', 'texto', 'editor.imagen_falta', { ...enIdioma, datos: { ruta } });
      }
    }
  }
  const falta = (f, c) => [f[c], ...idiomas.map(i => f[`${c}_${i}`])].every(vacio); // ni en un texto para todos ni en ningún idioma
  inst.fuentes.forEach((f, indice) => {
    if (falta(f, 'referencia')) mal('fuentes', 'referencia', 'editor.mal_falta', { indice });
    if (f.url && !/^https?:\/\//.test(f.url)) mal('fuentes', 'url', 'editor.url_mal', { indice });
  });
  inst.imagenes.forEach((f, indice) => {
    for (const c of ['autor', 'licencia']) if (falta(f, c)) mal('imagenes', c, 'editor.mal_falta', { indice });
    if (f.fuente_url && !/^https?:\/\//.test(f.fuente_url)) mal('imagenes', 'fuente_url', 'editor.url_mal', { indice });
  });
  inst.formas.forEach((f, indice) => {
    const [desde, hasta] = ['desde', 'hasta'].map(c => fechaDe(f, c));
    if (desde instanceof Error) mal('formas', 'desde', 'editor.fecha_mal', { indice });
    if (hasta instanceof Error) mal('formas', 'hasta', 'editor.fecha_mal', { indice });
    if (buena(desde) && buena(hasta) && periodo(hasta)[1] <= periodo(desde)[0]) mal('formas', 'hasta', 'editor.fin_antes', { indice });
    const km = Number(String(f.difusa ?? '').replace(',', '.'));
    if (f.difusa && !['si', 'no'].includes(f.difusa) && !(km > 0 && km <= 500)) mal('formas', 'difusa', 'editor.numero_mal', { indice });
    const problema = f.tiempos && problemaDeRuta(tiemposDe(f));
    if (problema) mal('formas', `tiempo-${problema.punto}`, { fecha: 'editor.fecha_mal', falta: 'formas.mal_extremos', orden: 'formas.mal_orden' }[problema.motivo], { indice });
    if (!geometriaDe(f)) mal('formas', 'geometria', 'formas.mal_vacia', { indice });
  });
  return problemas;
}

/**
 * Un elemento de una sola página no pide un título para ella (es el del
 * elemento, y no se ve) ni un texto (sin él, enseña el resumen). Se rellenan
 * en los idiomas que tiene el elemento, y el título sigue al del elemento
 * mientras era el mismo.
 */
function completarPaneles(inicio, ahora, idiomas) {
  if (ahora.paneles.length !== 1) return;
  const [panel] = ahora.paneles;
  const antes = inicio?.paneles.find(p => p.panel_id === panel.panel_id);
  for (const i of idiomas) {
    const titulo = ahora.fila[`titulo_${i}`];
    if (titulo && (!panel[`titulo_${i}`] || (panel[`titulo_${i}`] === antes?.[`titulo_${i}`] && antes[`titulo_${i}`] === inicio?.fila[`titulo_${i}`]))) panel[`titulo_${i}`] = titulo;
  }
  const conTexto = Object.entries(ahora.textos).some(([k, t]) => k.startsWith(`${panel.panel_id}.`) && t.trim());
  if (!conTexto) for (const i of idiomas) if (ahora.fila[`resumen_${i}`]) ahora.textos[`${panel.panel_id}.${i}`] = ahora.fila[`resumen_${i}`];
}

/** La instantánea sin espacios sueltos, sin celdas vacías, sin restos de una fecha borrada y sin fuentes en blanco. */
function limpiar(inst) {
  const celdas = fila => Object.fromEntries(Object.entries(fila).map(([c, v]) => [c, String(v ?? '').trim()])
    .filter(([c, v]) => v !== '' && !(/_(precision|aprox)$/.test(c) && !fila[c.replace(/_(precision|aprox)$/, '')])));
  return {
    fila: celdas(inst.fila), paneles: inst.paneles.map(celdas), relaciones: inst.relaciones.map(celdas), imagenes: inst.imagenes.map(celdas),
    fuentes: inst.fuentes.map(celdas).filter(f => !enBlanco(f)), formas: inst.formas.map(celdas),
    textos: Object.fromEntries(Object.entries(inst.textos).map(([k, t]) => [k, t.replace(/\r\n?/g, '\n').trim()]).filter(([, t]) => t)),
  };
}

/**
 * Lo escrito en el editor, listo para guardar (en una copia): las páginas
 * completas, las fuentes numeradas y las marcas de «por traducir» puestas.
 * `problemas` dice lo que falta: con alguno, no se puede guardar. Las ids de lo
 * nuevo se ponen al final, con ponerIds().
 */
export function preparar(inicio, borrador, { idiomas, idioma, categorias, imagenes, sinMarcar }) {
  const ahora = limpiar(borrador);
  completarPaneles(inicio, ahora, idiomas);
  const contenido = fuentes => JSON.stringify(fuentes.map(({ orden, ...f }) => f));
  if (contenido(ahora.fuentes) !== contenido(inicio?.fuentes || [])) ahora.fuentes.forEach((f, k) => { f.orden = String(k + 1); });
  marcar(inicio, ahora, { idiomas, idioma, sinMarcar });
  return { ahora: limpiar(ahora), problemas: revisar(inicio, ahora, { idioma, idiomas, categorias, imagenes }) };
}
