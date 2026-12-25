/**
 * Visor de imágenes a pantalla completa: al tocar una imagen o un esquema del
 * texto de un panel, se abre aquí, sobre todo lo demás.
 *
 * - Zoom con dos dedos, con la rueda del ratón, con doble toque (o doble clic)
 *   y con las teclas + y −; con el zoom puesto, se arrastra para moverla.
 * - Sin zoom, deslizar de lado pasa a la imagen anterior o a la siguiente del
 *   mismo panel (también las flechas, en pantalla y en el teclado), y deslizar
 *   hacia abajo cierra.
 * - Se cierra con la X, con Esc, tocando fuera de la imagen o con el botón
 *   «atrás» del móvil (al abrirlo se apunta un paso en el historial).
 *
 * Los esquemas (SVG de Mermaid) se copian dentro del visor: son vectoriales y
 * se ven nítidos a cualquier zoom. Las fotos, al tamaño que tengan.
 */

const ZOOM_MAXIMO = 8;
const ZOOM_DOBLE = 2.5; // al que lleva un doble toque
const UMBRAL_DESLIZAR = 60; // píxeles para pasar de imagen o cerrar

const ICONOS = {
  cerrar: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  anterior: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  siguiente: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
};

export class Visor {
  /** @param {HTMLDialogElement} dialogo  @param {() => object} cfg  la configuración actual (textos) */
  constructor(dialogo, cfg) {
    this.dialogo = dialogo;
    this.cfg = cfg;
    this.lista = [];
    this.indice = 0;
    this.punteros = new Map();
    dialogo.innerHTML = `
      <div class="visor-lienzo" tabindex="-1" autofocus></div>
      <button type="button" class="visor-boton visor-cerrar">${ICONOS.cerrar}</button>
      <button type="button" class="visor-boton visor-anterior">${ICONOS.anterior}</button>
      <button type="button" class="visor-boton visor-siguiente">${ICONOS.siguiente}</button>
      <p class="visor-pie"></p>`;
    this.lienzo = dialogo.querySelector('.visor-lienzo');
    dialogo.querySelector('.visor-cerrar').addEventListener('click', () => this.cerrar());
    dialogo.querySelector('.visor-anterior').addEventListener('click', () => this.mostrar(this.indice - 1));
    dialogo.querySelector('.visor-siguiente').addEventListener('click', () => this.mostrar(this.indice + 1));
    // Esc: el diálogo lo cierra solo; aquí se ordena el historial.
    dialogo.addEventListener('close', () => this.alCerrar());
    dialogo.addEventListener('keydown', e => this.tecla(e));
    // «Atrás» cierra el visor (y solo el visor, si debajo hay un panel a pantalla completa).
    window.addEventListener('popstate', () => { if (this.dialogo.open && !history.state?.visor) this.cerrar(false); });
    this.conectarPunteros();
  }

  /**
   * Abre el visor con las imágenes y esquemas de `contenedor` (el texto de un
   * panel), empezando por el nodo `nodo`.
   */
  abrirDesde(contenedor, nodo) {
    const piezas = [...contenedor.querySelectorAll('.figura img[src], pre.mermaid svg')];
    this.lista = piezas.map(p => {
      if (p.tagName.toLowerCase() !== 'img') return { tipo: 'svg', nodo: p, pie: '', credito: '' };
      const pie = p.parentElement.querySelector('.pie')?.cloneNode(true), credito = pie?.querySelector('.credito');
      credito?.remove(); // va en su renglón, como en el panel
      return { tipo: 'img', src: p.src, pie: pie?.textContent.trim() || p.alt || '', credito: credito?.textContent || '' };
    });
    const indice = Math.max(0, piezas.indexOf(nodo));
    if (!this.dialogo.open) {
      this.dialogo.showModal();
      history.pushState({ visor: true }, '');
    }
    this.ponerTextos();
    this.mostrar(indice);
  }

  ponerTextos() {
    const cfg = this.cfg();
    for (const [clase, clave] of [['cerrar', 'visor.cerrar'], ['anterior', 'visor.anterior'], ['siguiente', 'visor.siguiente']]) {
      const boton = this.dialogo.querySelector(`.visor-${clase}`);
      boton.title = cfg.t(clave);
      boton.setAttribute('aria-label', cfg.t(clave));
    }
  }

  /** `historial`: quitar el paso que se apuntó al abrir (no, si se cierra porque ya se ha vuelto atrás). */
  cerrar(historial = true) {
    this.quitarHistorial = historial;
    if (this.dialogo.open) this.dialogo.close();
  }

