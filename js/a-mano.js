/**
 * Elementos hechos a mano en la app, sin Claude: un editor sencillo (tipo,
 * categoría, título, resumen, fechas, importancia, lugar, texto y fuentes),
 * en el idioma de la app, que guarda el elemento como un paquete (.zip) del
 * mismo formato que los de Claude. Con un token que puede escribir, la app lo
 * sube a paquetes/entrada/ y la GitHub Action lo aplica; si no, se descarga
 * para subirlo a mano.
 *
 * Un elemento hecho así va solo en su idioma («Elementos en un solo idioma»
 * en docs/esquema.md del repositorio de datos): en los otros, la app lo
 * muestra en el original, con un aviso. Desde su panel se puede cambiar o
 * borrar; para traducirlo o ampliarlo está «Exportar para Claude».
 */

import { filasACsv } from './csv.js';
import { leerFecha, formatearRango, periodo } from './fechas.js';

/** Versión del esquema de los paquetes que hace la app (la 5 admite los elementos de un solo idioma). */
export const ESQUEMA_PAQUETES = '5';
const PANEL = 'principal';
// Gestación y repercusión por defecto, en años: lo que tarda el icono en aparecer antes del inicio y en irse después del fin.
const DEFECTOS = { evento: [0.5, 5], desarrollo: [10, 20], persona: [0, 10], periodo: [0, 10] };
const CLAVE_BORRADOR = 'mapa-historico.borrador';
const PRECISIONES = ['', 'decada', 'siglo', 'milenio'];

const escapar = texto => String(texto ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ── Qué es un elemento hecho a mano ─────────────────────────────────────────

/** Los idiomas en que está un elemento: los que tienen título. */
export function idiomasDe(elemento, cfg) {
  return cfg.idiomas.map(i => i.codigo).filter(codigo => elemento.fila[`titulo_${codigo}`]);
}

/** Un elemento hecho a mano: en un solo idioma y sin paneles de Claude. Se cambia y se borra en la app. */
export function esAMano(elemento, cfg) {
  return idiomasDe(elemento, cfg).length === 1 && elemento.paneles.every(p => p.origen === 'usuario');
}

// ── Fechas, ids y fuentes ───────────────────────────────────────────────────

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

/** Una id nueva a partir del título: minúsculas sin acentos, cifras y guiones, que no esté ya en `existentes`. */
export function idDesdeTitulo(titulo, existentes) {
  const base = titulo.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/œ/g, 'oe').replace(/ø/g, 'o').replace(/ł/g, 'l')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'elemento';
  let id = base;
  for (let n = 2; existentes.has(id); n++) id = `${base}-${n}`;
  return id;
}

/** Las fuentes escritas una por línea: la dirección web, si la hay, va aparte. */
export function leerFuentes(texto) {
  return String(texto ?? '').split('\n').map(l => l.trim()).filter(Boolean).map(linea => {
    const url = (linea.match(/https?:\/\/\S+/) || [''])[0].replace(/[).,;]+$/, '');
    const referencia = url ? linea.replace(url, '').replace(/^[\s:–—-]+|[\s:–—(-]+$/g, '') : linea;
    return { tipo: url ? 'web' : 'otro', referencia: referencia || url, url };
  });
}

/** Lo contrario de leerFuentes(): las fuentes de un elemento como texto, una por línea. */
export function fuentesComoTexto(fuentes) {
  return fuentes.map(f => [f.referencia, f.url && f.url !== f.referencia ? f.url : ''].filter(Boolean).join(' ')).join('\n');
}

// ── Paquetes ────────────────────────────────────────────────────────────────

const dosCifras = n => String(n).padStart(2, '0');
const hoy = ahora => `${ahora.getFullYear()}-${dosCifras(ahora.getMonth() + 1)}-${dosCifras(ahora.getDate())}`;

/**
 * Nombre del paquete: la fecha delante (la Action los aplica por orden de
 * nombre y así lo mantiene en el informe), la id y la hora, para que dos
 * cambios del mismo día no se pisen el informe.
 */
const nombrePaquete = (id, ahora) =>
  `${hoy(ahora)}_${id}_${dosCifras(ahora.getHours())}${dosCifras(ahora.getMinutes())}${dosCifras(ahora.getSeconds())}.zip`;

