/**
 * El panel de un elemento: título, fechas, fases, texto, relaciones y fuentes;
 * al final, «Exportar para Claude» y, en los elementos hechos a mano,
 * «Cambiar».
 *
 * Al abrirlo se muestra la fase que corresponde al año del deslizador. Si el
 * deslizador se mueve con el panel abierto, la fase cambia con él; y al pasar
 * de fase con las flechas, el deslizador salta a esa fase (salvo que
 * `paneles.mover_deslizador` diga `no` en ajustes.csv).
 */

import { formatearRango, fechaEnCalendario } from './fechas.js';
import { panelEn } from './modelo.js';
import { markdownAHtml, cargarImagenes, dibujarEsquemas, extraerNotas } from './markdown.js';
import { simboloComoUrl } from './iconos.js';

const escapar = texto => String(texto).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class Paneles {
  /**
   * @param {HTMLElement} contenedor
   * @param {object} eventos
   * @param {(id: string) => void} eventos.onIrAElemento  al pulsar un enlace o una relación
   * @param {(anio: number) => void} eventos.onIrAAnio     al cambiar de fase con las flechas
   * @param {(id: string) => void} eventos.onResaltarForma al pasar por un enlace «forma:» ('' al salir)
   * @param {(id: string) => void} eventos.onIrAForma      al pulsar un enlace «forma:»
   * @param {() => void} eventos.onCerrar
   * @param {(id: string) => void} [eventos.onExportar]   «Exportar para Claude»
   * @param {(id: string) => void} [eventos.onEditar]     «Cambiar» (solo si `editable`)
   * @param {(elemento) => boolean} [eventos.editable]   si un elemento se puede cambiar en la app
   * @param {(id: string) => void} [eventos.onBorrar]     «Borrar» (solo si `borrable`)
   * @param {(elemento) => boolean} [eventos.borrable]   si un elemento se puede borrar desde la app
   * @param {(contenedor, nodo) => void} [eventos.onVerImagen] al tocar una imagen o un esquema del texto
   * @param {(elemento) => object[]} [eventos.sustituidas] los nombres de las formas del mapa político que
   *   sustituyen sus manchas
   */
  constructor(contenedor, { onIrAElemento, onIrAAnio, onResaltarForma, onIrAForma, onCerrar, onExportar, onEditar, editable, onBorrar, borrable, onVerImagen, sustituidas, soloSeleccion, onSoloSeleccion }) {
    this.contenedor = contenedor;
    this.onIrAElemento = onIrAElemento;
    this.onIrAAnio = onIrAAnio;
    this.onResaltarForma = onResaltarForma || (() => {});
    this.onIrAForma = onIrAForma || (() => {});
    this.onCerrar = onCerrar;
    this.onExportar = onExportar;
    this.onEditar = onEditar;
    this.editable = editable || (() => false);
    this.onBorrar = onBorrar;
    this.borrable = borrable || (() => false);
    this.onVerImagen = onVerImagen;
    this.sustituidas = sustituidas || (() => []);
    // «Su área, solo al seleccionarlo»: lo que está elegido para un elemento (true o false) y la función que lo cambia.
    this.soloSeleccion = soloSeleccion || (() => false);
    this.onSoloSeleccion = onSoloSeleccion;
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

  /** Abre un elemento en la fase del año `anio`, o en el panel `panelId` si se da. */
  abrir(id, anio, panelId) {
    const elemento = this.modelo.elementos.get(id);
    if (!elemento) return;
    this.elemento = elemento;
    this.panel = elemento.paneles.find(p => p.id === panelId) || panelEn(elemento, anio);
    this.contenedor.hidden = false;
    this.dibujar();
  }

  /**
   * Un enlace a una forma del mapa se escribe del color de esa forma (el de la
   * categoría de su elemento); al pasar por encima la resalta en el mapa, y al
   * pulsarlo la muestra.
   */
  prepararEnlaceForma(enlace) {
    const id = enlace.dataset.forma;
    const entrada = this.modelo.formas?.get(id);
    if (!entrada) { enlace.classList.add('enlace-roto'); return; }
    enlace.style.setProperty('--color-forma', this.cfg.categorias.get(entrada.elemento.categoria)?.color || '#7a6a58');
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
    boton.title = texto;
    boton.setAttribute('aria-pressed', String(this.completo));
    boton.innerHTML = this.completo
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
  }

  cerrar() {
    this.setCompleto(false);
    this.elemento = null;
    this.panel = null;
    this.contenedor.hidden = true;
    this.liberarImagenes();
    this.onResaltarForma('');
    this.onCerrar?.();
  }

  /**
   * El deslizador se ha movido: si el panel abierto tiene fases, se muestra la
   * de ese año. Los paneles que empiezan a la vez (páginas sin fechas propias)
   * no cambian solos: el que se está leyendo se queda.
   */
  alCambiarAnio(anio) {
    if (!this.elemento || this.elemento.paneles.length < 2) return;
    const panel = panelEn(this.elemento, anio);
    const actual = this.panel;
    const seQueda = actual && anio >= actual.inicio && anio < actual.fin && actual.inicio === panel.inicio;
    if (panel !== actual && !seQueda) {
      this.panel = panel;
      this.dibujarFase();
    }
  }

  /** Vuelve a dibujar el panel abierto (otro idioma o datos nuevos). */
  refrescar() {
    if (!this.elemento) return;
    const elemento = this.modelo.elementos.get(this.elemento.id);
    if (!elemento) { this.cerrar(); return; }
    const panelId = this.panel?.id;
    this.elemento = elemento;
    this.panel = elemento.paneles.find(p => p.id === panelId) || elemento.paneles[0] || null;
    this.dibujar();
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

  dibujar() {
    const { cfg, elemento: el } = this;
    const categoria = cfg.categorias.get(el.categoria);
    const varias = el.paneles.length > 1;
    this.contenedor.innerHTML = `
      <header class="panel-cabecera">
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
      <footer class="panel-acciones">
        ${this.onEditar && this.editable(el) ? `<button type="button" data-accion="editar">${escapar(cfg.t('panel.editar'))}</button>` : ''}
        ${this.onExportar ? `<button type="button" data-accion="exportar" title="${escapar(cfg.t('panel.exportar_ayuda'))}">${escapar(cfg.t('panel.exportar'))}</button>` : ''}
        ${this.onBorrar && this.borrable(el) ? `<button type="button" data-accion="borrar" class="peligro" title="${escapar(cfg.t('panel.borrar_ayuda'))}">${escapar(cfg.t('panel.borrar'))}</button>` : ''}
      </footer>`;

    const epoca = this.textoEpoca(el.fila, el.inicio, el.fin, el.calendario);
    const pEpoca = this.contenedor.querySelector('.panel-epoca');
    pEpoca.textContent = epoca;
    pEpoca.hidden = !epoca;
    this.simbolo(el).then(url => { const img = this.contenedor.querySelector('.panel-simbolo'); if (img) img.src = url; });
    this.contenedor.querySelector('.panel-cerrar:not(.panel-ampliar)').addEventListener('click', () => this.cerrar());
    this.contenedor.querySelector('.panel-ampliar').addEventListener('click', () => this.setCompleto(!this.completo));
    this.ponerBotonCompleto();
    this.contenedor.querySelectorAll('.fase-boton').forEach(b => b.addEventListener('click', () => this.irAFase(Number(b.dataset.paso))));
    this.contenedor.querySelector('[data-accion="editar"]')?.addEventListener('click', () => this.onEditar(el.id));
    this.contenedor.querySelector('[data-accion="exportar"]')?.addEventListener('click', () => this.onExportar(el.id));
    this.contenedor.querySelector('[data-accion="borrar"]')?.addEventListener('click', () => this.onBorrar(el.id));
    this.contenedor.querySelector('[data-opcion="solo-seleccion"]')?.addEventListener('change', e => this.onSoloSeleccion(el.id, e.target.checked));
    this.dibujarSustituidas();
    this.dibujarRelaciones();
    this.dibujarFuentes();
    this.dibujarFase();
    this.contenedor.scrollTop = 0;
  }

  /** La parte que cambia con la fase: su título, sus fechas y su texto. */
  async dibujarFase() {
    const { cfg, elemento: el, panel } = this;
    const turno = ++this.turno;
    const indice = el.paneles.indexOf(panel);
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

    // El texto del idioma actual o, si falta, el del primer idioma de respaldo.
    let texto = null, idiomaTexto = null;
    for (const codigo of cfg.ordenIdiomas) {
      texto = await this.fuente.text(`contenido/textos/${el.id}/${panel.id}.${codigo}.md`).catch(() => null);
      if (texto) { idiomaTexto = codigo; break; }
    }
    if (turno !== this.turno) return; // mientras tanto se ha pedido otra fase

    this.liberarImagenes();
    if (!texto) {
      destino.innerHTML = `<p class="sin-texto">${escapar(cfg.t('panel.sin_texto'))}</p>`;
    } else {
      destino.innerHTML = markdownAHtml(texto, { propia: cfg.t('nota.propia'), traducida: cfg.t('nota.traducida'), verOriginal: cfg.t('nota.ver_original') });
      if (idiomaTexto !== cfg.idioma) {
        destino.insertAdjacentHTML('afterbegin', `<p class="otro-idioma">${escapar(cfg.t('panel.otro_idioma', { idioma: cfg.nombreIdioma(idiomaTexto) }))}</p>`);
      }
      destino.querySelectorAll('.enlace-elemento').forEach(a => this.prepararEnlaceElemento(a));
      destino.querySelectorAll('.enlace-forma').forEach(a => this.prepararEnlaceForma(a));
      await this.prepararNotasTraducidas(destino, idiomaTexto);
      this.urls = await cargarImagenes(destino, this.fuente, this.modelo.imagenes);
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

  /** En las notas traducidas, el botón que alterna entre la traducción y tu texto original. */
  async prepararNotasTraducidas(destino, idiomaTexto) {
    const botones = destino.querySelectorAll('.nota-original');
    if (!botones.length) return;
    const { cfg, elemento: el, panel } = this;
    const original = await this.fuente.text(`contenido/textos/${el.id}/${panel.id}.${el.idiomaOrigen}.md`).catch(() => null);
    const notas = extraerNotas(original);
    botones.forEach(boton => {
      const nota = notas[Number(boton.dataset.n)];
      if (!nota || idiomaTexto === el.idiomaOrigen) { boton.remove(); return; }
      const caja = boton.closest('.nota');
      const cuerpo = caja.querySelector('.nota-cuerpo'), titulo = caja.querySelector('.nota-titulo');
      const traduccion = cuerpo.innerHTML;
      const htmlOriginal = markdownAHtml(nota, {});
      let mostrandoOriginal = false;
      boton.addEventListener('click', () => {
        mostrandoOriginal = !mostrandoOriginal;
        cuerpo.innerHTML = mostrandoOriginal ? htmlOriginal : traduccion;
        cuerpo.lang = mostrandoOriginal ? el.idiomaOrigen : '';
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
      const enlazable = /^https?:\/\//.test(f.url || '');
      const referencia = enlazable ? `<a href="${escapar(f.url)}" target="_blank" rel="noopener">${escapar(f.referencia || f.url)}</a>` : escapar(f.referencia || f.url || '');
      return `<li>${referencia}${f.nota ? ` <span class="fuente-nota">${escapar(f.nota)}</span>` : ''}</li>`;
    }).join('');
    seccion.innerHTML = `<h3>${escapar(cfg.t('panel.fuentes'))}</h3><ul>${items}</ul>`;
  }
}