  alCerrar() {
    if (this.quitarHistorial !== false && history.state?.visor) history.back();
    this.quitarHistorial = true;
    this.lienzo.replaceChildren();
    this.punteros.clear();
  }

  mostrar(indice) {
    if (!this.lista.length) return;
    this.indice = (indice + this.lista.length) % this.lista.length;
    const pieza = this.lista[this.indice];
    let nodo;
    if (pieza.tipo === 'img') {
      nodo = Object.assign(document.createElement('img'), { src: pieza.src, alt: pieza.pie, draggable: false });
    } else {
      nodo = pieza.nodo.cloneNode(true);
      // El esquema ocupa el visor entero, manteniendo su proporción (lo hace su viewBox).
      nodo.removeAttribute('width');
      nodo.removeAttribute('height');
      nodo.style.maxWidth = '';
      // Conserva su id: los estilos que lleva dentro van por ella (el original sigue en el panel, con los mismos).
    }
    nodo.classList.add('visor-imagen');
    this.lienzo.replaceChildren(nodo);
    const varias = this.lista.length > 1;
    this.dialogo.querySelector('.visor-anterior').hidden = !varias;
    this.dialogo.querySelector('.visor-siguiente').hidden = !varias;
    const numero = varias ? `${this.indice + 1}/${this.lista.length}` : '';
    const pie = this.dialogo.querySelector('.visor-pie'), credito = Object.assign(document.createElement('span'), { className: 'credito', textContent: pieza.credito });
    pie.replaceChildren([pieza.pie, numero].filter(Boolean).join(' · '), ...(pieza.credito ? [credito] : []));
    pie.hidden = !pieza.pie && !pieza.credito && !numero;
    this.zoom = 1;
    this.x = 0;
    this.y = 0;
    this.aplicar();
  }

  get imagen() { return this.lienzo.firstElementChild; }

  aplicar(animado = false) {
    const imagen = this.imagen;
    if (!imagen) return;
    imagen.style.transition = animado ? 'transform 0.18s ease-out' : '';
    imagen.style.transform = `translate(${this.x}px, ${this.y}px) scale(${this.zoom})`;
    this.dialogo.classList.toggle('con-zoom', this.zoom > 1.01);
  }

  /** Que la imagen no se salga del todo: con zoom, sus bordes no pasan del centro del visor. */
  limitar() {
    const imagen = this.imagen;
    if (!imagen) return;
    const ancho = imagen.offsetWidth * this.zoom, alto = imagen.offsetHeight * this.zoom;
    const maxX = Math.max(0, (ancho - this.lienzo.clientWidth) / 2 + this.lienzo.clientWidth / 4);
    const maxY = Math.max(0, (alto - this.lienzo.clientHeight) / 2 + this.lienzo.clientHeight / 4);
    if (this.zoom <= 1.01) { this.x = 0; this.y = 0; return; }
    this.x = Math.max(-maxX, Math.min(maxX, this.x));
    this.y = Math.max(-maxY, Math.min(maxY, this.y));
  }

  /** Cambia el zoom manteniendo quieto el punto (px, py) de la pantalla. */
  zoomEn(nuevo, px, py, animado = false) {
    const caja = this.lienzo.getBoundingClientRect();
    const cx = caja.left + caja.width / 2, cy = caja.top + caja.height / 2;
    nuevo = Math.max(1, Math.min(ZOOM_MAXIMO, nuevo));
    const f = nuevo / this.zoom;
    // El punto bajo el dedo está a (px - cx - x) / zoom del centro de la imagen; tras el zoom tiene que seguir ahí.
    this.x = (px - cx) - f * (px - cx - this.x);
    this.y = (py - cy) - f * (py - cy - this.y);
    this.zoom = nuevo;
    this.limitar();
    this.aplicar(animado);
  }

  tecla(e) {
    if (e.key === 'ArrowLeft') this.mostrar(this.indice - 1);
    else if (e.key === 'ArrowRight') this.mostrar(this.indice + 1);
    else if (e.key === '+' || e.key === '=') this.zoomCentro(this.zoom * 1.5);
    else if (e.key === '-') this.zoomCentro(this.zoom / 1.5);
    else if (e.key === '0') this.zoomCentro(1);
    else return;
    e.preventDefault();
  }

