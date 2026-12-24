/**
 * La barra de herramientas mientras se dibuja una forma (dibujo.js), arriba:
 * el nombre de la forma con «Cancelar» y «Listo», las herramientas con deshacer
 * y rehacer, y debajo lo que toque en cada momento: el grosor del pincel, el
 * punto elegido (y su fecha, en una ruta), lo que se acaba de copiar del mapa
 * político… y una línea que dice qué se puede hacer.
 *
 * Solo dibuja y avisa: qué hace cada cosa lo sabe dibujo.js.
 */

const escapar = texto => String(texto ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ICONOS = {
  pincel: 'M20.5 3.5l-9.2 9.2M11 12.6c-2.6-.6-4.6 1-4.9 3.2-.2 1.7-1.2 2.8-3 3.1 1.4 1.2 3.2 1.6 5 1.6 2.9 0 4.8-2 4.6-4.4-.1-1.6-.7-3-1.7-3.5z',
  goma: 'M9 20h11M4.6 14.4l9.3-9.3a1.6 1.6 0 012.3 0l3.7 3.7a1.6 1.6 0 010 2.3L11 20H8.8l-4.2-3.3a1.6 1.6 0 010-2.3zM9.4 9.6l6 6',
  contorno: 'M12 4c4.7 0 8.5 2.4 8.5 5.5S16.7 15 12 15c-1.2 0-2.4-.2-3.4-.5M5.6 13C4.3 12 3.5 10.8 3.5 9.5 3.5 6.4 7.3 4 12 4M7 12.6a2 2 0 100 4 2 2 0 000-4zM6.4 16.5c.2 1.6-.5 2.9-2.2 3.7',
  estado: 'M9.5 9.5h10v10h-10zM6.5 14.5h-2v-10h10v2',
  puntos: 'M6.4 16.3l4.3-8.4M13.6 7.7l4.1 8.5M7.5 18h9M5.5 16.5h3v3h-3zM15.5 16.5h3v3h-3zM10.5 4.5h3v3h-3z',
  trazar: 'M4 20l1.1-4.4L15.6 5.1a1.8 1.8 0 012.5 0l.8.8a1.8 1.8 0 010 2.5L8.4 18.9zM14 6.8l3.2 3.2',
  rio: 'M3.5 8.5c2.8-3 5.7 3 8.5 0s5.7 3 8.5 0M3.5 15.5c2.8-3 5.7 3 8.5 0s5.7 3 8.5 0',
  mover: 'M12 3v18M3 12h18M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5',
  deshacer: 'M8.5 14l-5-5 5-5M3.5 9H14a6 6 0 010 12h-3',
  rehacer: 'M15.5 14l5-5-5-5M20.5 9H10a6 6 0 000 12h3',
};
const dibujo = nombre => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONOS[nombre]}"/></svg>`;