const numeroComoTexto = n => (Number.isFinite(n) ? String(Math.round(n * 1e4) / 1e4) : '');

/** La fila de elementos.csv de unos datos del editor, en el idioma `idioma`. */
function filaDeElemento(id, datos, idioma) {
  return {
    id, tipo: datos.tipo, categoria: datos.categoria,
    [`titulo_${idioma}`]: datos.titulo, [`resumen_${idioma}`]: datos.resumen,
    inicio: datos.inicio, inicio_precision: datos.inicio_precision, inicio_aprox: datos.inicio_aprox ? 'si' : '',
    fin: datos.fin, fin_precision: datos.fin ? datos.fin_precision : '', fin_aprox: datos.fin && datos.fin_aprox ? 'si' : '',
    gestacion: datos.gestacion ? numeroComoTexto(datos.gestacion) : '', repercusion: datos.repercusion ? numeroComoTexto(datos.repercusion) : '',
    impacto: String(datos.impacto), lat: numeroComoTexto(datos.lat), lon: numeroComoTexto(datos.lon),
    etiquetas: datos.etiquetas, idioma_origen: idioma, revisado: 'si',
  };
}

// Columnas que se comparan como números o como sí/no al ver qué ha cambiado (41.8986 y 41.89860 son lo mismo).
const NUMERICAS = ['gestacion', 'repercusion', 'impacto', 'lat', 'lon'];
function igual(columna, a = '', b = '') {
  if (NUMERICAS.includes(columna)) return Math.abs((Number(a) || 0) - (Number(b) || 0)) < 1e-9;
  if (columna.endsWith('_aprox') || columna === 'revisado') return (a === 'si') === (b === 'si');
  return a === b;
}

const textoDelPanel = datos => `${(datos.texto.trim() || datos.resumen.trim())}\n`;
const tabla = (filas, columnas) => filasACsv(['accion', ...columnas], filas);
const columnasDe = filas => [...new Set(filas.flatMap(f => Object.keys(f)))].filter(c => c !== 'accion');

function cabeceraPaquete(descripcion, idioma, ahora) {
  return filasACsv(['clave', 'valor'], [
    { clave: 'descripcion', valor: descripcion }, { clave: 'fecha', valor: hoy(ahora) },
    { clave: 'idioma_origen', valor: idioma }, { clave: 'esquema', valor: ESQUEMA_PAQUETES },
  ]);
}

/**
 * El paquete de un elemento nuevo.
 * @returns {{id, nombre, descripcion, archivos: Map<string, string>}}
 */
export function paqueteNuevo(datos, { idioma, existentes, descripcion, ahora = new Date() }) {
  const id = idDesdeTitulo(datos.titulo, existentes);
  const archivos = new Map();
  const texto = descripcion(datos.titulo);
  archivos.set('paquete.csv', cabeceraPaquete(texto, idioma, ahora));
  const fila = { accion: 'alta', ...filaDeElemento(id, datos, idioma) };
  archivos.set('elementos.csv', tabla([fila], columnasDe([fila])));
  const panel = { accion: 'alta', elemento_id: id, panel_id: PANEL, orden: '1', [`titulo_${idioma}`]: datos.titulo, origen: 'usuario' };
  archivos.set('paneles.csv', tabla([panel], columnasDe([panel])));
  archivos.set(`textos/${id}/${PANEL}.${idioma}.md`, textoDelPanel(datos));
  const fuentes = leerFuentes(datos.fuentes).map((f, i) => ({ accion: 'alta', elemento_id: id, orden: String(i + 1), ...f }));
  if (fuentes.length) archivos.set('fuentes.csv', tabla(fuentes, ['elemento_id', 'orden', 'tipo', 'referencia', 'url']));
  return { id, nombre: nombrePaquete(id, ahora), descripcion: texto, archivos };
}

/**
 * El paquete que cambia un elemento hecho a mano, o null si no cambia nada.
 * Solo lleva lo que cambia: las celdas distintas (un «-» vacía la que se ha
 * borrado), el texto si es otro y las fuentes que cambian, se añaden o se quitan.
 * @param elemento     el elemento del modelo
 * @param textoAntes   el texto de su primer panel, tal como está
 */
