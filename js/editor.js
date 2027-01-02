/**
 * El editor de elementos: los que haces tú y los que ya están en tus datos,
 * también los de Claude. Seis pestañas (datos, textos, formas del mapa,
 * relaciones, fuentes e imágenes), en el idioma que se elija arriba. La de las
 * formas está en editor-formas.js.
 *
 * Trabaja sobre un borrador ({inicio, ahora, archivos…}, instantáneas de
 * cambios.js) que se guarda solo mientras se escribe. Al guardar, editor-datos.js
 * lo revisa y pone las marcas de «por traducir», y la app (app.js) decide qué
 * hacer con él: dejarlo en este dispositivo o subirlo al repositorio.
 */

import { claveRelacion, copia, iguales, quitarImagenes } from './cambios.js';
import { describir } from './comparar.js';
import { CampoTexto, buscador, buscarElementos, buscarFormas } from './editor-texto.js';
import { prepararImagen, rutaDeImagen } from './editor-imagenes.js';
import { DEFECTOS, PRECISIONES, TIPOS_FUENTE, anadirPanel, celdaComun, coordenadaComoTexto, elementoNuevo, enBlanco, fechaDe, idiomasDeFila, imagenesDe, leerCoordenadas, moverPanel,
  normalizarFecha, numeroComoTexto, pendientesDe, porTraducirDe, preparar, quitarPanel, resaltarEnPagina, separarNota } from './editor-datos.js';
import { PestanaFormas, conFormasDelBorrador, nombreDeForma } from './editor-formas.js';
import { formatearRango } from './fechas.js';
import { TIPOS_RELACION } from './modelo.js';
import { elegir } from './pregunta.js';

const escapar = texto => String(texto ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icono = trazos => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${trazos}"/></svg>`;
const CRUZ = icono('M6 6l12 12M18 6L6 18'), ARRIBA = icono('M6 15l6-6 6 6'), ABAJO = icono('M6 9l6 6 6-6'), IZQUIERDA = icono('M15 5l-7 7 7 7'), DERECHA = icono('M9 5l7 7-7 7');
const PESTANAS = ['datos', 'textos', 'formas', 'relaciones', 'fuentes', 'imagenes'];
const LICENCIAS_CC = ['CC0', 'CC BY 4.0', 'CC BY-SA 4.0']; // se llaman igual en todos los idiomas
const ESPERA_BORRADOR = 400; // ms sin escribir antes de guardar el borrador

/** Un borrador para cambiar un elemento (`inicio`, cómo está ahora) o hacer uno nuevo (sin `inicio`, con lo mínimo en `ahora`). */
export function borradorDe({ inicio = null, ahora = inicio, idioma, panel = null }) {
  return { id: ahora.fila.id, inicio, partida: copia(ahora), ahora: copia(ahora), archivos: {}, idioma, pestana: inicio ? 'textos' : 'datos', panel: panel || ahora.paneles[0]?.panel_id || null };
}

/** Un borrador del editor de la 0.11 a la 0.17 ({id, idioma, datos: {titulo, texto…}}), pasado al de ahora. */
export async function borradorAntiguo({ id, idioma, datos: d }, visible) {
  const inicio = id ? await visible(id) : null;
  if (id && !inicio) return null;
  const b = borradorDe({ inicio, ahora: inicio || elementoNuevo({ idioma, tipo: d.tipo, categoria: d.categoria, lugar: { lat: d.lat, lng: d.lon } }), idioma });
  const { fila, paneles, textos } = b.ahora;
  const si = v => (v ? 'si' : '');
  Object.assign(fila, {
    tipo: d.tipo, categoria: d.categoria, [`titulo_${idioma}`]: d.titulo, [`resumen_${idioma}`]: d.resumen, impacto: String(d.impacto), etiquetas: d.etiquetas,
    inicio: d.inicio, inicio_precision: d.inicio_precision, inicio_aprox: si(d.inicio_aprox), fin: d.fin, fin_precision: d.fin_precision, fin_aprox: si(d.fin_aprox),
    lat: coordenadaComoTexto(d.lat), lon: coordenadaComoTexto(d.lon), gestacion: numeroComoTexto(d.gestacion), repercusion: numeroComoTexto(d.repercusion),
  });
  if (d.texto?.trim()) textos[`${paneles[0].panel_id}.${idioma}`] = d.texto.trim();
  if (!inicio) {
    b.ahora.fuentes = (d.fuentes || '').split('\n').map(l => l.trim()).filter(Boolean).map(linea => {
      const url = (linea.match(/https?:\/\/\S+/) || [''])[0].replace(/[).,;]+$/, '');
      return { tipo: url ? 'web' : 'otro', referencia: linea.replace(url, '').trim() || url, url };
    });
  }
  return b;
}

/** Si en un borrador hay algo escrito. */
export const hayCambios = b => !iguales(b.partida, b.ahora);