export class BarraDibujo {
  /**
   * @param cfg  la configuración (los textos)
   * @param {string} p.titulo          el nombre de la forma, o de su elemento
   * @param {{id, tecla}[]} p.herramientas  las que hay, en su orden
   * @param {{min, max, valor}} p.grosor    el del pincel, en píxeles
   * @param {(accion: string, valor?: any) => void} p.alPulsar  «listo», «cancelar», «deshacer», «herramienta» (con su id), «grosor»,
   *   «fecha» (con lo escrito), «sustituir» (sí o no), «cerrar»…
   */
  constructor(cfg, { titulo, herramientas, grosor, alPulsar }) {
    this.cfg = cfg;
    const t = (clave, v) => escapar(cfg.t(clave, v));
    this.nodo = Object.assign(document.createElement('section'), { className: 'dibujo' });
    this.nodo.setAttribute('aria-label', cfg.t('dibujo.barra'));
    const boton = (nombre, texto, atributos) => `<button type="button" ${atributos} title="${texto}" aria-label="${texto}">${dibujo(nombre)}</button>`;
    this.nodo.innerHTML = `
      <div class="dibujo-cabecera">
        <strong>${escapar(titulo)}</strong>
        <button type="button" data-accion="cancelar">${t('editor.cancelar')}</button>
        <button type="button" data-accion="listo" class="principal">${t('dibujo.listo')}</button>
      </div>
      <div class="dibujo-herramientas" role="toolbar" aria-label="${t('dibujo.herramientas')}">
        ${herramientas.map(({ id, tecla }) => `<button type="button" data-herramienta="${id}" title="${t(`dibujo.${id}`)} (${tecla.toUpperCase()})">${dibujo(id)}<span>${t(`dibujo.${id}`)}</span></button>`).join('')}
        <span class="dibujo-hueco"></span>
        ${boton('deshacer', t('dibujo.deshacer'), 'data-accion="deshacer"')}${boton('rehacer', t('dibujo.rehacer'), 'data-accion="rehacer"')}
      </div>
      <div class="dibujo-opciones">
        <label class="dibujo-grosor">${t('dibujo.grosor')} <input type="range" min="${grosor.min}" max="${grosor.max}" value="${grosor.valor}"></label>
        <div class="dibujo-punto"><span></span>
          <label>${t('dibujo.fecha')} <input type="text" autocomplete="off" spellcheck="false" placeholder="${t('editor.fecha_ejemplo')}"></label>
          <button type="button" data-accion="quitar-punto">${t('dibujo.quitar_punto')}</button></div>
        <label class="dibujo-copia"><input type="checkbox"> <span></span></label>
        <button type="button" data-accion="cerrar-contorno">${t('dibujo.cerrar_contorno')}</button>
        <p class="dibujo-ayuda" role="status"></p>
      </div>`;
    const [q, qq] = [s => this.nodo.querySelector(s), s => [...this.nodo.querySelectorAll(s)]];
    Object.assign(this, {
      botones: qq('[data-herramienta]'), acciones: Object.fromEntries(qq('[data-accion]').map(b => [b.dataset.accion, b])), grosor: q('.dibujo-grosor'),
      punto: q('.dibujo-punto'), fecha: q('.dibujo-punto input'), copia: q('.dibujo-copia'), ayuda: q('.dibujo-ayuda'),
    });
    this.nodo.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (e.detail) b.blur(); // con el ratón o el dedo: que la barra espaciadora o Intro no lo pulsen otra vez
      if (b.dataset.herramienta) alPulsar('herramienta', b.dataset.herramienta); else alPulsar(b.dataset.accion);
    });
    this.grosor.addEventListener('input', () => alPulsar('grosor', Number(this.grosor.lastElementChild.value)));
    this.fecha.addEventListener('input', () => alPulsar('fecha', this.fecha.value));
    this.fecha.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === 'Escape') this.fecha.blur(); });
    this.copia.firstElementChild.addEventListener('change', e => alPulsar('sustituir', e.target.checked));
  }

  /**
   * Pone la barra al día.
   * @param {object} e
   * @param {string} e.herramienta  la elegida
   * @param {number|null} e.grosor  el del pincel (null: no hace falta)
   * @param {{texto, conFecha, fecha, nota, mal}|null} e.punto  el elegido
   * @param {{texto, marcada}|null} e.copia  el estado que se acaba de copiar
   * @param {boolean} e.contorno    si hay uno a medias
   * @param {boolean} e.atras, e.adelante, e.listo  si se puede deshacer, rehacer y acabar
   * @param {string} e.ayuda
   * @param {boolean} [e.aviso]     si lo que dice la ayuda es que algo no se ha podido
   */
  poner(e) {
    for (const b of this.botones) b.setAttribute('aria-pressed', String(b.dataset.herramienta === e.herramienta));
    const { acciones } = this;
    acciones.deshacer.disabled = !e.atras;
    acciones.rehacer.disabled = !e.adelante;
    acciones.listo.disabled = !e.listo;
    acciones['cerrar-contorno'].hidden = !e.contorno;
    this.grosor.hidden = e.grosor === null;
    if (e.grosor !== null) this.grosor.lastElementChild.value = e.grosor;
    this.punto.hidden = !e.punto;
    if (e.punto) {
      this.punto.firstElementChild.textContent = e.punto.texto;
      this.fecha.parentElement.hidden = !e.punto.conFecha;
      if (document.activeElement !== this.fecha) this.fecha.value = e.punto.fecha || '';
      this.fecha.classList.toggle('mal', Boolean(e.punto.mal));
    }
    this.copia.hidden = !e.copia;
    if (e.copia) { this.copia.firstElementChild.checked = e.copia.marcada; this.copia.lastElementChild.textContent = e.copia.texto; }
    this.ayuda.textContent = e.ayuda;
    this.ayuda.classList.toggle('mal', Boolean(e.aviso));
  }
}