export function paqueteCambio(elemento, datos, textoAntes, { idioma, descripcion, ahora = new Date() }) {
  const id = elemento.id;
  const archivos = new Map();
  const nueva = filaDeElemento(id, datos, idioma);
  const fila = { accion: 'cambio', id };
  for (const [columna, valor] of Object.entries(nueva)) {
    if (columna === 'id' || igual(columna, elemento.fila[columna], valor)) continue;
    fila[columna] = valor === '' ? '-' : valor;
  }
  if (Object.keys(fila).length > 2) archivos.set('elementos.csv', tabla([fila], columnasDe([fila])));

  const panel = elemento.paneles[0];
  const panelId = panel?.id || PANEL;
  if (!panel) {
    const alta = { accion: 'alta', elemento_id: id, panel_id: PANEL, orden: '1', [`titulo_${idioma}`]: datos.titulo, origen: 'usuario' };
    archivos.set('paneles.csv', tabla([alta], columnasDe([alta])));
  } else if (elemento.paneles.length === 1 && (panel.fila[`titulo_${idioma}`] || '') !== datos.titulo) {
    // Con un solo panel, su título es el del elemento.
    const cambio = { accion: 'cambio', elemento_id: id, panel_id: panel.id, [`titulo_${idioma}`]: datos.titulo };
    archivos.set('paneles.csv', tabla([cambio], columnasDe([cambio])));
  }
  const texto = textoDelPanel(datos);
  if (!panel || (textoAntes ?? '').trim() !== texto.trim()) archivos.set(`textos/${id}/${panelId}.${idioma}.md`, texto);

  const antes = new Map(elemento.fuentes.map(f => [f.orden, f]));
  const despues = leerFuentes(datos.fuentes).map((f, i) => ({ elemento_id: id, orden: String(i + 1), ...f }));
  const filasFuentes = [];
  for (const f of despues) {
    const vieja = antes.get(f.orden);
    if (!vieja) { filasFuentes.push({ accion: 'alta', ...f }); continue; }
    const cambio = { accion: 'cambio', elemento_id: id, orden: f.orden };
    for (const c of ['tipo', 'referencia', 'url']) if ((vieja[c] || '') !== f[c]) cambio[c] = f[c] === '' ? '-' : f[c];
    if (Object.keys(cambio).length > 3) filasFuentes.push(cambio);
  }
  for (const orden of antes.keys()) {
    if (!despues.some(f => f.orden === orden)) filasFuentes.push({ accion: 'baja', elemento_id: id, orden });
  }
  if (filasFuentes.length) archivos.set('fuentes.csv', tabla(filasFuentes, ['elemento_id', 'orden', 'tipo', 'referencia', 'url']));

  if (!archivos.size) return null;
  const textoDescripcion = descripcion(datos.titulo);
  archivos.set('paquete.csv', cabeceraPaquete(textoDescripcion, idioma, ahora));
  return { id, nombre: nombrePaquete(id, ahora), descripcion: textoDescripcion, archivos };
}

/** El paquete que borra un elemento (se lleva sus paneles, textos, fuentes y lo demás). */
export function paqueteBaja(elemento, { idioma, descripcion, ahora = new Date() }) {
  const archivos = new Map();
  const titulo = elemento.fila[`titulo_${idioma}`] || Object.entries(elemento.fila).find(([c, v]) => c.startsWith('titulo_') && v)?.[1] || elemento.id;
  const texto = descripcion(titulo);
  archivos.set('paquete.csv', cabeceraPaquete(texto, elemento.idiomaOrigen || idioma, ahora));
  archivos.set('elementos.csv', tabla([{ accion: 'baja', id: elemento.id }], ['id']));
  return { id: elemento.id, nombre: nombrePaquete(elemento.id, ahora), descripcion: texto, archivos };
}

// ── El borrador (lo que se está escribiendo, para no perderlo) ──────────────

export function leerBorrador() {
  try { return JSON.parse(localStorage.getItem(CLAVE_BORRADOR)); } catch { return null; }
}