export class Editor {
  /**
   * @param {HTMLDialogElement} dialogo
   * @param {object} acciones
   * @param {() => object} acciones.contexto  {cfg, modelo (con los ocultos), fuente, puedeSubir: true, false o null (no se sabe)}
   * @param {(borrador) => void} acciones.onBorrador  guarda lo que se está escribiendo
   * @param {(borrador) => Promise} acciones.onOlvidar  borra ese borrador
   * @param {(borrador, instantanea, {subir}) => Promise<boolean>} acciones.onGuardar  false si al final no se guardó;
   *   lanza un Error con un mensaje si falla
   * @param {(borrador, instantanea) => void} acciones.onVer      lo enseña en el mapa, sin guardarlo
   * @param {() => Promise<{lng, lat}|null>} acciones.onElegirLugar
   * @param {(borrador, forma, clase, {extremos, alPaso}) => Promise<object|null>} acciones.onDibujar  dibuja una de sus
   *   formas en el mapa (ver Dibujo.abrir, en dibujo.js)
   * @param {(borrador, forma) => Promise<object|null|undefined>} acciones.onElegirEstado  un estado del mapa político (ver
   *   Fronteras.estadoEn); null si donde se ha tocado no hay ninguno, undefined si se cancela
   * @param {(patrones: string[]) => Promise<object|null>} acciones.nombresDeEstados  (ver Fronteras.nombresDePatrones)
   * @param {(archivo: string) => Promise<string[]>} acciones.usosDeImagen  títulos de los otros elementos que la usan
   * @param {(borrador) => void} acciones.onCerrar  se ha cerrado con cambios a medias
   */
  constructor(dialogo, acciones) {
    this.dialogo = dialogo;
    this.acciones = acciones;
    this.urls = new Map(); // ruta de una imagen → dirección temporal
    this.formas = new PestanaFormas(this);
    dialogo.addEventListener('cancel', e => { if (this.hoja) { e.preventDefault(); this.editar(); } }); // Esc vuelve primero de «Guardar»
    dialogo.addEventListener('close', () => this.alCerrar());
    dialogo.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (!this.hoja) this.guardar(); }
    });
    window.visualViewport?.addEventListener('resize', () => { if (dialogo.open) this.ajustarAlto(); });
  }

  /** En un móvil, el teclado tapa la mitad de abajo de la pantalla: el editor se queda con lo que se ve, sin sus botones. */
  ajustarAlto() {
    const alto = Math.round(window.visualViewport?.height || innerHeight);
    this.dialogo.style.setProperty('--alto-visible', `${alto}px`);
    this.dialogo.classList.toggle('con-teclado', alto < innerHeight * 0.75);
  }

  get abierto() { return this.dialogo.open; }

  abrir(borrador) {
    this.borrador = borrador;
    this.hoja = false;
    this.sinMarcar = new Set(); // idiomas que no quedan por traducir (solo se ha corregido una errata)
    this.eligiendo = false;
    const { cfg } = this.acciones.contexto();
    if (!cfg.idiomas.some(i => i.codigo === borrador.idioma)) borrador.idioma = cfg.idioma;
    if (!borrador.ahora.paneles.some(p => p.panel_id === borrador.panel)) borrador.panel = borrador.ahora.paneles[0]?.panel_id || null;
    this.ajustarAlto();
    this.dibujar();
    if (!this.dialogo.open) this.dialogo.showModal();
  }

  /** Se cierra un momento para ver el mapa (elegir un sitio, dibujar): no es dejarlo a medias. Se vuelve con abrir(). */
  apartar() {
    this.eligiendo = true;
    this.dialogo.close();
  }

  /** Cierra sin guardar: lo escrito se queda en el borrador. */
  cerrar() {
    if (this.dialogo.open) this.dialogo.close();
  }

  alCerrar() {
    this.campoTexto?.liberar();
    for (const url of this.urls.values()) URL.revokeObjectURL(url);
    this.urls.clear();
    if (this.eligiendo || !this.borrador) return;
    clearTimeout(this.temporizador);
    if (hayCambios(this.borrador)) { this.acciones.onBorrador(this.borrador); this.acciones.onCerrar(this.borrador); } else this.acciones.onOlvidar(this.borrador);
  }

  /** Olvida lo escrito y cierra (después de guardarlo, o al descartarlo). Cerrado, el borrador ya no está: aunque la app se recargue en ese momento. */
  async olvidar() {
    clearTimeout(this.temporizador);
    if (this.borrador) await this.acciones.onOlvidar(this.borrador);
    this.borrador = null;
    this.cerrar();
  }

  /** Algo ha cambiado: el borrador se guarda en cuanto se deja de escribir. */
  tocado() {
    clearTimeout(this.temporizador);
    this.temporizador = setTimeout(() => { if (this.borrador) this.acciones.onBorrador(this.borrador); }, ESPERA_BORRADOR);
  }

  // ── El marco: cabecera, pestañas y botones ──

  dibujar() {
    const { cfg, puedeSubir } = this.acciones.contexto();
    const t = (clave, v) => escapar(cfg.t(clave, v));
    const { borrador: b } = this;
    this.dialogo.innerHTML = `
      <form class="editor" novalidate>
        <header class="editor-cabecera">
          <h2>${b.inicio ? escapar(this.titulo()) : t('editor.nuevo')}</h2>
          ${cfg.idiomas.length > 1 ? `<div class="editor-idiomas" role="group" aria-label="${t('editor.idioma_textos')}"></div>` : ''}
          <button type="button" class="ajustes-cerrar" data-accion="cerrar" aria-label="${t('panel.cerrar')}" title="${t('panel.cerrar')}">${CRUZ}</button>
        </header>
        <div class="editor-pestanas" role="tablist"></div>
        <div class="editor-cuerpo" tabindex="-1"></div>
        <footer class="editor-pie">
          <p class="ajustes-mensaje" role="status"></p>
          <div class="ajustes-botones"></div>
        </footer>
      </form>`;
    this.form = this.dialogo.querySelector('form');
    this.cuerpo = this.dialogo.querySelector('.editor-cuerpo');
    this.puedeSubir = puedeSubir;
    this.form.addEventListener('submit', e => e.preventDefault()); // Intro en un campo no cierra nada
    this.form.addEventListener('click', e => {
      const boton = e.target.closest('[data-accion], [data-pestana], [data-idioma], [data-pagina]');
      if (!boton || boton.disabled) return;
      const { accion, pestana, idioma, pagina } = boton.dataset;
      if (accion) this.ejecutar(accion, boton);
      else if (pestana) { b.pestana = pestana; this.editar(); } else if (idioma) { b.idioma = idioma; this.editar(); } else if (pagina) { b.panel = pagina; this.dibujarPestana(); }
    });
    this.cuerpo.addEventListener('input', e => this.leer(e.target));
    this.cuerpo.addEventListener('change', e => this.leer(e.target));
    this.editar();
  }

  /** De vuelta a las pestañas (desde «Guardar», o al cambiar de pestaña o de idioma). */
  editar() {
    this.hoja = false;
    this.dibujarBarra();
    this.dibujarPestana();
    this.mensaje('');
  }

  titulo() {
    const { cfg } = this.acciones.contexto();
    const { fila } = this.borrador.ahora;
    return fila[`titulo_${this.borrador.idioma}`] || cfg.campo(fila, 'titulo') || '';
  }

  dibujarBarra() {
    const { cfg } = this.acciones.contexto();
    const { borrador: b, hoja } = this;
    const t = (clave, v) => escapar(cfg.t(clave, v));
    const grupo = this.dialogo.querySelector('.editor-idiomas');
    if (grupo) {
      const suyos = idiomasDeFila(b.ahora.fila, cfg.idiomas.map(i => i.codigo));
      const pendientes = new Set([b.ahora.fila, ...b.ahora.paneles].flatMap(porTraducirDe));
      grupo.innerHTML = cfg.idiomas.map(({ codigo }) => {
        const nombre = cfg.nombreIdioma(codigo);
        const ayuda = suyos.length && !suyos.includes(codigo) ? t('editor.idioma_falta', { idioma: nombre }) : pendientes.has(codigo) ? t('editor.idioma_pendiente', { idioma: nombre }) : escapar(nombre);
        return `<button type="button" data-idioma="${codigo}" aria-pressed="${codigo === b.idioma}" class="${suyos.length && !suyos.includes(codigo) ? 'falta' : pendientes.has(codigo) ? 'pendiente' : ''}" title="${ayuda}" aria-label="${ayuda}">${escapar(codigo.toUpperCase())}</button>`;
      }).join('');
    }
    const cuantos = { textos: b.ahora.paneles.length > 1 ? b.ahora.paneles.length : 0, formas: b.ahora.formas.length, relaciones: b.ahora.relaciones.length, fuentes: b.ahora.fuentes.length, imagenes: b.ahora.imagenes.length };
    this.dialogo.querySelector('.editor-pestanas').innerHTML = PESTANAS.map(p =>
      `<button type="button" role="tab" data-pestana="${p}" aria-selected="${p === b.pestana && !hoja}">${t(`editor.pestana_${p}`)}${cuantos[p] ? ` <span>${cuantos[p]}</span>` : ''}</button>`).join('');
    // En un móvil las pestañas no caben todas: que se vea la elegida.
    const [barra, elegida] = ['.editor-pestanas', '.editor-pestanas [aria-selected="true"]'].map(s => this.dialogo.querySelector(s));
    if (elegida) barra.scrollLeft = Math.max(Math.min(barra.scrollLeft, elegida.offsetLeft - barra.offsetLeft - 20), elegida.offsetLeft - barra.offsetLeft + elegida.offsetWidth + 20 - barra.clientWidth);
    this.dialogo.querySelector('.editor-pie .ajustes-botones').innerHTML = hoja
      ? `<button type="button" data-accion="volver">${t('editor.volver')}</button>`
      : `<button type="button" data-accion="ver">${t('editor.ver')}</button>
         <button type="button" data-accion="descartar">${t('editor.descartar')}</button>
         <button type="button" data-accion="guardar" class="principal">${t('editor.guardar')}</button>`;
  }

  mensaje(texto, error = false) {
    const p = this.dialogo.querySelector('.editor-pie .ajustes-mensaje');
    p.textContent = texto;
    p.classList.toggle('error', error);
  }

  dibujarPestana() {
    this.campoTexto?.liberar();
    this.campoTexto = null;
    const { pestana } = this.borrador;
    this.cuerpo.innerHTML = { datos: () => this.htmlDatos(), textos: () => this.htmlTextos(), formas: () => this.formas.html(), relaciones: () => this.htmlRelaciones(), fuentes: () => this.htmlFuentes(), imagenes: () => this.htmlImagenes() }[pestana]();
    this.cuerpo.scrollTop = 0;
    if (pestana === 'datos') { this.ponerCategorias(); this.verFechas(); }
    if (pestana === 'textos') this.montarTexto();
    if (pestana === 'formas') this.formas.montar();
    if (pestana === 'relaciones') this.montarRelaciones();
    if (pestana === 'imagenes') this.montarImagenes();
  }

  // ── Campos: cada uno dice qué celda de qué fila es (data-celda, data-fila) ──

  /** La fila a la que pertenece un campo: el elemento, una página, una relación, una fuente, una imagen o una forma. */
  filaDe(nodo) {
    const [clase, resto] = (nodo.closest('[data-fila]')?.dataset.fila || 'elemento:').split(':');
    const { ahora } = this.borrador;
    if (clase === 'panel') return ahora.paneles.find(p => p.panel_id === resto);
    if (clase === 'elemento') return ahora.fila;
    return { relacion: ahora.relaciones, fuente: ahora.fuentes, imagen: ahora.imagenes, forma: ahora.formas }[clase][Number(resto)];
  }

  /** Lo escrito en un campo pasa al borrador. */
  leer(campo) {
    const { celda } = campo.dataset;
    if (!celda || !this.borrador) return; // al cerrarse, el campo en el que se estaba avisa de que ha cambiado
    const fila = this.filaDe(campo);
    if (this.borrador.pestana === 'formas' && this.formas.leer(celda, campo, fila)) return;
    if (celda === 'resaltar') resaltarEnPagina(this.borrador.ahora, fila, campo.value, campo.checked);
    else if (campo.type === 'checkbox') fila[celda] = campo.checked ? 'si' : campo.dataset.no; // «no» o vacío, lo que hubiera
    else if (/^(inicio|fin|desde|hasta)$/.test(celda)) fila[celda] = normalizarFecha(campo.value);
    else if (celda === 'lugar') {
      const lugar = leerCoordenadas(campo.value);
      [fila.lat, fila.lon] = lugar ? [coordenadaComoTexto(lugar.lat), coordenadaComoTexto(lugar.lon)] : ['', ''];
    } else if (celda.startsWith('resumen_')) fila[celda] = campo.value.replace(/\s*\n\s*/g, ' '); // una sola frase, en una línea
    else if (celda === 'etiquetas') fila[celda] = campo.value.split(/[|,;]/).map(s => s.trim()).filter(Boolean).join('|');
    else if (celda === 'tipo' && fila === this.borrador.ahora.fila) this.cambiarTipo(campo.value);
    else {
      if (fila.nota && celda.startsWith('nota_')) separarNota(fila, this.borrador.ahora.fila.idioma_origen, campo.value);
      fila[celda] = campo.value;
    }
    campo.classList.remove('mal');
    this.verFechas();
    this.tocado();
  }

  /** Al cambiar de tipo, la aparición y el desvanecimiento por defecto del nuevo (si no se habían tocado) y sus categorías. */
  cambiarTipo(tipo) {
    const { fila } = this.borrador.ahora;
    if (Number(fila.gestacion || 0) === DEFECTOS[fila.tipo][0] && Number(fila.repercusion || 0) === DEFECTOS[fila.tipo][1]) {
      [fila.gestacion, fila.repercusion] = DEFECTOS[tipo].map(String);
    }
    fila.tipo = tipo;
    this.dibujarPestana(); // en una persona, las fechas son su nacimiento y su muerte
    this.cuerpo.querySelector('[data-celda="tipo"]').focus();
  }

  /** «Título (alemán)»: un campo que va por idiomas. */
  enIdioma(clave) {
    const { cfg } = this.acciones.contexto();
    return cfg.idiomas.length > 1 ? `${cfg.t(clave)} (${cfg.nombreIdioma(this.borrador.idioma)})` : cfg.t(clave);
  }

  campo(etiqueta, celda, fila, extra = '') {
    return `<label class="ajustes-campo"><span>${escapar(etiqueta)}</span><input data-celda="${celda}" autocomplete="off" value="${escapar(fila[celda])}" ${extra}></label>`;
  }

  /** Un texto que puede ser el mismo en todos los idiomas: si es solo del que se está escribiendo, lo dice. `area`: en varias líneas. */
  campoComun(clave, columna, fila, { extra = '', area = false } = {}) {
    const { cfg } = this.acciones.contexto(), { idioma } = this.borrador, celda = celdaComun(fila, columna, idioma);
    const etiqueta = celda === columna ? cfg.t(clave) : this.enIdioma(clave), valor = fila[celda] || fila[columna] || '', suyo = `data-celda="${celda}" data-campo="${columna}"`;
    return `<label class="ajustes-campo"><span>${escapar(etiqueta)}</span>${area ? `<textarea ${suyo} rows="2">${escapar(valor)}</textarea>` : `<input ${suyo} autocomplete="off" value="${escapar(valor)}" ${extra}>`}</label>`;
  }

  /** Cómo está escrito en los datos que una fecha no es aproximada: «no» o vacío. Así, marcarlo y desmarcarlo no es un cambio. */
  sinMarca(columna, fila) {
    const { inicio, panel } = this.borrador;
    const antes = fila === this.borrador.ahora.fila ? inicio?.fila : inicio?.paneles.find(p => p.panel_id === panel);
    return antes?.[`${columna}_aprox`] === 'no' ? 'no' : '';
  }

  campoFecha(columna, etiqueta, fila) {
    const { cfg } = this.acciones.contexto();
    const t = clave => escapar(cfg.t(clave));
    return `
      <div class="editor-fecha">
        <label class="ajustes-campo"><span>${escapar(etiqueta)}</span><input data-celda="${columna}" autocomplete="off" placeholder="${t('editor.fecha_ejemplo')}" value="${escapar(fila[columna])}"></label>
        <label class="ajustes-campo"><span>${t('editor.precision')}</span>
          <select data-celda="${columna}_precision">${PRECISIONES.map(p => `<option value="${p}" ${p === (fila[`${columna}_precision`] || '') ? 'selected' : ''}>${t(`editor.precision_${p || 'exacta'}`)}</option>`).join('')}</select>
        </label>
        <label class="ajustes-casilla"><input type="checkbox" data-celda="${columna}_aprox" data-no="${this.sinMarca(columna, fila)}" ${fila[`${columna}_aprox`] === 'si' ? 'checked' : ''}> ${t('editor.aprox')}</label>
        <p class="editor-vista" data-fecha="${columna}"></p>
      </div>`;
  }

  campoEpoca(fila) {
    const { cfg } = this.acciones.contexto();
    const calendarios = [...cfg.calendarios.values()];
    return `
      <div class="editor-fila">
        <label class="ajustes-campo"><span>${escapar(cfg.t('editor.calendario'))}</span>
          <select data-celda="calendario_epoca"><option value="">${escapar(cfg.t('editor.calendario_ninguno'))}</option>${calendarios.map(c =>
            `<option value="${escapar(c.id)}" ${c.id === fila.calendario_epoca ? 'selected' : ''}>${escapar(cfg.campo(c, 'nombre') || c.id)}</option>`).join('')}</select>
        </label>
        ${this.campo(this.enIdioma('editor.fecha_epoca'), `fecha_epoca_${this.borrador.idioma}`, fila)}
      </div>
      <p class="ajustes-ayuda">${escapar(cfg.t('editor.calendario_ayuda'))}</p>`;
  }

  /** Debajo de cada fecha, cómo se entiende (o que no se entiende). */
  verFechas() {
    const { cfg } = this.acciones.contexto();
    for (const p of this.cuerpo.querySelectorAll('[data-fecha]')) {
      const fecha = fechaDe(this.filaDe(p), p.dataset.fecha);
      p.classList.toggle('error', fecha instanceof Error);
      p.textContent = fecha instanceof Error ? cfg.t('editor.fecha_mal') : fecha ? formatearRango(fecha, null, cfg) : '';
      const rango = p.closest('details')?.querySelector('.editor-rango');
      if (rango) rango.textContent = this.rangoDe(this.filaDe(p));
    }
  }

  // ── Datos ──

  htmlDatos() {
    const { cfg } = this.acciones.contexto();
    const t = (clave, v) => escapar(cfg.t(clave, v));
    const { borrador: b } = this;
    const { fila } = b.ahora;
    const i = b.idioma;
    const suyos = idiomasDeFila(fila, cfg.idiomas.map(x => x.codigo));
    const falta = suyos.length && !suyos.includes(i);
    const tipos = ['evento', 'desarrollo', 'persona', 'periodo'].map(v => `<option value="${v}" ${v === fila.tipo ? 'selected' : ''}>${t(`tipo.${v}`)}</option>`).join('');
    const persona = fila.tipo === 'persona';
    const abierto = fila.calendario_epoca || cfg.idiomas.some(x => fila[`fecha_epoca_${x.codigo}`]);
    return `<div data-fila="elemento:">
      ${falta ? `<p class="editor-aviso">${t('editor.otro_idioma', { idioma: cfg.nombreIdioma(i), otros: suyos.map(x => cfg.nombreIdioma(x)).join(', ') })}</p>` : ''}
      ${this.campo(this.enIdioma('editor.titulo'), `titulo_${i}`, fila, `maxlength="150" ${this.ejemplo('titulo')}`)}
      <label class="ajustes-campo"><span>${escapar(this.enIdioma('editor.resumen'))}</span><textarea data-celda="resumen_${i}" rows="2" maxlength="400" ${this.ejemplo('resumen')}>${escapar(fila[`resumen_${i}`])}</textarea></label>
      <div class="editor-fila">
        <label class="ajustes-campo"><span>${t('editor.tipo')}</span><select data-celda="tipo">${tipos}</select></label>
        <label class="ajustes-campo"><span>${t('editor.categoria')}</span><select data-celda="categoria"></select></label>
      </div>
      ${this.campoFecha('inicio', cfg.t(persona ? 'editor.nacimiento' : 'editor.inicio'), fila)}
      ${this.campoFecha('fin', cfg.t(persona ? 'editor.muerte' : 'editor.fin'), fila)}
      <div class="editor-lugar">
        ${this.campo(cfg.t('editor.lugar'), 'lugar', { lugar: fila.lat || fila.lon ? `${fila.lat}, ${fila.lon}` : '' }, 'inputmode="text" placeholder="25.7402, 32.6014"')}
        <button type="button" data-accion="lugar">${t('editor.lugar_elegir')}</button>
      </div>
      <label class="ajustes-campo"><span>${t('editor.impacto')}</span>
        <select data-celda="impacto">${[1, 2, 3, 4, 5].map(n => `<option value="${n}" ${n === Number(fila.impacto) ? 'selected' : ''}>${n} · ${t(`editor.impacto_${n}`)}</option>`).join('')}</select>
      </label>
      <details class="editor-mas" ${abierto ? 'open' : ''}>
        <summary>${t('editor.mas')}</summary>
        <div class="editor-fila">
          ${this.campo(cfg.t('editor.gestacion'), 'gestacion', fila, 'inputmode="decimal"')}
          ${this.campo(cfg.t('editor.repercusion'), 'repercusion', fila, 'inputmode="decimal"')}
        </div>
        ${this.campo(cfg.t('editor.etiquetas'), 'etiquetas', { etiquetas: (fila.etiquetas || '').split('|').join(', ') })}
        ${this.campoEpoca(fila)}
        <label class="ajustes-casilla"><input type="checkbox" data-celda="revisado" data-no="no" ${fila.revisado === 'si' ? 'checked' : ''}> ${t('editor.revisado')}</label>
      </details>
    </div>`;
  }

  /** En un idioma que falta, lo que dice el campo en otro, como ejemplo en gris. */
  ejemplo(prefijo) {
    const { cfg } = this.acciones.contexto();
    const { fila } = this.borrador.ahora;
    const otro = cfg.ordenIdiomas.map(i => fila[`${prefijo}_${i}`]).find(Boolean);
    return otro ? `placeholder="${escapar(otro)}"` : '';
  }

  ponerCategorias() {
    const { cfg } = this.acciones.contexto();
    const { fila } = this.borrador.ahora;
    const valen = [...cfg.categorias.values()].filter(c => !c.tipo || c.tipo === 'todos' || c.tipo === fila.tipo || c.id === fila.categoria)
      .sort((a, b) => (Number(a.orden) || 99) - (Number(b.orden) || 99));
    this.cuerpo.querySelector('[data-celda="categoria"]').innerHTML = valen.map(c =>
      `<option value="${escapar(c.id)}" ${c.id === fila.categoria ? 'selected' : ''}>${escapar(cfg.campo(c, 'nombre') || c.id)}</option>`).join('');
  }

  async elegirLugar() {
    this.apartar();
    const lugar = await this.acciones.onElegirLugar();
    if (!this.borrador) return;
    if (lugar) {
      Object.assign(this.borrador.ahora.fila, { lat: coordenadaComoTexto(lugar.lat, lugar.zoom), lon: coordenadaComoTexto(((lugar.lng + 540) % 360) - 180, lugar.zoom) });
      this.tocado();
    }
    this.abrir(this.borrador);
  }

  // ── Textos: las páginas (o fases) y su contenido ──

  nombrePagina(panel, k) {
    const { cfg } = this.acciones.contexto();
    return panel[`titulo_${this.borrador.idioma}`] || cfg.campo(panel, 'titulo') || cfg.t('editor.pagina_n', { n: k + 1 });
  }

  /** Los años de una página, como se leen: «1618–1625», «hasta 1625» o «ninguna». */
  rangoDe(panel) {
    const { cfg } = this.acciones.contexto();
    const [desde, hasta] = ['desde', 'hasta'].map(c => fechaDe(panel, c)).map(f => (f instanceof Error ? null : f));
    if (desde && hasta) return formatearRango(desde, hasta, cfg);
    if (desde || hasta) return cfg.t(desde ? 'geografia.desde' : 'geografia.hasta', { fecha: formatearRango(desde || hasta, null, cfg) });
    return cfg.t('editor.sin_fechas');
  }

  htmlTextos() {
    const { cfg } = this.acciones.contexto();
    const t = (clave, v) => escapar(cfg.t(clave, v));
    const { borrador: b } = this;
    const { paneles, textos } = b.ahora;
    const i = b.idioma;
    const k = paneles.findIndex(p => p.panel_id === b.panel), panel = paneles[k];
    const varias = paneles.length > 1;
    const otros = cfg.idiomas.map(x => x.codigo).filter(x => x !== i && textos[`${panel.panel_id}.${x}`]);
    const pendiente = porTraducirDe(panel).includes(i);
    const falta = !textos[`${panel.panel_id}.${i}`] && otros.length;
    return `
      ${varias ? `<div class="editor-paginas">
        ${paneles.map((p, n) => `<button type="button" data-pagina="${escapar(p.panel_id)}" aria-pressed="${p === panel}">${n + 1} · ${escapar(this.nombrePagina(p, n))}</button>`).join('')}
        <button type="button" data-accion="pagina" class="editor-anadir">+ ${t('editor.pagina_anadir')}</button>
      </div>` : ''}
      <div data-fila="panel:${escapar(panel.panel_id)}">
        ${varias ? `
        ${this.campo(this.enIdioma('editor.pagina_titulo'), `titulo_${i}`, panel, 'maxlength="150" data-campo="panel_titulo"')}
        <details class="editor-mas">
          <summary>${t('editor.pagina_fechas')} <span class="editor-rango">${escapar(this.rangoDe(panel))}</span></summary>
          <p class="ajustes-ayuda">${t('editor.pagina_fechas_ayuda')}</p>
          ${this.campoFecha('desde', cfg.t('editor.desde'), panel)}
          ${this.campoFecha('hasta', cfg.t('editor.hasta'), panel)}
          ${this.campoEpoca(panel)}
        </details>` : ''}
        ${pendiente || falta ? `<p class="editor-aviso">${t(falta ? 'editor.texto_falta' : 'editor.texto_pendiente', { idioma: cfg.nombreIdioma(i) })}</p>` : ''}
        <div class="editor-texto" data-campo="texto"></div>
        <p class="ajustes-ayuda">${t(varias ? 'editor.texto_ayuda' : 'editor.texto_ayuda_una')}</p>
        ${varias ? this.htmlResaltar(panel) : ''}
        ${otros.length ? `<details class="editor-mas editor-otro" ${falta || pendiente ? 'open' : ''}><summary>${t('editor.otro_texto')}
          <select aria-label="${t('editor.otro_texto')}">${otros.map(x => `<option value="${x}">${escapar(cfg.nombreIdioma(x))}</option>`).join('')}</select></summary>
          <div class="editor-otro-texto" tabindex="0"></div></details>` : ''}
        <div class="editor-acciones">
          ${varias ? `
          <button type="button" data-accion="pagina-antes" ${k === 0 ? 'disabled' : ''}>${IZQUIERDA} ${t('editor.pagina_antes')}</button>
          <button type="button" data-accion="pagina-despues" ${k === paneles.length - 1 ? 'disabled' : ''}>${t('editor.pagina_despues')} ${DERECHA}</button>
          <button type="button" data-accion="pagina-quitar" class="peligro">${t('editor.pagina_quitar')}</button>` : `
          <button type="button" data-accion="pagina">+ ${t('editor.pagina_otra')}</button>`}
        </div>
      </div>`;
  }

  /** Qué formas del elemento se marcan en el mapa mientras se lee una página: con ninguna elegida, todas. */
  htmlResaltar(panel) {
    const { cfg } = this.acciones.contexto();
    const { ahora: { formas }, idioma } = this.borrador;
    const elegidas = new Set((panel.resaltar || '').split('|').filter(Boolean));
    if (!formas.length) return '';
    return `<details class="editor-mas" ${elegidas.size ? 'open' : ''}><summary>${escapar(cfg.t('formas.resaltar'))}</summary>
      <p class="ajustes-ayuda">${escapar(cfg.t('formas.resaltar_ayuda'))}</p>
      <div class="editor-resaltar">${formas.map(f => `<label class="ajustes-casilla"><input type="checkbox" data-celda="resaltar" value="${escapar(f.id)}" ${elegidas.has(f.id) ? 'checked' : ''}>
        <span>${escapar(nombreDeForma(cfg, f, idioma))} <small>${escapar(this.formas.resumen(f))}</small></span></label>`).join('')}</div></details>`;
  }

  montarTexto() {
    const { cfg, modelo: guardado, fuente } = this.acciones.contexto();
    const { borrador: b } = this;
    const modelo = conFormasDelBorrador(guardado, b); // se pueden enlazar las que se acaban de dibujar
    this.verFechas();
    const clave = `${b.panel}.${b.idioma}`;
    this.campoTexto = new CampoTexto(this.cuerpo.querySelector('.editor-texto'), {
      cfg, valor: b.ahora.textos[clave] || '', etiqueta: this.enIdioma('editor.texto'),
      alCambiar: texto => {
        b.ahora.textos[clave] = texto;
        this.cuerpo.querySelector('.editor-texto').classList.remove('mal');
        this.tocado();
      },
      contexto: () => ({ modelo, fuente: this.fuenteConNuevas(fuente), imagenes: new Map([...modelo.imagenes, ...b.ahora.imagenes.map(f => [f.archivo, f])]) }),
      buscarElementos: consulta => this.elementos(consulta),
      buscarFormas: consulta => buscarFormas(modelo, cfg, consulta, { primero: b.id, idioma: b.idioma }),
      imagenes: () => Promise.all(b.ahora.imagenes.map(async f => ({ archivo: f.archivo, url: await this.urlDe(f.archivo) }))),
      anadirImagen: archivo => this.anadirImagen(archivo),
    });
    const otro = this.cuerpo.querySelector('.editor-otro select');
    if (!otro) return;
    // El texto de otro idioma, tal cual (con su Markdown), para copiar de ahí los enlaces y las imágenes.
    const ver = () => { this.cuerpo.querySelector('.editor-otro-texto').textContent = b.ahora.textos[`${b.panel}.${otro.value}`]; };
    otro.addEventListener('click', e => e.preventDefault()); // que elegir el idioma no pliegue el recuadro
    otro.addEventListener('change', ver);
    // Se empieza por uno que esté al día.
    const alDia = [...otro.options].find(o => !porTraducirDe(b.ahora.paneles.find(p => p.panel_id === b.panel)).includes(o.value));
    if (alDia) otro.value = alDia.value;
    ver();
  }

  elementos(consulta) {
    const { cfg, modelo } = this.acciones.contexto();
    return buscarElementos(modelo, cfg, consulta, { salvo: this.borrador.id, idioma: this.borrador.idioma });
  }

  // ── Relaciones ──

  /** Los tipos de relación, vistos desde este elemento: «parte_de» (de aquí a otro) o «parte_de.inversa» (de otro a aquí). */
  opcionesRelacion(elegida) {
    const { cfg } = this.acciones.contexto();
    return TIPOS_RELACION.flatMap(tipo => (tipo === 'relacionado_con' ? [tipo] : [tipo, `${tipo}.inversa`]))
      .map(v => `<option value="${v}" ${v === elegida ? 'selected' : ''}>${escapar(cfg.t(`relacion.${v}`))}</option>`).join('');
  }

  relacionCon(valor, otro) {
    const { id } = this.borrador;
    const [tipo, inversa] = valor.split('.');
    return inversa ? { origen: otro, destino: id, tipo } : { origen: id, destino: otro, tipo };
  }

  htmlRelaciones() {
    const { cfg, modelo } = this.acciones.contexto();
    const t = clave => escapar(cfg.t(clave));
    const { borrador: b } = this;
    const filas = b.ahora.relaciones.map((r, k) => {
      const inversa = r.destino === b.id;
      const otro = modelo.elementos.get(inversa ? r.origen : r.destino);
      return `<li class="editor-tarjeta" data-fila="relacion:${k}">
        <div class="editor-tarjeta-cabecera">
          <select data-relacion aria-label="${t('editor.relacion_tipo')}">${this.opcionesRelacion(inversa && r.tipo !== 'relacionado_con' ? `${r.tipo}.inversa` : r.tipo)}</select>
          <span class="editor-tarjeta-titulo">${escapar(otro ? cfg.campo(otro.fila, 'titulo') : inversa ? r.origen : r.destino)}${otro ? ` <small>${escapar(formatearRango(otro.inicio, otro.fin, cfg))}</small>` : ''}</span>
          <button type="button" class="editor-quitar" data-accion="relacion-quitar" aria-label="${t('editor.quitar')}" title="${t('editor.quitar')}">${CRUZ}</button>
        </div>
        ${this.campo(this.enIdioma('editor.nota_opcional'), `nota_${b.idioma}`, r)}
      </li>`;
    }).join('');
    return `
      <p class="ajustes-ayuda">${t('editor.relaciones_ayuda')}</p>
      <ul class="editor-lista">${filas}</ul>
      <section class="editor-nueva">
        <h3>${t('editor.relacion_anadir')}</h3>
        <select class="editor-relacion-tipo" aria-label="${t('editor.relacion_tipo')}">${this.opcionesRelacion('parte_de')}</select>
        <div class="editor-relacion-otro"></div>
      </section>`;
  }

  montarRelaciones() {
    const { cfg } = this.acciones.contexto();
    const { relaciones } = this.borrador.ahora;
    const repetida = nueva => relaciones.some(r => claveRelacion(r) === claveRelacion(nueva));
    this.cuerpo.querySelectorAll('[data-relacion]').forEach(campo => campo.addEventListener('change', () => {
      const fila = this.filaDe(campo);
      const nueva = this.relacionCon(campo.value, fila.origen === this.borrador.id ? fila.destino : fila.origen);
      if (repetida(nueva)) this.mensaje(cfg.t('editor.relacion_repetida'), true);
      else { Object.assign(fila, nueva); this.tocado(); this.mensaje(''); }
      this.dibujarPestana();
    }));
    buscador(this.cuerpo.querySelector('.editor-relacion-otro'), {
      cfg, etiqueta: cfg.t('texto.buscar_elemento'), buscar: consulta => (consulta ? this.elementos(consulta) : []), enfocar: false,
      alElegir: ({ id }) => {
        const nueva = this.relacionCon(this.cuerpo.querySelector('.editor-relacion-tipo').value, id);
        if (repetida(nueva)) { this.mensaje(cfg.t('editor.relacion_repetida'), true); return; }
        relaciones.push(nueva);
        this.tocado();
        this.editar();
      },
    });
  }

  // ── Fuentes ──

  htmlFuentes() {
    const { cfg } = this.acciones.contexto();
    const t = clave => escapar(cfg.t(clave));
    const { fuentes } = this.borrador.ahora;
    const filas = fuentes.map((f, k) => `
      <li class="editor-tarjeta" data-fila="fuente:${k}">
        <div class="editor-tarjeta-cabecera">
          <select data-celda="tipo" aria-label="${t('editor.fuente_tipo')}">${TIPOS_FUENTE.map(v => `<option value="${v}" ${v === f.tipo ? 'selected' : ''}>${t(`fuente.${v}`)}</option>`).join('')}</select>
          <span class="editor-tarjeta-titulo"></span>
          <button type="button" class="editor-quitar" data-accion="fuente-sube" ${k ? '' : 'disabled'} aria-label="${t('editor.subir_puesto')}" title="${t('editor.subir_puesto')}">${ARRIBA}</button>
          <button type="button" class="editor-quitar" data-accion="fuente-baja" ${k < fuentes.length - 1 ? '' : 'disabled'} aria-label="${t('editor.bajar_puesto')}" title="${t('editor.bajar_puesto')}">${ABAJO}</button>
          <button type="button" class="editor-quitar" data-accion="fuente-quitar" aria-label="${t('editor.quitar')}" title="${t('editor.quitar')}">${CRUZ}</button>
        </div>
        ${this.campoComun('editor.referencia', 'referencia', f, { area: true })}
        ${this.campo(cfg.t('editor.url'), 'url', f, 'type="url" inputmode="url" placeholder="https://…"')}
        ${this.campoComun('editor.nota_fuente', 'nota', f)}
      </li>`).join('');
    return `
      <p class="ajustes-ayuda">${t('editor.fuentes_ayuda')}</p>
      <ul class="editor-lista">${filas}</ul>
      <div class="editor-acciones"><button type="button" data-accion="fuente">+ ${t('editor.fuente_anadir')}</button></div>`;
  }

  // ── Imágenes ──

  /** Los datos con las imágenes que se acaban de añadir. */
  fuenteConNuevas(fuente) {
    const nuevas = this.borrador.archivos;
    return { text: ruta => fuente.text(ruta), blob: ruta => nuevas[ruta.replace(/^contenido\//, '')] || fuente.blob(ruta) };
  }

  async urlDe(archivo) {
    if (!this.urls.has(archivo)) {
      const blob = await this.fuenteConNuevas(this.acciones.contexto().fuente).blob(`contenido/${archivo}`);
      if (blob) this.urls.set(archivo, URL.createObjectURL(blob));
    }
    return this.urls.get(archivo) || '';
  }

  /** Las páginas en cuyos textos sale una imagen. */
  paginasCon(archivo) {
    const { paneles, textos } = this.borrador.ahora;
    return paneles.map((p, k) => [p, k]).filter(([p]) => Object.entries(textos).some(([c, texto]) => c.startsWith(`${p.panel_id}.`) && imagenesDe(texto).includes(archivo)))
      .map(([p, k]) => (paneles.length > 1 ? this.nombrePagina(p, k) : this.titulo()));
  }

  htmlImagenes() {
    const { cfg } = this.acciones.contexto();
    const t = (clave, v) => escapar(cfg.t(clave, v));
    const filas = this.borrador.ahora.imagenes.map((f, k) => {
      const paginas = this.paginasCon(f.archivo);
      return `<li class="editor-tarjeta editor-imagen" data-fila="imagen:${k}">
        <img alt="" data-archivo="${escapar(f.archivo)}">
        <div>
          <div class="editor-tarjeta-cabecera"><span class="editor-tarjeta-titulo">${escapar(f.archivo.split('/').pop())}</span>
            <button type="button" class="editor-quitar" data-accion="imagen-quitar" aria-label="${t('editor.quitar')}" title="${t('editor.quitar')}">${CRUZ}</button></div>
          <div class="editor-fila">
            ${this.campoComun('imagenes.autor', 'autor', f)}
            ${this.campoComun('imagenes.licencia', 'licencia', f, { extra: 'list="editor-licencias"' })}
          </div>
          ${this.campo(cfg.t('imagenes.pagina'), 'fuente_url', f, 'type="url" inputmode="url" placeholder="https://…"')}
          <p class="ajustes-ayuda">${paginas.length ? t('imagenes.usada', { paginas: paginas.map(p => cfg.comillas(p)).join(', ') })
            : `${t('imagenes.sin_usar')} <button type="button" class="ajustes-enlace" data-accion="imagen-poner">${t('imagenes.poner')}</button>`}</p>
        </div>
      </li>`;
    }).join('');
    return `
      <p class="ajustes-ayuda">${t('imagenes.ayuda')}</p>
      <ul class="editor-lista">${filas}</ul>
      <datalist id="editor-licencias">${[cfg.t('imagenes.licencia_publica'), ...LICENCIAS_CC, cfg.t('imagenes.licencia_mia')].map(l => `<option value="${escapar(l)}">`).join('')}</datalist>
      <div class="editor-acciones"><label class="editor-subir"><input type="file" accept="image/*" hidden><span>+ ${t('imagenes.anadir')}</span></label></div>`;
  }

  montarImagenes() {
    this.cuerpo.querySelector('input[type="file"]').addEventListener('change', async e => {
      if (e.target.files[0] && await this.anadirImagen(e.target.files[0])) this.editar();
    });
    this.cuerpo.querySelectorAll('img[data-archivo]').forEach(async img => { const url = await this.urlDe(img.dataset.archivo); if (url) img.src = url; });
  }

  /** Añade una imagen del dispositivo al elemento (ya reducida). Devuelve su ruta, o null si no se puede leer. */
  async anadirImagen(archivo) {
    const { cfg } = this.acciones.contexto();
    const { borrador: b } = this;
    this.mensaje(cfg.t('imagenes.preparando'));
    try {
      const { blob, extension } = await prepararImagen(archivo);
      const ruta = rutaDeImagen(b.id, archivo.name, extension, new Set(b.ahora.imagenes.map(f => f.archivo)));
      b.archivos[ruta] = blob;
      b.ahora.imagenes.push({ archivo: ruta, autor: '', licencia: '' });
      this.tocado();
      this.dibujarBarra();
      this.mensaje(cfg.t('imagenes.anadida'));
      return ruta;
    } catch (error) {
      console.warn(error);
      this.mensaje(cfg.t('imagenes.error', { nombre: archivo.name }), true);
      return null;
    }
  }

  async quitarImagen(k) {
    const { cfg } = this.acciones.contexto();
    const { borrador: b } = this;
    const { archivo } = b.ahora.imagenes[k];
    const nombre = archivo.split('/').pop();
    const ajenos = await this.acciones.usosDeImagen(archivo, b.id);
    if (ajenos.length) { this.mensaje(cfg.t('imagenes.ajena', { titulos: ajenos.map(x => cfg.comillas(x)).join(', ') }), true); return; }
    if (this.paginasCon(archivo).length) {
      const seguro = await elegir({
        titulo: cfg.t('imagenes.quitar_titulo', { nombre }), texto: cfg.t('imagenes.quitar_texto'),
        opciones: [{ id: 'quitar', texto: cfg.t('imagenes.quitar'), peligro: true }], cancelar: cfg.t('editor.cancelar'),
      });
      if (!seguro) return;
    }
    const { textos } = b.ahora;
    for (const clave of Object.keys(textos)) if (imagenesDe(textos[clave]).includes(archivo)) textos[clave] = quitarImagenes(textos[clave], new Set([archivo]));
    b.ahora.imagenes.splice(k, 1);
    delete b.archivos[archivo];
    this.tocado();
    this.editar();
  }

  /** Pone una imagen al final del texto de la página que se está editando, y va a él para escribir el pie. */
  ponerImagen(k) {
    const { archivo } = this.borrador.ahora.imagenes[k];
    this.borrador.pestana = 'textos';
    this.editar();
    const { area } = this.campoTexto;
    area.setSelectionRange(area.value.length, area.value.length);
    this.campoTexto.ponerImagen(archivo);
  }

  // ── Botones ──

  async ejecutar(accion, boton) {
    const { cfg } = this.acciones.contexto();
    const { borrador: b } = this;
    const k = Number(boton.closest('[data-fila]')?.dataset.fila.split(':')[1]);
    const hecho = () => { this.tocado(); this.editar(); };
    if (accion.startsWith('forma-')) { await this.formas.ejecutar(accion, k, boton); return; }
    switch (accion) {
      case 'cerrar': this.cerrar(); break;
      case 'lugar': this.elegirLugar(); break;
      case 'ver': this.ver(); break;
      case 'guardar': this.guardar(); break;
      case 'volver': this.editar(); break;
      case 'subir': case 'aqui': this.confirmar(accion === 'subir'); break;
      case 'descartar': this.descartar(); break;
      case 'pagina': b.panel = anadirPanel(b.ahora); hecho(); this.cuerpo.querySelector('[data-campo="panel_titulo"]').focus(); break;
      case 'pagina-antes': moverPanel(b.ahora, b.panel, -1); hecho(); break;
      case 'pagina-despues': moverPanel(b.ahora, b.panel, 1); hecho(); break;
      case 'pagina-quitar': this.quitarPagina(); break;
      case 'relacion-quitar': b.ahora.relaciones.splice(k, 1); hecho(); break;
      case 'fuente': b.ahora.fuentes.push({ tipo: 'web', referencia: '' }); hecho(); this.cuerpo.querySelector('.editor-lista > :last-child textarea').focus(); break;
      case 'fuente-quitar': b.ahora.fuentes.splice(k, 1); hecho(); break;
      case 'fuente-sube': case 'fuente-baja': {
        const [fuente] = b.ahora.fuentes.splice(k, 1);
        b.ahora.fuentes.splice(k + (accion === 'fuente-sube' ? -1 : 1), 0, fuente);
        hecho();
        break;
      }
      case 'imagen-quitar': this.quitarImagen(k); break;
      case 'imagen-poner': this.ponerImagen(k); break;
      default: this.mensaje(cfg.t('error.otro', { detalle: accion }), true);
    }
  }

  async quitarPagina() {
    const { cfg } = this.acciones.contexto();
    const { borrador: b } = this;
    const k = b.ahora.paneles.findIndex(p => p.panel_id === b.panel);
    if (Object.entries(b.ahora.textos).some(([c, texto]) => c.startsWith(`${b.panel}.`) && texto.trim())) {
      const seguro = await elegir({
        titulo: cfg.t('editor.pagina_quitar_titulo', { titulo: this.nombrePagina(b.ahora.paneles[k], k) }), texto: cfg.t('editor.pagina_quitar_texto'),
        opciones: [{ id: 'quitar', texto: cfg.t('editor.pagina_quitar'), peligro: true }], cancelar: cfg.t('editor.cancelar'),
      });
      if (!seguro) return;
    }
    quitarPanel(b.ahora, b.panel);
    b.panel = b.ahora.paneles[Math.min(k, b.ahora.paneles.length - 1)].panel_id;
    this.tocado();
    this.editar();
  }

  async descartar() {
    const { cfg } = this.acciones.contexto();
    if (hayCambios(this.borrador)) {
      const seguro = await elegir({
        titulo: cfg.t('editor.descartar_titulo'), texto: cfg.t('editor.descartar_texto'),
        opciones: [{ id: 'descartar', texto: cfg.t('editor.descartar'), peligro: true }], cancelar: cfg.t('editor.volver'),
      });
      if (!seguro) return;
    }
    this.olvidar();
  }

  // ── Guardar ──

  /** Lo escrito, listo para guardar; o null si falta algo o no ha cambiado nada (y entonces lo dice). */
  revisado() {
    const { cfg, modelo } = this.acciones.contexto();
    const { borrador: b } = this;
    const fuentes = b.ahora.fuentes.filter(f => !enBlanco(f));
    if (fuentes.length < b.ahora.fuentes.length) { b.ahora.fuentes = fuentes; this.editar(); }
    const { ahora, problemas } = preparar(b.inicio, b.ahora, { idiomas: cfg.idiomas.map(i => i.codigo), idioma: b.idioma, categorias: cfg.categorias, imagenes: modelo.imagenes.keys(), sinMarcar: this.sinMarcar });
    if (problemas.length) { this.ensenar(problemas); return null; }
    if (b.inicio && iguales(ahora, b.inicio)) { this.mensaje(cfg.t('editor.sin_cambios'), true); return null; }
    return ahora;
  }

  /** Va al primer problema (a su pestaña, su página y su idioma), lo señala y lo explica. */
  ensenar(problemas) {
    const { cfg } = this.acciones.contexto();
    const { borrador: b } = this;
    const [p] = problemas;
    b.pestana = p.pestana;
    if (p.panel && b.ahora.paneles.some(x => x.panel_id === p.panel)) b.panel = p.panel;
    if (p.idioma) b.idioma = p.idioma;
    this.editar();
    const ambito = p.indice === undefined ? this.cuerpo : this.cuerpo.querySelectorAll('.editor-lista > *')[p.indice];
    const celda = { titulo: `titulo_${b.idioma}`, resumen: `resumen_${b.idioma}` }[p.campo] || p.campo;
    const campo = ambito?.querySelector(`[data-campo="${p.campo}"], [data-celda="${celda}"]`);
    campo?.closest('details')?.setAttribute('open', '');
    campo?.classList.add('mal');
    (campo?.matches('.editor-texto') ? campo.querySelector('textarea') : campo)?.focus();
    const nombre = campo?.matches('.editor-texto') ? this.enIdioma('editor.texto') : campo?.closest('label')?.firstElementChild.textContent || '';
    this.mensaje(cfg.t(p.clave, { campo: nombre, ...p.datos }) + (problemas.length > 1 ? ` ${cfg.t('editor.mal_mas', { n: problemas.length - 1 })}` : ''), true);
  }

  ver() {
    const instantanea = this.revisado();
    if (!instantanea) return;
    clearTimeout(this.temporizador);
    this.acciones.onBorrador(this.borrador);
    this.apartar(); // se vuelve desde la vista previa
    this.acciones.onVer(this.borrador, instantanea);
  }

  /** «Guardar…»: qué cambia, qué idiomas quedan por traducir y dónde se guarda. Si no hay nada que decidir, se guarda ya. */
  guardar() {
    const { cfg } = this.acciones.contexto();
    const { borrador: b } = this;
    const t = (clave, v) => escapar(cfg.t(clave, v));
    this.sinMarcar.clear();
    const instantanea = this.revisado();
    if (!instantanea) return;
    const idiomas = cfg.idiomas.map(i => i.codigo);
    const pendientes = pendientesDe(b.inicio, instantanea, { idiomas, idioma: b.idioma });
    const optativos = idiomas.filter(i => pendientes.some(p => p.opcionales.includes(i)));
    const obligados = idiomas.filter(i => pendientes.some(p => p.obligadas.includes(i)));
    if (this.puedeSubir === false && !optativos.length && b.inicio) { this.confirmar(false); return; }

    this.hoja = true;
    this.campoTexto?.liberar();
    this.campoTexto = null;
    this.dibujarBarra();
    this.mensaje('');
    const cambios = b.inicio ? describir(b.inicio, instantanea, this.acciones.contexto()) : [];
    const nombres = lista => lista.map(i => cfg.nombreIdioma(i)).join(', ');
    const subir = this.puedeSubir !== false;
    this.cuerpo.innerHTML = `
      <h3 class="editor-hoja-titulo">${t(b.inicio ? 'guardar.titulo' : 'guardar.titulo_nuevo', { titulo: this.titulo() })}</h3>
      ${cambios.length ? `<ul class="editor-resumen">${cambios.map(c => `<li>${escapar(c.etiqueta)}</li>`).join('')}</ul>` : ''}
      ${optativos.length ? `<fieldset class="editor-idiomas-pendientes">
        <legend>${t('guardar.por_traducir')}</legend>
        ${optativos.map(i => `<label class="ajustes-casilla"><input type="checkbox" value="${i}" checked> ${escapar(cfg.nombreIdioma(i))}</label>`).join('')}
        <p class="ajustes-ayuda">${t('guardar.por_traducir_ayuda')}</p>
      </fieldset>` : ''}
      ${obligados.length ? `<p class="ajustes-ayuda">${t('guardar.sin_texto', { idiomas: nombres(obligados) })}</p>` : ''}
      <div class="pregunta-opciones">
        ${subir ? `<button type="button" class="pregunta-opcion" data-accion="subir"><span class="pregunta-nombre">${t('guardar.subir')}</span><span class="pregunta-ayuda">${t('guardar.subir_ayuda')}</span></button>` : ''}
        <button type="button" class="pregunta-opcion" data-accion="aqui"><span class="pregunta-nombre">${t('guardar.aqui')}</span><span class="pregunta-ayuda">${t(subir ? 'guardar.aqui_ayuda' : 'guardar.aqui_solo')}</span></button>
      </div>`;
    this.cuerpo.scrollTop = 0;
    this.cuerpo.querySelectorAll('.editor-idiomas-pendientes input').forEach(c => c.addEventListener('change', () => {
      if (c.checked) this.sinMarcar.delete(c.value); else this.sinMarcar.add(c.value);
    }));
    this.cuerpo.querySelector('.pregunta-opcion').focus();
  }

  async confirmar(subir) {
    const { cfg } = this.acciones.contexto();
    const instantanea = this.revisado();
    if (!instantanea) return;
    const botones = this.dialogo.querySelectorAll('button');
    botones.forEach(b => { b.disabled = true; });
    if (subir) this.mensaje(cfg.t('editor.subiendo'));
    try {
      if (await this.acciones.onGuardar(this.borrador, instantanea, { subir })) await this.olvidar();
      else this.mensaje('');
    } catch (error) {
      console.error(error);
      this.mensaje(error.message, true);
    } finally {
      botones.forEach(b => { b.disabled = false; });
    }
  }
}