  zoomCentro(nuevo) {
    const caja = this.lienzo.getBoundingClientRect();
    this.zoomEn(nuevo, caja.left + caja.width / 2, caja.top + caja.height / 2, true);
  }

  conectarPunteros() {
    const lienzo = this.lienzo;
    lienzo.addEventListener('wheel', e => {
      e.preventDefault();
      const escala = e.deltaMode === 1 ? 33 : 1;
      this.zoomEn(this.zoom * Math.exp(-e.deltaY * escala * 0.0022), e.clientX, e.clientY);
    }, { passive: false });
    lienzo.addEventListener('pointerdown', e => {
      try { lienzo.setPointerCapture(e.pointerId); } catch { /* sin captura */ }
      this.punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.punteros.size === 1) {
        this.gesto = { x0: e.clientX, y0: e.clientY, x: this.x, y: this.y, movido: false, sobreImagen: e.target === this.imagen || this.imagen?.contains(e.target) };
      } else if (this.punteros.size === 2) {
        const [a, b] = [...this.punteros.values()];
        this.pellizco = { distancia: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: this.zoom, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, x: this.x, y: this.y };
        if (this.gesto) this.gesto.movido = true;
      }
    });
    lienzo.addEventListener('pointermove', e => {
      if (!this.punteros.has(e.pointerId)) return;
      this.punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.punteros.size >= 2 && this.pellizco) {
        const [a, b] = [...this.punteros.values()];
        const p = this.pellizco;
        // El zoom según cuánto se separan los dedos, alrededor del punto entre ellos; y ese punto arrastra la imagen.
        this.x = p.x; this.y = p.y; this.zoom = p.zoom;
        this.zoomEn(p.zoom * (Math.hypot(a.x - b.x, a.y - b.y) || 1) / p.distancia, p.mx, p.my);
        this.x += (a.x + b.x) / 2 - p.mx;
        this.y += (a.y + b.y) / 2 - p.my;
        this.limitar();
        this.aplicar();
        return;
      }
      const g = this.gesto;
      if (!g) return;
      const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
      if (Math.hypot(dx, dy) > 6) g.movido = true;
      if (this.zoom > 1.01) {
        this.x = g.x + dx;
        this.y = g.y + dy;
        this.limitar();
        this.aplicar();
      } else if (g.movido) {
        // Sin zoom, la imagen acompaña un poco al dedo mientras se desliza.
        this.x = dx * 0.6;
        this.y = Math.max(0, dy) * 0.6;
        this.aplicar();
      }
    });
    const soltar = e => {
      if (!this.punteros.has(e.pointerId)) return;
      this.punteros.delete(e.pointerId);
      if (this.punteros.size === 1) { // de dos dedos a uno: sigue arrastrando desde aquí
        const [p] = [...this.punteros.values()];
        this.gesto = { x0: p.x, y0: p.y, x: this.x, y: this.y, movido: true };
        this.pellizco = null;
        return;
      }
      if (this.punteros.size) return;
      this.pellizco = null;
      const g = this.gesto;
      this.gesto = null;
      if (!g || e.type === 'pointercancel') { this.limitar(); this.aplicar(true); return; }
      const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
      if (this.zoom <= 1.01 && g.movido) {
        if (Math.abs(dx) > UMBRAL_DESLIZAR && Math.abs(dx) > Math.abs(dy) && this.lista.length > 1) { this.mostrar(this.indice + (dx < 0 ? 1 : -1)); return; }
        if (dy > UMBRAL_DESLIZAR * 1.5 && dy > Math.abs(dx)) { this.cerrar(); return; }
        this.x = 0; this.y = 0;
        this.aplicar(true);
        return;
      }
      if (g.movido) return;
      // Doble toque (o doble clic): zoom o vuelta al tamaño de entrada. Un toque fuera de la imagen cierra el visor.
      const ahora = performance.now();
      const ultimo = this.ultimoToque;
      if (ultimo && ahora - ultimo.t < 320 && Math.hypot(e.clientX - ultimo.x, e.clientY - ultimo.y) < 30) {
        this.ultimoToque = null;
        this.zoomEn(this.zoom > 1.01 ? 1 : ZOOM_DOBLE, e.clientX, e.clientY, true);
        return;
      }
      this.ultimoToque = { t: ahora, x: e.clientX, y: e.clientY };
      if (!g.sobreImagen && this.zoom <= 1.01) this.cerrar();
    };
    lienzo.addEventListener('pointerup', soltar);
    lienzo.addEventListener('pointercancel', soltar);
  }
}