export function guardarBorrador(borrador) {
  if (borrador) localStorage.setItem(CLAVE_BORRADOR, JSON.stringify(borrador));
  else localStorage.removeItem(CLAVE_BORRADOR);
}

// ── El editor ───────────────────────────────────────────────────────────────

export class Editor {
  /**
   * @param {HTMLDialogElement} dialogo
   * @param {object} acciones
   * @param {(paquete, borrador, {descargar}) => Promise<void>} acciones.onGuardar  sube el paquete (o lo descarga); lanza un Error con mensaje si falla
   * @param {(paquete, borrador) => void} acciones.onVer     lo enseña en el mapa (vista previa)
   * @param {() => Promise<{lng: number, lat: number}|null>} acciones.onElegirLugar
   * @param {() => object} acciones.contexto  {cfg, modelo, fuente, puedeSubir}
   */
  constructor(dialogo, acciones) {
    this.dialogo = dialogo;
    this.acciones = acciones;
    dialogo.addEventListener('close', () => { if (this.borrador && !this.eligiendo) guardarBorrador(this.borrador); });
  }

  get abierto() { return this.dialogo.open; }

  /**
   * Abre el editor: para un elemento nuevo (en `lugar`, o en el centro del
   * mapa), para cambiar `elemento`, o con un `borrador` guardado.
   */
  async abrir({ elemento = null, lugar = null, borrador = null } = {}) {
    const { cfg, modelo, fuente } = this.acciones.contexto();
    if (borrador) {
      this.borrador = borrador;
    } else if (elemento) {
      const panel = elemento.paneles[0];
      const idioma = elemento.idiomaOrigen;
      const texto = panel ? await fuente.text(`contenido/textos/${elemento.id}/${panel.id}.${idioma}.md`).catch(() => null) : null;
      const f = elemento.fila;
      this.borrador = {
        id: elemento.id, idioma, textoAntes: texto ?? '',
        datos: {
          tipo: f.tipo, categoria: f.categoria, titulo: f[`titulo_${idioma}`] || '', resumen: f[`resumen_${idioma}`] || '',
          inicio: f.inicio, inicio_precision: f.inicio_precision || '', inicio_aprox: f.inicio_aprox === 'si',
          fin: f.fin || '', fin_precision: f.fin_precision || '', fin_aprox: f.fin_aprox === 'si',
          impacto: Number(f.impacto) || 2, lat: Number(f.lat), lon: Number(f.lon),
          texto: (texto ?? '').trim() === (f[`resumen_${idioma}`] || '').trim() ? '' : (texto ?? '').trim(),
          fuentes: fuentesComoTexto(elemento.fuentes),
          gestacion: f.gestacion === '' ? 0 : Number(f.gestacion), repercusion: f.repercusion === '' ? 0 : Number(f.repercusion),
          etiquetas: f.etiquetas || '',
        },
      };
    } else {
      const tipo = 'evento';
      const categoria = [...cfg.categorias.values()].find(c => !c.tipo || c.tipo === 'todos' || c.tipo === tipo)?.id || '';
      this.borrador = {
        id: null, idioma: cfg.idioma,
        datos: {
          tipo, categoria, titulo: '', resumen: '', inicio: '', inicio_precision: '', inicio_aprox: false,
          fin: '', fin_precision: '', fin_aprox: false, impacto: 2, lat: lugar?.lat ?? 0, lon: lugar?.lng ?? 0,
          texto: '', fuentes: '', gestacion: DEFECTOS[tipo][0], repercusion: DEFECTOS[tipo][1], etiquetas: '',
        },
      };
    }
    // Un borrador de otro idioma se sigue escribiendo en el suyo.
    this.idioma = this.borrador.idioma || cfg.idioma;
    this.elemento = this.borrador.id ? modelo.elementos.get(this.borrador.id) || null : null;
    this.dibujar();
    if (!this.dialogo.open) this.dialogo.showModal();
  }

  cerrar() {
    if (this.dialogo.open) this.dialogo.close();
  }

  /** Olvida lo escrito (después de guardarlo bien). */
  olvidar() {
    this.borrador = null;
    guardarBorrador(null);
  }

