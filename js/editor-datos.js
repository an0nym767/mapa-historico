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

import { leerFecha, periodo } from './fechas.js';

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

/** Un número para una celda: con 4 decimales como mucho (en unas coordenadas, unos 11 m). */
export const numeroComoTexto = n => (Number.isFinite(n) ? String(Math.round(n * 1e4) / 1e4) : '');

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

/** La instantánea de un elemento nuevo, con lo mínimo puesto. */
export function elementoNuevo({ idioma, tipo = 'evento', categoria, lugar }) {
  return {
    fila: {
      id: SIN_ID, tipo, categoria, impacto: '2', lat: numeroComoTexto(lugar.lat), lon: numeroComoTexto(lugar.lng),
      gestacion: String(DEFECTOS[tipo][0]), repercusion: String(DEFECTOS[tipo][1]), idioma_origen: idioma, revisado: 'si',
    },
    paneles: [{ panel_id: PANEL_PRINCIPAL, orden: '1', origen: 'usuario' }],
    textos: {}, relaciones: [], fuentes: [], imagenes: [],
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

/**
 * Al guardar, las ids de lo que se ha añadido: la del elemento, si es nuevo
 * (y con ella, las rutas de sus imágenes y sus relaciones), y las de las
 * páginas nuevas, de sus títulos. Cambia `ahora`; devuelve las rutas de las
 * imágenes que han cambiado: antigua → nueva.
 */
export function ponerIds(ahora, { existentes, idiomas }) {
  const titulo = fila => idiomas.map(i => fila[`titulo_${i}`]).find(Boolean) || '';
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

const NOTA = /^:::(nota|nota-traducida)[ \t]*$/gm;
export const cuantasNotas = texto => (String(texto || '').match(NOTA) || []).length;

/** Los textos de una fila en un idioma, juntos, para ver si han cambiado. */
function textosDe(inst, panel, idioma) {
  if (!inst) return '';
  const fila = panel ? inst.paneles.find(p => p.panel_id === panel) : inst.fila;
  const suyos = ['titulo', 'resumen', 'fecha_epoca'].map(c => fila?.[`${c}_${idioma}`] || '');
  // El título de la única página es el del elemento: ya cuenta en la fila del elemento.
  if (panel && inst.paneles.length === 1 && suyos[0] === inst.fila[`titulo_${idioma}`]) suyos[0] = '';
  if (panel) suyos.push((inst.textos[`${panel}.${idioma}`] || '').trim());
  else suyos.push(...inst.relaciones.map(r => (r[`nota_${idioma}`] ? `${r.origen}|${r.destino}|${r.tipo}: ${r[`nota_${idioma}`]}` : '')).filter(Boolean).sort());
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
  const suyos = idiomasDeFila(ahora.fila, idiomas);
  return ['', ...ahora.paneles.map(p => p.panel_id)].map(panel => {
    const fila = panel ? ahora.paneles.find(p => p.panel_id === panel) : ahora.fila;
    const antes = porTraducirDe(panel ? inicio?.paneles.find(p => p.panel_id === panel) : inicio?.fila);
    const tocados = suyos.filter(i => textosDe(inicio, panel, i) !== textosDe(ahora, panel, i));
    const tenia = i => /[^\n¶]/.test(textosDe(inicio, panel, i));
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
 * @returns {{pestana: string, campo: string, panel?: string, indice?: number, idioma?: string, clave: string, datos?: object}[]}
 *   dónde está cada problema, y la clave de interfaz.csv que lo dice
 */
function revisar(inicio, inst, { idioma, idiomas, categorias }) {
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

  const rutas = new Set(inst.imagenes.map(i => i.archivo));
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
  inst.fuentes.forEach((f, indice) => {
    if (vacio(f.referencia)) mal('fuentes', 'referencia', 'editor.mal_falta', { indice });
    if (f.url && !/^https?:\/\//.test(f.url)) mal('fuentes', 'url', 'editor.url_mal', { indice });
  });
  inst.imagenes.forEach((f, indice) => {
    for (const c of ['autor', 'licencia']) if (vacio(f[c])) mal('imagenes', c, 'editor.mal_falta', { indice });
    if (f.fuente_url && !/^https?:\/\//.test(f.fuente_url)) mal('imagenes', 'fuente_url', 'editor.url_mal', { indice });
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
    fuentes: inst.fuentes.map(celdas).filter(f => Object.keys(f).some(c => c !== 'orden' && c !== 'tipo')),
    textos: Object.fromEntries(Object.entries(inst.textos).map(([k, t]) => [k, t.replace(/\r\n?/g, '\n').trim()]).filter(([, t]) => t)),
  };
}

/**
 * Lo escrito en el editor, listo para guardar (en una copia): las páginas
 * completas, las fuentes numeradas y las marcas de «por traducir» puestas.
 * `problemas` dice lo que falta: con alguno, no se puede guardar. Las ids de lo
 * nuevo se ponen al final, con ponerIds().
 */
export function preparar(inicio, borrador, { idiomas, idioma, categorias, sinMarcar }) {
  const ahora = limpiar(borrador);
  completarPaneles(inicio, ahora, idiomas);
  const contenido = fuentes => JSON.stringify(fuentes.map(({ orden, ...f }) => f));
  if (contenido(ahora.fuentes) !== contenido(inicio?.fuentes || [])) ahora.fuentes.forEach((f, k) => { f.orden = String(k + 1); });
  marcar(inicio, ahora, { idiomas, idioma, sinMarcar });
  return { ahora: limpiar(ahora), problemas: revisar(inicio, ahora, { idioma, idiomas, categorias }) };
}
