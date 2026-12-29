/**
 * El panel de un elemento: título, fechas, fases, texto, relaciones y fuentes;
 * al final, «Cambiar», «Exportar para Claude» y «Borrar». Si se ha llegado a él
 * desde otro, arriba hay una flecha para volver (recorrido.js). Si se ha cambiado en
 * este dispositivo, una marca lo dice bajo las fechas; y si el texto cambió en
 * otro idioma y el de la app no está al día, un aviso permite ver aquel.
 *
 * Al abrirlo se muestra la fase que corresponde al año del deslizador. Si el
 * deslizador se mueve con el panel abierto, la fase cambia con él; y al pasar
 * de fase con las flechas, el deslizador salta a esa fase (salvo que
 * `paneles.mover_deslizador` diga `no` en ajustes.csv).
 */

import { formatearRango, fechaEnCalendario } from './fechas.js';
import { colorDeForma, panelEn } from './modelo.js';
import { markdownAHtml, cargarImagenes, creditoDe, dibujarEsquemas, extraerNotas } from './markdown.js';
import { simboloComoUrl } from './iconos.js';
import { porTraducirDe } from './editor-datos.js';
import { conTecla } from './atajos.js';

const escapar = texto => String(texto).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class Paneles {
  /**
   * @param {HTMLElement} contenedor
   * @param {object} eventos
   * @param {(id: string) => void} eventos.onIrAElemento  al pulsar un enlace o una relación
   * @param {(anio: number) => void} eventos.onIrAAnio     al cambiar de fase con las flechas
   * @param {(id: string) => void} eventos.onResaltarForma al pasar por un enlace «forma:» ('' al salir)
   * @param {(id: string) => void} eventos.onIrAForma      al pulsar un enlace «forma:»
   * @param {(ids: string[]) => void} [eventos.onMarcarFormas]  las formas que marca la página que se lee (`resaltar`)
   * @param {() => void} eventos.onCerrar
   * @param {() => void} [eventos.onDejar]   justo antes de cerrarlo, con el elemento aún abierto
   * @param {(sentido: number) => string|null} [eventos.hayPaso]  el título del elemento de antes (-1) o del siguiente (1)
   *   del recorrido, o null
   * @param {(sentido: number) => void} [eventos.onPaso]  volver a él
   * @param {(id: string) => void} [eventos.onExportar]   «Exportar para Claude»
   * @param {(id: string) => void} [eventos.onEditar]     «Cambiar» (solo si `editable`)
   * @param {(elemento) => boolean} [eventos.editable]   si un elemento se puede cambiar en la app
   * @param {(id: string) => void} [eventos.onBorrar]     «Borrar» (solo si `borrable`)
   * @param {(elemento) => boolean} [eventos.borrable]   si un elemento se puede borrar desde la app
   * @param {(id: string) => boolean} [eventos.aMedias]  si se dejó a medias en el editor
   * @param {(id: string) => string} [eventos.cambio]    cómo está en este dispositivo: 'nuevo', 'cambiado', 'enviado',
   *   'choque' o '' (como en los datos)
   * @param {(id: string) => void} [eventos.onCambio]    al pulsar esa marca
   * @param {(contenedor, nodo) => void} [eventos.onVerImagen] al tocar una imagen o un esquema del texto
   * @param {(elemento) => object[]} [eventos.sustituidas] los nombres de las formas del mapa político que
   *   sustituyen sus manchas
   */
  constructor(contenedor, { onIrAElemento, onIrAAnio, onResaltarForma, onIrAForma, onMarcarFormas, onCerrar, onExportar, onEditar, editable, aMedias, onBorrar, borrable, cambio, onCambio, onVerImagen, sustituidas, soloSeleccion, onSoloSeleccion, onDejar, hayPaso, onPaso }) {
    this.contenedor = contenedor;
    this.onIrAElemento = onIrAElemento;
    this.onIrAAnio = onIrAAnio;
    this.onResaltarForma = onResaltarForma || (() => {});
    this.onIrAForma = onIrAForma || (() => {});
    this.onMarcarFormas = onMarcarFormas || (() => {});
    this.onCerrar = onCerrar;
    this.onExportar = onExportar;
    this.onEditar = onEditar;
    this.editable = editable || (() => false);
    this.onBorrar = onBorrar;
    this.borrable = borrable || (() => false);
    this.aMedias = aMedias || (() => false);
    this.cambio = cambio || (() => '');
    this.onCambio = onCambio;
    this.onVerImagen = onVerImagen;
    this.sustituidas = sustituidas || (() => []);
    // «Su área, solo al seleccionarlo»: lo que está elegido para un elemento (true o false) y la función que lo cambia.
    this.soloSeleccion = soloSeleccion || (() => false);
    this.onSoloSeleccion = onSoloSeleccion;
    this.onDejar = onDejar || (() => {});
    this.hayPaso = hayPaso || (() => null);
    this.onPaso = onPaso;
    this.abiertoEn = null; // el año con el que se abrió
    this.elemento = null;
    this.panel = null;
    this.urls = [];
    this.turno = 0; // para descartar cargas de texto que llegan tarde
    this.simbolos = new Map();
    this.completo = false; // el panel ocupa toda la pantalla (para leer)
    // El botón «atrás» (el del navegador o el del móvil) sale de la pantalla completa en vez de salir de la app
    // (pero no si solo cierra el visor de imágenes abierto encima: entonces el paso del panel sigue ahí).
    window.addEventListener('popstate', () => { if (this.completo && !history.state?.panelCompleto) this.setCompleto(false, false); });
  }

  /** Datos con los que trabaja (se vuelve a llamar al recargar los datos o cambiar de idioma). */
  setContexto(cfg, modelo, fuente) {
    this.cfg = cfg;
    this.modelo = modelo;
    this.fuente = fuente;
    this.simbolos.clear();
  }

  get abierto() { return Boolean(this.elemento); }

  /** Abre un elemento en la fase del año `anio`, o en el panel `panelId` si se da. La promesa se cumple cuando está también el texto. */
  abrir(id, anio, panelId) {
    const elemento = this.modelo.elementos.get(id);
    if (!elemento) return Promise.resolve();
    this.elemento = elemento;
    this.panel = elemento.paneles.find(p => p.id === panelId) || panelEn(elemento, anio);
    this.abiertoEn = anio;
    this.contenedor.hidden = false;
    return this.dibujar();
  }

  /**
   * Un enlace a una forma del mapa se escribe del color de esa forma; al pasar
   * por encima la resalta en el mapa, y al pulsarlo la muestra.
   */
  prepararEnlaceForma(enlace) {
    const id = enlace.dataset.forma;
    const entrada = this.modelo.formas?.get(id);
    if (!entrada) { enlace.classList.add('enlace-roto'); return; }
    enlace.style.setProperty('--color-forma', colorDeForma(this.cfg, entrada.elemento, entrada.forma));
    for (const [evento, valor] of [['mouseenter', id], ['focus', id], ['mouseleave', ''], ['blur', '']]) {
      enlace.addEventListener(evento, () => this.onResaltarForma(valor));
    }
    enlace.addEventListener('click', e => { e.preventDefault(); this.onIrAForma(id); });
  }

  /**
   * Un enlace a otro elemento lleva a él. Si ese elemento no existe (se
   * borró, o el texto lo enlaza antes de que se añada), se queda en texto
   * normal: en cuanto exista, el enlace funcionará solo.
   */
  prepararEnlaceElemento(enlace) {
    const id = enlace.dataset.elemento;
    if (!this.modelo.elementos.has(id)) {
      enlace.classList.add('enlace-roto');
      enlace.removeAttribute('href');
      enlace.title = this.cfg.t('panel.enlace_sin_elemento');
      return;
    }
    enlace.addEventListener('click', e => { e.preventDefault(); this.onIrAElemento(id); });
  }

  /**
   * Pantalla completa (para leer con calma) o no. Al entrar se apunta un paso
   * en el historial: así el botón «atrás» del móvil sale de ella; al salir con
   * el botón del panel o con Esc, se quita ese paso (`historial`).
   */
  setCompleto(completo, historial = true) {
    if (completo === this.completo) return;
    this.completo = completo;
    this.contenedor.classList.toggle('panel-completo', completo);
    if (historial) {
      if (completo) history.pushState({ panelCompleto: true }, '');
      else if (history.state?.panelCompleto) history.back();
    }
    this.ponerBotonCompleto();
  }

  ponerBotonCompleto() {
    const boton = this.contenedor.querySelector('.panel-ampliar');
    if (!boton) return;
    const texto = this.cfg.t(this.completo ? 'panel.reducir' : 'panel.ampliar');
    boton.setAttribute('aria-label', texto);
    boton.title = conTecla(texto, 'completo');
    boton.setAttribute('aria-pressed', String(this.completo));
    boton.innerHTML = this.completo
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
  }

  cerrar() {
    if (this.elemento) this.onDejar();
    this.setCompleto(false);
    this.turno++; // el texto que se estuviera leyendo ya no se enseña
    this.elemento = null;
    this.panel = null;
    this.contenedor.hidden = true;
    this.liberarImagenes();
    this.onResaltarForma('');
    this.onMarcarFormas([]);
    this.onCerrar?.();
  }

  /**
   * El deslizador se ha movido: si el panel abierto tiene fases, se muestra la
   * de ese año. Los paneles que empiezan a la vez (páginas sin fechas propias)
   * no cambian solos: el que se está leyendo se queda. Tampoco cuando el
   * deslizador solo llega al año con el que se abrió.
   */
  alCambiarAnio(anio) {
    if (!this.elemento || this.elemento.paneles.length < 2 || anio === this.abiertoEn) return;
    this.abiertoEn = null;
    const panel = panelEn(this.elemento, anio);
    const actual = this.panel;
    const seQueda = actual && anio >= actual.inicio && anio < actual.fin && actual.inicio === panel.inicio;
    if (panel !== actual && !seQueda) {
      this.panel = panel;
      this.dibujarFase();
    }
  }

  /** Vuelve a dibujar el panel abierto (otro idioma o datos nuevos), sin mover lo que se está leyendo. */
  async refrescar() {
    if (!this.elemento) return;
    const elemento = this.modelo.elementos.get(this.elemento.id);
    if (!elemento) { this.cerrar(); return; }
    const panelId = this.panel?.id;
    this.elemento = elemento;
    this.panel = elemento.paneles.find(p => p.id === panelId) || elemento.paneles[0] || null;
    const { scrollTop } = this.contenedor;
    const alto = this.contenedor.querySelector('.panel-texto')?.offsetHeight || 0;
    const listo = this.dibujar();
    const texto = this.contenedor.querySelector('.panel-texto');
    texto.style.minHeight = `${alto}px`; // el hueco del texto, hasta que llegue el nuevo
    this.contenedor.scrollTop = scrollTop;
    await listo;
    texto.style.minHeight = '';
    this.contenedor.scrollTop = scrollTop;
  }

  irAFase(desplazamiento) {
    const paneles = this.elemento.paneles;
    const indice = paneles.indexOf(this.panel) + desplazamiento;
    if (indice < 0 || indice >= paneles.length) return;
    this.panel = paneles[indice];
    this.dibujarFase();
    if (this.cfg.ajusteSiNo('paneles.mover_deslizador', true)) {
      // Un poco dentro de la fase, para que no caiga en el límite con la anterior.
      this.onIrAAnio(this.panel.inicio + Math.min(0.5, (this.panel.fin - this.panel.inicio) / 2));
    }
  }

  liberarImagenes() {
    this.urls.forEach(url => URL.revokeObjectURL(url));
    this.urls = [];
  }

  /** Fecha en el calendario de la época: el texto libre o, si no hay, la calculada. */
  textoEpoca(fila, desde, hasta, calendarioId) {
    const libre = this.cfg.campo(fila, 'fecha_epoca');
    const calendario = this.cfg.calendarios.get(calendarioId);
    const nombre = calendario ? this.cfg.campo(calendario, 'nombre') : calendarioId;
    if (libre) return calendarioId ? this.cfg.t('fecha.epoca', { calendario: nombre, fecha: libre }) : libre;
    if (!calendarioId || !desde) return '';
    const a = fechaEnCalendario(desde, calendarioId, this.cfg);
    const b = hasta ? fechaEnCalendario(hasta, calendarioId, this.cfg) : null;
    if (!a) return '';
    const fecha = b ? this.cfg.t('fecha.rango_largo', { desde: a, hasta: b }) : a;
    return this.cfg.t('fecha.epoca', { calendario: nombre, fecha });
  }

  async simbolo(elemento) {
    const clave = `${elemento.categoria}|${elemento.tipo}`;
    if (!this.simbolos.has(clave)) this.simbolos.set(clave, simboloComoUrl(this.cfg, elemento.categoria, elemento.tipo));
    return this.simbolos.get(clave);
  }

  /** Dibuja el panel entero. La promesa se cumple cuando está también el texto. */
  dibujar() {
    const { cfg, elemento: el } = this;
    const categoria = cfg.categorias.get(el.categoria);
    const varias = el.paneles.length > 1;
    this.contenedor.innerHTML = `
      <header class="panel-cabecera">
        <span class="panel-recorrido" hidden></span>
        <span class="panel-chip"><img class="panel-simbolo" alt=""><span>${escapar(categoria ? cfg.campo(categoria, 'nombre') : el.categoria)} · ${escapar(cfg.t(`tipo.${el.tipo}`))}</span></span>
        <span class="panel-botones">
          <button type="button" class="panel-cerrar panel-ampliar"></button>
          <button type="button" class="panel-cerrar" aria-label="${escapar(cfg.t('panel.cerrar'))}" title="${escapar(cfg.t('panel.cerrar'))}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
          </button>
        </span>
      </header>
      <h2 class="panel-titulo">${escapar(cfg.campo(el.fila, 'titulo'))}</h2>
      <p class="panel-fecha">${escapar(formatearRango(el.inicio, el.fin, cfg))}</p>
      <p class="panel-epoca"></p>
      <p class="panel-marcas"></p>
      <nav class="panel-fases" ${varias ? '' : 'hidden'}>
        <button type="button" class="fase-boton" data-paso="-1" aria-label="${escapar(cfg.t('panel.anterior'))}" title="${escapar(cfg.t('panel.anterior'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>
        <div class="fase-info"><span class="fase-titulo"></span><span class="fase-fecha"></span></div>
        <span class="fase-numero"></span>
        <button type="button" class="fase-boton" data-paso="1" aria-label="${escapar(cfg.t('panel.siguiente'))}" title="${escapar(cfg.t('panel.siguiente'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button>
      </nav>
      <div class="panel-texto markdown"></div>
      <p class="panel-origen"></p>
      <p class="panel-sustituye" hidden></p>
      <section class="panel-relaciones"></section>
      <section class="panel-fuentes"></section>
      ${this.onSoloSeleccion && el.geometrias.some(g => g.forma === 'area' || g.forma === 'difusa') ? `
      <label class="panel-opcion" title="${escapar(cfg.t('panel.solo_seleccion_ayuda'))}">
        <input type="checkbox" data-opcion="solo-seleccion"${this.soloSeleccion(el) ? ' checked' : ''}> ${escapar(cfg.t('panel.solo_seleccion'))}
      </label>` : ''}
      <footer class="panel-acciones"></footer>`;

    const epoca = this.textoEpoca(el.fila, el.inicio, el.fin, el.calendario);
    const pEpoca = this.contenedor.querySelector('.panel-epoca');
    pEpoca.textContent = epoca;
    pEpoca.hidden = !epoca;
    this.simbolo(el).then(url => { const img = this.contenedor.querySelector('.panel-simbolo'); if (img) img.src = url; });
    this.contenedor.querySelector('.panel-cerrar:not(.panel-ampliar)').addEventListener('click', () => this.cerrar());
    this.contenedor.querySelector('.panel-ampliar').addEventListener('click', () => this.setCompleto(!this.completo));
    this.ponerBotonCompleto();
    this.contenedor.querySelectorAll('.fase-boton').forEach(b => b.addEventListener('click', () => this.irAFase(Number(b.dataset.paso))));
    this.dibujarRecorrido();
    this.refrescarBotones();
    this.contenedor.querySelector('[data-opcion="solo-seleccion"]')?.addEventListener('change', e => this.onSoloSeleccion(el.id, e.target.checked));
    this.dibujarSustituidas();
    this.dibujarRelaciones();
    this.dibujarFuentes();
    this.contenedor.scrollTop = 0;
    return this.dibujarFase();
  }

  /** Arriba, una flecha para volver al elemento desde el que se llegó y, si se ha vuelto, otra para ir otra vez al siguiente. */
  dibujarRecorrido() {
    const caja = this.contenedor.querySelector('.panel-recorrido'), titulos = [-1, 1].map(sentido => this.hayPaso(sentido));
    caja.hidden = titulos.every(titulo => titulo === null);
    if (caja.hidden) return;
    caja.innerHTML = titulos.map((titulo, i) => {
      if (titulo === null) return '';
      const texto = this.cfg.t(i ? 'panel.adelante' : 'panel.atras', { titulo });
      return `<button type="button" class="panel-cerrar" data-paso-recorrido="${i ? 1 : -1}" aria-label="${escapar(texto)}" title="${escapar(texto)}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${i ? 'M5 12h14M13 6l6 6-6 6' : 'M19 12H5M11 6l-6 6 6 6'}"/></svg></button>`;
    }).join('');
    caja.querySelectorAll('button').forEach(b => b.addEventListener('click', () => this.onPaso(Number(b.dataset.pasoRecorrido))));
  }

  /** Los botones del final, y las marcas de debajo de las fechas: dependen de lo que se haya hecho en este dispositivo. */
  refrescarBotones() {
    if (!this.elemento) return;
    const { cfg, elemento: el } = this;
    const boton = (accion, clave, ayuda = '', clase = '') => `<button type="button" data-accion="${accion}" class="${clase}" title="${escapar(ayuda && cfg.t(ayuda))}">${escapar(cfg.t(clave))}</button>`;
    this.contenedor.querySelector('.panel-acciones').innerHTML = [
      this.onEditar && this.editable(el) ? boton('editar', this.aMedias(el.id) ? 'panel.seguir' : 'panel.editar', 'panel.editar_ayuda') : '',
      this.onExportar ? boton('exportar', 'panel.exportar', 'panel.exportar_ayuda') : '',
      this.onBorrar && this.borrable(el) ? boton('borrar', 'panel.borrar', 'panel.borrar_ayuda', 'peligro') : '',
    ].join('');
    const cambio = this.cambio(el.id);
    // El título y el resumen que se ven son de una traducción que no está al día.
    const [alDia] = this.idiomasAlDia(el.fila);
    const pendiente = porTraducirDe(el.fila).includes(cfg.idioma) && el.fila[`titulo_${cfg.idioma}`];
    const marcas = this.contenedor.querySelector('.panel-marcas');
    marcas.innerHTML = [
      cambio ? `<button type="button" data-accion="cambio" class="marca-${cambio}" title="${escapar(cfg.t(`cambios.${cambio}_ayuda`))}">${escapar(cfg.t(`cambios.${cambio}`))}</button>` : '',
      pendiente ? `<span title="${escapar(alDia ? cfg.t('panel.titulo_pendiente', { idioma: cfg.nombreIdioma(alDia), titulo: el.fila[`titulo_${alDia}`] }) : '')}">${escapar(cfg.t('panel.por_traducir'))}</span>` : '',
    ].join('');
    marcas.hidden = !marcas.innerHTML;
    const acciones = { editar: this.onEditar, exportar: this.onExportar, borrar: this.onBorrar, cambio: this.onCambio };
    this.contenedor.querySelectorAll('[data-accion]').forEach(b => { b.onclick = () => acciones[b.dataset.accion](el.id); });
  }

  /** Los idiomas de una fila que están al día (el de la app, primero). */
  idiomasAlDia(fila) {
    const marcados = porTraducirDe(fila);
    return this.cfg.ordenIdiomas.filter(i => fila[`titulo_${i}`] && !marcados.includes(i));
  }

  /**
   * La parte que cambia con la fase: su título, sus fechas y su texto. Con
   * `idioma`, el texto en ese idioma (el que está al día, si el de la app no).
   */
  async dibujarFase(idioma = '') {
    const { cfg, elemento: el, panel } = this;
    const turno = ++this.turno;
    const indice = el.paneles.indexOf(panel);
    this.onMarcarFormas(panel?.resaltar || []);
    if (el.paneles.length > 1 && panel) {
      this.contenedor.querySelector('.fase-titulo').textContent = cfg.campo(panel.fila, 'titulo');
      const desde = panel.desde || el.inicio, hasta = panel.hasta || el.fin;
      this.contenedor.querySelector('.fase-fecha').textContent = formatearRango(desde, hasta, cfg);
      this.contenedor.querySelector('.fase-numero').textContent = `${indice + 1}/${el.paneles.length}`;
      const [anterior, siguiente] = this.contenedor.querySelectorAll('.fase-boton');
      anterior.disabled = indice <= 0;
      siguiente.disabled = indice >= el.paneles.length - 1;
    }

    const destino = this.contenedor.querySelector('.panel-texto');
    const origen = this.contenedor.querySelector('.panel-origen');
    if (!panel) { destino.innerHTML = ''; origen.textContent = ''; return; }

    // El texto del idioma actual o, si falta, el del primer idioma de respaldo que esté al día.
    const pendientes = porTraducirDe(panel.fila), [propio, ...otros] = cfg.ordenIdiomas;
    let texto = null, idiomaTexto = null;
    for (const codigo of [idioma || propio, ...otros.filter(i => !pendientes.includes(i)), ...otros, propio]) {
      texto = await this.fuente.text(`contenido/textos/${el.id}/${panel.id}.${codigo}.md`).catch(() => null);
      if (texto) { idiomaTexto = codigo; break; }
    }
    if (turno !== this.turno) return; // mientras tanto se ha pedido otra fase

    this.liberarImagenes();
    if (!texto) {
      destino.innerHTML = `<p class="sin-texto">${escapar(cfg.t('panel.sin_texto'))}</p>`;
    } else {
      destino.innerHTML = markdownAHtml(texto, { propia: cfg.t('nota.propia'), traducida: cfg.t('nota.traducida'), verOriginal: cfg.t('nota.ver_original') });
      this.avisarIdioma(destino, idiomaTexto, pendientes, Boolean(idioma));
      destino.querySelectorAll('.enlace-elemento').forEach(a => this.prepararEnlaceElemento(a));
      destino.querySelectorAll('.enlace-forma').forEach(a => this.prepararEnlaceForma(a));
      await this.prepararNotasTraducidas(destino, idiomaTexto);
      this.urls = await cargarImagenes(destino, this.fuente, ruta => creditoDe(this.modelo.imagenes.get(ruta), this.cfg));
      dibujarEsquemas(destino);
      // Una imagen o un esquema (que se dibuja después) se abre a pantalla completa al tocarlo.
      destino.onclick = e => {
        const nodo = e.target.closest('.figura img[src], pre.mermaid svg');
        if (nodo && this.onVerImagen) { e.preventDefault(); this.onVerImagen(destino, nodo); }
      };
    }
    const partesOrigen = [cfg.t(`origen.${panel.origen || 'claude'}`)];
    if (el.fila.revisado !== 'si') partesOrigen.push(cfg.t('panel.sin_revisar'));
    origen.textContent = partesOrigen.join(' · ');
  }

  /**
   * Encima del texto: que está en otro idioma porque en el de la app no está,
   * o que el de la app no está al día (cambió en otro), con un botón para ver
   * el que sí y volver.
   */
  avisarIdioma(destino, idiomaTexto, pendientes, elegido) {
    const { cfg, panel } = this;
    const alDia = this.idiomasAlDia(panel.fila).find(i => i !== cfg.idioma);
    const nombre = i => cfg.nombreIdioma(i);
    let texto = '', otro = null;
    if (elegido) [texto, otro] = [cfg.t('panel.version_al_dia', { idioma: nombre(idiomaTexto) }), cfg.idioma];
    else if (idiomaTexto !== cfg.idioma) texto = cfg.t('panel.otro_idioma', { idioma: nombre(idiomaTexto) });
    else if (pendientes.includes(cfg.idioma)) [texto, otro] = [alDia ? cfg.t('panel.traduccion_pendiente', { idioma: nombre(alDia) }) : cfg.t('panel.traduccion_varias'), alDia];
    if (!texto) return;
    const aviso = Object.assign(document.createElement('p'), { className: 'otro-idioma', textContent: `${texto} ` });
    if (otro) {
      const boton = Object.assign(document.createElement('button'), { type: 'button', textContent: cfg.t('panel.ver_en', { idioma: nombre(otro) }) });
      boton.addEventListener('click', () => this.dibujarFase(otro === cfg.idioma ? '' : otro));
      aviso.append(boton);
    }
    destino.prepend(aviso);
  }

  /** En las notas traducidas, el botón que alterna entre la traducción y tu texto original. */
  async prepararNotasTraducidas(destino, idiomaTexto) {
    const botones = destino.querySelectorAll('.nota-original');
    if (!botones.length) return;
    const { cfg, elemento: el, panel } = this;
    // El original de cada nota está en el idioma en que se escribió, que puede no ser el del elemento.
    const originales = new Map();
    for (const codigo of cfg.idiomas.map(i => i.codigo).filter(i => i !== idiomaTexto)) {
      const suyas = extraerNotas(await this.fuente.text(`contenido/textos/${el.id}/${panel.id}.${codigo}.md`).catch(() => null));
      for (const [n, nota] of suyas) if (!originales.has(n) || codigo === el.idiomaOrigen) originales.set(n, { nota, codigo });
    }
    botones.forEach(boton => {
      const { nota, codigo } = originales.get(Number(boton.dataset.n)) || {};
      if (!nota) { boton.remove(); return; }
      const caja = boton.closest('.nota');
      const cuerpo = caja.querySelector('.nota-cuerpo'), titulo = caja.querySelector('.nota-titulo');
      const traduccion = cuerpo.innerHTML;
      const htmlOriginal = markdownAHtml(nota, {});
      let mostrandoOriginal = false;
      boton.addEventListener('click', () => {
        mostrandoOriginal = !mostrandoOriginal;
        cuerpo.innerHTML = mostrandoOriginal ? htmlOriginal : traduccion;
        cuerpo.lang = mostrandoOriginal ? codigo : '';
        titulo.textContent = cfg.t(mostrandoOriginal ? 'nota.propia' : 'nota.traducida');
        boton.textContent = cfg.t(mostrandoOriginal ? 'nota.ver_traduccion' : 'nota.ver_original');
      });
    });
  }

  /**
   * Si sus manchas sustituyen formas del mapa político (las del estado que el
   * elemento ya dibuja), lo dice: así se entiende por qué no se ven.
   */
  dibujarSustituidas() {
    const p = this.contenedor.querySelector('.panel-sustituye');
    if (!p || !this.elemento) return;
    const nombres = this.sustituidas(this.elemento).map(n => this.cfg.campo(n, 'nombre')).filter(Boolean);
    p.hidden = !nombres.length;
    p.textContent = nombres.length ? this.cfg.t('panel.sustituye', { formas: nombres.join(', ') }) : '';
  }

  dibujarRelaciones() {
    const { cfg, elemento: el } = this;
    const seccion = this.contenedor.querySelector('.panel-relaciones');
    if (!el.relaciones.length) { seccion.hidden = true; return; }
    const grupos = new Map();
    for (const r of el.relaciones) {
      const clave = r.inversa && r.tipo !== 'relacionado_con' ? `relacion.${r.tipo}.inversa` : `relacion.${r.tipo}`;
      if (!grupos.has(clave)) grupos.set(clave, []);
      grupos.get(clave).push(r);
    }
    let html = `<h3>${escapar(cfg.t('panel.relaciones'))}</h3>`;
    for (const [clave, relaciones] of grupos) {
      html += `<p class="relacion-tipo">${escapar(cfg.t(clave))}</p><ul>`;
      for (const r of relaciones) {
        const otro = this.modelo.elementos.get(r.otro);
        const nota = cfg.campo(r.fila, 'nota');
        html += `<li><a href="#" data-elemento="${escapar(otro.id)}">${escapar(cfg.campo(otro.fila, 'titulo'))}</a>
          <span class="relacion-fecha">${escapar(formatearRango(otro.inicio, otro.fin, cfg))}</span>${nota ? `<span class="relacion-nota">${escapar(nota)}</span>` : ''}</li>`;
      }
      html += '</ul>';
    }
    seccion.innerHTML = html;
    seccion.querySelectorAll('[data-elemento]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); this.onIrAElemento(a.dataset.elemento); }));
  }

  dibujarFuentes() {
    const { cfg, elemento: el } = this;
    const seccion = this.contenedor.querySelector('.panel-fuentes');
    if (!el.fuentes.length) { seccion.hidden = true; return; }
    const items = el.fuentes.map(f => {
      // Solo se enlazan direcciones web normales; cualquier otra cosa se muestra como texto.
      const enlazable = /^https?:\/\//.test(f.url || ''), texto = escapar(cfg.comun(f, 'referencia') || f.url || ''), nota = cfg.comun(f, 'nota');
      const referencia = enlazable ? `<a href="${escapar(f.url)}" target="_blank" rel="noopener">${texto}</a>` : texto;
      return `<li>${referencia}${nota ? ` <span class="fuente-nota">${escapar(nota)}</span>` : ''}</li>`;
    }).join('');
    seccion.innerHTML = `<h3>${escapar(cfg.t('panel.fuentes'))}</h3><ul>${items}</ul>`;
  }
}