  dibujar() {
    const { cfg } = this.acciones.contexto();
    const t = (clave, v) => escapar(cfg.t(clave, v));
    const d = this.borrador.datos;
    const nombreIdioma = cfg.nombreIdioma(this.idioma);
    const tipos = ['evento', 'desarrollo', 'persona', 'periodo'].map(v => `<option value="${v}" ${v === d.tipo ? 'selected' : ''}>${t(`tipo.${v}`)}</option>`).join('');
    const fecha = (columna, obligatoria) => `
      <div class="editor-fecha">
        <label class="ajustes-campo">${t(`editor.${columna}`)}
          <input name="${columna}" autocomplete="off" ${obligatoria ? 'required' : ''} placeholder="${t('editor.fecha_ejemplo')}" value="${escapar(d[columna])}">
        </label>
        <label class="ajustes-campo">${t('editor.precision')}
          <select name="${columna}_precision">${PRECISIONES.map(p => `<option value="${p}" ${p === d[`${columna}_precision`] ? 'selected' : ''}>${t(`editor.precision_${p || 'exacta'}`)}</option>`).join('')}</select>
        </label>
        <label class="ajustes-casilla"><input type="checkbox" name="${columna}_aprox" ${d[`${columna}_aprox`] ? 'checked' : ''}> ${t('editor.aprox')}</label>
        <p class="editor-vista" data-fecha="${columna}"></p>
      </div>`;
    const conectado = this.acciones.contexto().puedeSubir;
    this.dialogo.innerHTML = `
      <form method="dialog" class="ajustes editor" novalidate>
        <header class="ajustes-cabecera">
          <h2>${this.elemento ? t('editor.cambiar', { titulo: d.titulo }) : t('editor.nuevo')}</h2>
          <button type="submit" class="ajustes-cerrar" aria-label="${t('panel.cerrar')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
        </header>
        <p class="ajustes-ayuda">${t('editor.idioma', { idioma: nombreIdioma })}</p>
        <div class="editor-fila">
          <label class="ajustes-campo">${t('editor.tipo')}<select name="tipo">${tipos}</select></label>
          <label class="ajustes-campo">${t('editor.categoria')}<select name="categoria"></select></label>
        </div>
        <label class="ajustes-campo">${t('editor.titulo')}<input name="titulo" required maxlength="150" value="${escapar(d.titulo)}"></label>
        <label class="ajustes-campo">${t('editor.resumen')}<input name="resumen" required maxlength="300" value="${escapar(d.resumen)}"></label>
        ${fecha('inicio', true)}
        ${fecha('fin', false)}
        <label class="ajustes-campo">${t('editor.impacto')}
          <select name="impacto">${[1, 2, 3, 4, 5].map(n => `<option value="${n}" ${n === Number(d.impacto) ? 'selected' : ''}>${n} · ${t(`editor.impacto_${n}`)}</option>`).join('')}</select>
        </label>
        <div class="editor-lugar">
          <span class="ajustes-campo">${t('editor.lugar')} <span class="editor-coordenadas"></span></span>
          <button type="button" data-accion="lugar">${t('editor.lugar_elegir')}</button>
        </div>
        <label class="ajustes-campo">${t('editor.texto')}<textarea name="texto" rows="7">${escapar(d.texto)}</textarea></label>
        <p class="ajustes-ayuda">${t('editor.texto_ayuda')}</p>
        <label class="ajustes-campo">${t('editor.fuentes')}<textarea name="fuentes" rows="3">${escapar(d.fuentes)}</textarea></label>
        <details class="editor-mas">
          <summary>${t('editor.mas')}</summary>
          <label class="ajustes-campo">${t('editor.gestacion')}<input name="gestacion" type="number" min="0" step="any" value="${escapar(d.gestacion)}"></label>
          <label class="ajustes-campo">${t('editor.repercusion')}<input name="repercusion" type="number" min="0" step="any" value="${escapar(d.repercusion)}"></label>
          <label class="ajustes-campo">${t('editor.etiquetas')}<input name="etiquetas" autocomplete="off" value="${escapar(d.etiquetas)}"></label>
        </details>
        <p class="ajustes-mensaje" role="status"></p>
        <div class="ajustes-botones">
          <button type="button" data-accion="guardar" class="principal">${t(conectado ? 'editor.subir' : 'editor.descargar')}</button>
          <button type="button" data-accion="ver">${t('editor.ver')}</button>
          ${conectado ? `<button type="button" data-accion="descargar">${t('editor.descargar')}</button>` : ''}
          <button type="button" data-accion="descartar">${t(this.elemento ? 'editor.descartar_cambios' : 'editor.descartar')}</button>
          ${this.elemento ? `<button type="button" data-accion="borrar" class="peligro">${t('editor.borrar')}</button>` : ''}
        </div>
      </form>`;

    const form = this.dialogo.querySelector('form');
    this.form = form;
    this.ponerCategorias();
    this.ponerCoordenadas();
    this.ponerFechas();
    form.tipo.addEventListener('change', () => {
      // Al cambiar de tipo, la gestación y la repercusión por defecto del nuevo, si no se habían tocado.
      const anterior = this.borrador.datos.tipo;
      if (Number(form.gestacion.value) === DEFECTOS[anterior][0] && Number(form.repercusion.value) === DEFECTOS[anterior][1]) {
        [form.gestacion.value, form.repercusion.value] = DEFECTOS[form.tipo.value];
      }
      this.ponerCategorias();
      this.leer();
    });
    form.addEventListener('input', () => { this.leer(); this.ponerFechas(); });
    form.addEventListener('change', () => { this.leer(); this.ponerFechas(); });
    form.querySelectorAll('[data-accion]').forEach(boton => boton.addEventListener('click', () => this.ejecutar(boton.dataset.accion, boton)));
  }

  ponerCategorias() {
    const { cfg } = this.acciones.contexto();
    const { form } = this;
    const tipo = form.tipo.value;
    const actual = form.categoria.value || this.borrador.datos.categoria;
    const categorias = [...cfg.categorias.values()].filter(c => !c.tipo || c.tipo === 'todos' || c.tipo === tipo)
      .sort((a, b) => (Number(a.orden) || 99) - (Number(b.orden) || 99));
    form.categoria.innerHTML = categorias.map(c => `<option value="${escapar(c.id)}" ${c.id === actual ? 'selected' : ''}>${escapar(cfg.campo(c, 'nombre') || c.id)}</option>`).join('');
  }

  ponerCoordenadas() {
    const { lat, lon } = this.borrador.datos;
    const texto = `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(4)}° ${lon >= 0 ? 'E' : 'W'}`;
    this.dialogo.querySelector('.editor-coordenadas').textContent = texto;
  }

  /** Debajo de cada fecha, cómo se entiende (o que no se entiende). */
  ponerFechas() {
    const { cfg } = this.acciones.contexto();
    const { inicio, fin } = this.fechas();
    for (const [columna, valor] of [['inicio', inicio], ['fin', fin]]) {
      const p = this.dialogo.querySelector(`[data-fecha="${columna}"]`);
      p.classList.toggle('error', valor instanceof Error);
      p.textContent = valor instanceof Error ? cfg.t('editor.fecha_mal') : valor ? formatearRango(valor, null, cfg) : '';
    }
  }

  /** Las dos fechas leídas (o un Error, si no se entienden; null si están vacías). */
  fechas() {
    const d = this.borrador.datos;
    const leer = columna => {
      if (!d[columna]) return null;
      try { return leerFecha(d[columna], d[`${columna}_precision`], d[`${columna}_aprox`] ? 'si' : ''); } catch (error) { return error; }
    };
    return { inicio: leer('inicio'), fin: leer('fin') };
  }

  /** Pasa el formulario al borrador y lo guarda. */
  leer() {
    const { form } = this;
    const d = this.borrador.datos;
    Object.assign(d, {
      tipo: form.tipo.value, categoria: form.categoria.value, titulo: form.titulo.value.trim(), resumen: form.resumen.value.trim(),
      inicio: normalizarFecha(form.inicio.value), inicio_precision: form.inicio_precision.value, inicio_aprox: form.inicio_aprox.checked,
      fin: normalizarFecha(form.fin.value), fin_precision: form.fin_precision.value, fin_aprox: form.fin_aprox.checked,
      impacto: Number(form.impacto.value), texto: form.texto.value, fuentes: form.fuentes.value,
      gestacion: Math.max(0, Number(form.gestacion.value) || 0), repercusion: Math.max(0, Number(form.repercusion.value) || 0),
      etiquetas: form.etiquetas.value.split('|').map(s => s.trim()).filter(Boolean).join('|'),
    });
    guardarBorrador(this.borrador);
  }

  mensaje(texto, error = false) {
    const p = this.dialogo.querySelector('.ajustes-mensaje');
    p.textContent = texto;
    p.classList.toggle('error', error);
  }

  /** Lo que falta o está mal, como texto; '' si está todo bien. */
  problemas() {
    const { cfg } = this.acciones.contexto();
    const d = this.borrador.datos;
    const faltan = [];
    if (!d.titulo) faltan.push(cfg.t('editor.titulo'));
    if (!d.resumen) faltan.push(cfg.t('editor.resumen'));
    if (!d.inicio) faltan.push(cfg.t('editor.inicio'));
    if (!d.categoria) faltan.push(cfg.t('editor.categoria'));
    if (faltan.length) return cfg.t('editor.falta', { campos: faltan.join(', ') });
    const { inicio, fin } = this.fechas();
    if (inicio instanceof Error || fin instanceof Error) return cfg.t('editor.fecha_mal');
    if (fin && periodo(fin)[1] <= periodo(inicio)[0]) return cfg.t('editor.fin_antes');
    return '';
  }

  /** El paquete con lo escrito (nuevo o cambio), o null si un cambio no cambia nada. */
  paquete() {
    const { cfg, modelo } = this.acciones.contexto();
    const d = this.borrador.datos;
    const opciones = { idioma: this.idioma };
    if (this.elemento) {
      return paqueteCambio(this.elemento, d, this.borrador.textoAntes, { ...opciones, descripcion: titulo => cfg.t('editor.paquete_cambio', { titulo }) });
    }
    return paqueteNuevo(d, { ...opciones, existentes: new Set(modelo.elementos.keys()), descripcion: titulo => cfg.t('editor.paquete_alta', { titulo }) });
  }

  async ejecutar(accion, boton) {
    const { cfg } = this.acciones.contexto();
    if (accion === 'lugar') {
      this.leer();
      this.eligiendo = true;
      this.dialogo.close();
      const lugar = await this.acciones.onElegirLugar();
      this.eligiendo = false;
      if (lugar) Object.assign(this.borrador.datos, { lat: lugar.lat, lon: ((lugar.lng + 540) % 360) - 180 });
      guardarBorrador(this.borrador);
      this.dibujar();
      this.dialogo.showModal();
      return;
    }
    if (accion === 'descartar') {
      this.olvidar();
      this.dialogo.close();
      return;
    }
    let paquete;
    if (accion === 'borrar') {
      if (!window.confirm(cfg.t('editor.borrar_seguro', { titulo: this.borrador.datos.titulo }))) return;
      paquete = paqueteBaja(this.elemento, { idioma: this.idioma, descripcion: titulo => cfg.t('editor.paquete_baja', { titulo }) });
    } else {
      this.leer();
      const problema = this.problemas();
      if (problema) { this.mensaje(problema, true); return; }
      paquete = this.paquete();
      if (!paquete) { this.mensaje(cfg.t('editor.sin_cambios'), true); return; }
    }
    if (accion === 'ver') {
      this.dialogo.close();
      this.acciones.onVer(paquete, this.borrador);
      return;
    }
    const botones = this.dialogo.querySelectorAll('[data-accion]');
    botones.forEach(b => { b.disabled = true; });
    try {
      if (accion !== 'descargar' && this.acciones.contexto().puedeSubir) this.mensaje(cfg.t('editor.subiendo'));
      await this.acciones.onGuardar(paquete, accion === 'borrar' ? null : this.borrador, { descargar: accion === 'descargar' });
      this.olvidar();
      this.dialogo.close();
    } catch (error) {
      this.mensaje(error.message, true);
    } finally {
      botones.forEach(b => { b.disabled = false; });
      boton.blur();
    }
  }
}
