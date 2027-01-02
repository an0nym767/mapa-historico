/**
 * El deslizador de tiempo: una regla que se mueve bajo una línea central fija.
 *
 * - Arrastrar mueve la regla más despacio que el dedo o el ratón (modo fino,
 *   factor configurable en ajustes.csv).
 * - Mantener pulsado un momento antes de arrastrar activa el modo directo, en
 *   el que la regla sigue al dedo 1:1.
 * - La rueda, el pellizco o los botones cambian el zoom: la regla muestra
 *   desde cien mil años hasta unos pocos días, y las marcas y la fecha se
 *   adaptan (milenios, siglos, años, meses o días).
 * - Bajo las marcas, una barra por elemento indica dónde hay contenido.
 * - Deslizar hacia abajo por la parte de arriba (la de la fecha) o tocar la
 *   rayita de arriba lo recoge en una pastilla con la fecha, para dejar más
 *   mapa; tocarla o deslizarla hacia arriba lo devuelve. En el ordenador,
 *   también la tecla T (atajos.js). Se recuerda en este dispositivo.
 *
 * Trabaja con años decimales astronómicos (ver fechas.js).
 */

import { astro, partesDeDecimal, formatearFecha, formatearDecimal, textoAnio, historico } from './fechas.js';
import { escuchar as escucharCarga } from './ocupado.js';
import { conTecla } from './atajos.js';

const ALTO = 64;              // alto de la regla en píxeles
const SEPARACION_ANIOS = 90;  // píxeles mínimos entre dos marcas de año con texto
const MOVIMIENTO_MINIMO = 6;  // píxeles antes de decidir que se está arrastrando
const DESLIZAR_RECOGER = 36;  // píxeles hacia abajo (o hacia arriba) para recoger (o sacar) el deslizador
const CLAVE_RECOGIDO = 'mapa-historico.deslizador'; // 'recogido' si se dejó recogido en este dispositivo
const ESPERA_CARGA = 300; // ms que tiene que durar una carga para que se vea el indicador
const PASOS_ANIOS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];
const DIAS_ANIO = 365.2425;
const DIAS_MES = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const mod = (n, d) => ((n % d) + d) % d;
const escaparXml = texto => String(texto).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const esBisiesto = a => (mod(a, 4) === 0 && mod(a, 100) !== 0) || mod(a, 400) === 0;
const diasAnio = a => (esBisiesto(a) ? 366 : 365);
const diasMes = (a, m) => (m === 1 && esBisiesto(a) ? 29 : DIAS_MES[m]); // m de 0 a 11
const diasAntes = (a, m) => { let s = 0; for (let i = 0; i < m; i++) s += diasMes(a, i); return s; };

const ICONOS = {
  alejar: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>',
  acercar: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  todo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4"/></svg>',
  arriba: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>',
};

export class Deslizador {
  /**
   * @param {HTMLElement} contenedor
   * @param cfg configuración (textos y ajustes del deslizador)
   * @param {object} opciones
   * @param {number} opciones.anio     año decimal inicial
   * @param {number} [opciones.ventana] semiancho inicial de la ventana, en años
   * @param {(anio: number, aniosPorPixel: number) => void} opciones.onCambio
   */
  constructor(contenedor, cfg, { anio, ventana = 250, onCambio }) {
    this.cfg = cfg;
    this.onCambio = onCambio;
    this.factorFino = cfg.ajusteNumero('deslizador.factor_fino', 0.1);
    this.pulsacionMs = cfg.ajusteNumero('deslizador.pulsacion_ms', 500);
    const fin = cfg.ajuste('tiempo.fin', 'hoy');
    const anioFin = fin === 'hoy' || fin === '' ? new Date().getFullYear() : Number(fin);
    this.tMin = astro(cfg.ajusteNumero('tiempo.inicio', -100000));
    this.tMax = astro(anioFin) + 1 - 1e-6;
    this.kMin = cfg.ajusteNumero('deslizador.zoom_min_dias', 4) / DIAS_ANIO;
    this.kMax = ((this.tMax - this.tMin) / 2) * 1.05;
    this.t = this.limitarT(anio);
    this.k = this.limitarK(ventana);
    this.marcas = [];
    this.modo = 'reposo';
    this.punteros = new Map();
    this.construir(contenedor);
    this.pedirDibujo();
  }

  limitarT(t) { return Math.min(this.tMax, Math.max(this.tMin, t)); }
  limitarK(k) { return Math.min(this.kMax, Math.max(this.kMin, k)); }

  get anio() { return this.t; }
  get ventana() { return this.k; }

  construir(contenedor) {
    this.contenedor = contenedor;
    contenedor.innerHTML = `
      <button type="button" class="desl-asa"><span></span></button>
      <button type="button" class="desl-pastilla" hidden>${ICONOS.arriba}<span class="desl-cargando" hidden></span><span class="desl-pastilla-fecha"></span></button>
      <div class="desl">
        <div class="desl-cabecera">
          <div class="desl-fecha-fila"><div class="desl-fecha" aria-live="polite"></div><span class="desl-cargando" role="status" hidden></span></div>
          <div class="desl-info"><span class="desl-modo"></span><span class="desl-ventana"></span></div>
        </div>
        <div class="desl-progreso"></div>
        <div class="desl-fila">
          <div class="desl-regla" tabindex="0" role="slider">
            <svg class="desl-svg" width="100%" height="${ALTO}"></svg>
            <div class="desl-centro"></div>
          </div>
          <div class="desl-botones">
            <button type="button" class="desl-boton" data-accion="alejar">${ICONOS.alejar}</button>
            <button type="button" class="desl-boton" data-accion="acercar">${ICONOS.acercar}</button>
            <button type="button" class="desl-boton" data-accion="todo">${ICONOS.todo}</button>
          </div>
        </div>
      </div>`;
    const $ = selector => contenedor.querySelector(selector);
    this.el = {
      fecha: $('.desl-fecha'), modo: $('.desl-modo'), ventana: $('.desl-ventana'), progreso: $('.desl-progreso'), regla: $('.desl-regla'), svg: $('.desl-svg'), centro: $('.desl-centro'),
      asa: $('.desl-asa'), pastilla: $('.desl-pastilla'), fechaPastilla: $('.desl-pastilla-fecha'), cabecera: $('.desl-cabecera'),
    };
    contenedor.querySelectorAll('.desl-boton').forEach(boton => boton.addEventListener('click', () => this.accion(boton.dataset.accion)));
    this.el.cargando = [...contenedor.querySelectorAll('.desl-cargando')];
    escucharCarga(lista => this.alCargar(lista));
    this.conectarPunteros();
    this.conectarRecoger();
    new ResizeObserver(() => this.pedirDibujo()).observe(this.el.regla);
    this.refrescarTextos();
    let recogido = false;
    try { recogido = localStorage.getItem(CLAVE_RECOGIDO) === 'recogido'; } catch { /* sin almacenamiento */ }
    if (recogido) this.setRecogido(true, false);
  }

  get recogido() { return this.contenedor.classList.contains('recogido'); }

  /**
   * El indicador de carga, junto a la fecha (y en la pastilla, en el sitio de
   * la flecha, para que no cambie de ancho: si no, la escala y el ⓘ saltarían
   * de su lado a encima en los móviles): gira mientras algo sigue cargándose o
   * preparándose (ocupado.js), pero solo si tarda más de ESPERA_CARGA ms, para
   * que no parpadee con lo que es casi inmediato. Al pasar por encima (o con
   * un lector de pantalla), dice qué falta.
   */
  alCargar(lista) {
    if (!lista.length) {
      clearTimeout(this.esperaCarga);
      this.esperaCarga = null;
      this.el.cargando.forEach(el => { el.hidden = true; });
      this.el.pastilla.classList.remove('cargando');
      return;
    }
    const texto = this.cfg.t('carga.indicador', { que: lista.map(nombre => this.cfg.t(`carga.${nombre}`)).join(', ') });
    this.el.cargando.forEach(el => { el.title = texto; el.setAttribute('aria-label', texto); });
    // La espera cuenta desde que empezó a cargar algo, aunque entretanto empiecen o acaben otras cosas.
    if (this.el.cargando[0].hidden && !this.esperaCarga) {
      this.esperaCarga = setTimeout(() => {
        this.esperaCarga = null;
        this.el.cargando.forEach(el => { el.hidden = false; });
        this.el.pastilla.classList.add('cargando');
      }, ESPERA_CARGA);
    }
  }

  /**
   * Recoge el deslizador en la pastilla con la fecha (o lo vuelve a sacar).
   * La variable CSS --alto-deslizador baja con él, y lo que se coloca encima
   * (el panel, la escala, la leyenda) baja también.
   */
  setRecogido(recogido, guardar = true) {
    this.contenedor.classList.toggle('recogido', recogido);
    document.body.classList.toggle('deslizador-recogido', recogido);
    this.el.pastilla.hidden = !recogido;
    if (!recogido) this.pedirDibujo();
    if (!guardar) return; // al arrancar: ni se guarda ni se mueve el foco
    try { localStorage.setItem(CLAVE_RECOGIDO, recogido ? 'recogido' : 'visible'); } catch { /* sin almacenamiento */ }
    // El foco pasa a lo que queda a la vista (si lo tenía lo que se esconde), para seguir con el teclado.
    if (this.contenedor.contains(document.activeElement)) (recogido ? this.el.pastilla : this.el.asa).focus({ preventScroll: true });
  }

  /** Deslizar hacia abajo (por la cabecera o la rayita) recoge; en la pastilla, tocar o deslizar hacia arriba saca. */
  conectarRecoger() {
    const vigilar = (zona, alDeslizar) => {
      let inicio = null;
      zona.addEventListener('pointerdown', e => {
        inicio = { x: e.clientX, y: e.clientY, hecho: false };
        try { zona.setPointerCapture(e.pointerId); } catch { /* sin captura: el dedo puede salirse de la zona */ }
      });
      zona.addEventListener('pointermove', e => {
        if (!inicio || inicio.hecho) return;
        const dx = e.clientX - inicio.x, dy = e.clientY - inicio.y;
        if (Math.abs(dy) > DESLIZAR_RECOGER && Math.abs(dy) > Math.abs(dx) * 1.5 && alDeslizar(dy)) inicio.hecho = true;
      });
      // El clic que sigue a un deslizamiento llega a la misma zona: ese se ignora (no a otra zona tocada justo después).
      const soltar = () => { if (inicio?.hecho) this.ignorarClic = { zona, cuando: performance.now() }; inicio = null; };
      zona.addEventListener('pointerup', soltar);
      zona.addEventListener('pointercancel', soltar);
    };
    const recoger = dy => (dy > 0 && !this.recogido ? (this.setRecogido(true), true) : false);
    vigilar(this.el.cabecera, recoger);
    vigilar(this.el.asa, recoger);
    vigilar(this.el.pastilla, dy => (dy < 0 && this.recogido ? (this.setRecogido(false), true) : false));
    // Un toque (sin deslizar) en la rayita recoge; en la pastilla, saca. Tras un deslizamiento, el clic se ignora.
    const tocar = recogido => e => {
      const ignorar = this.ignorarClic;
      if (ignorar?.zona === e.currentTarget && performance.now() - ignorar.cuando < 400) return;
      this.setRecogido(recogido);
    };
    this.el.asa.addEventListener('click', tocar(true));
    this.el.pastilla.addEventListener('click', tocar(false));
  }

  /** Textos de botones y estados en el idioma actual. */
  refrescarTextos() {
    const cfg = this.cfg;
    for (const [accion, clave] of [['alejar', 'deslizador.alejar'], ['acercar', 'deslizador.acercar'], ['todo', 'deslizador.todo']]) {
      const boton = this.el.regla.parentElement.querySelector(`[data-accion="${accion}"]`);
      boton.title = cfg.t(clave);
      boton.setAttribute('aria-label', cfg.t(clave));
    }
    this.el.regla.setAttribute('aria-label', cfg.t('deslizador.etiqueta'));
    this.el.asa.title = conTecla(cfg.t('deslizador.recoger'), 'linea');
    this.el.asa.setAttribute('aria-label', cfg.t('deslizador.recoger'));
    this.el.pastilla.title = conTecla(cfg.t('deslizador.sacar'), 'linea');
    this.el.pastilla.setAttribute('aria-label', cfg.t('deslizador.sacar'));
    this.setModo(this.modo);
    this.pedirDibujo();
  }

  accion(nombre) {
    if (nombre === 'alejar') this.k = this.limitarK(this.k * 2);
    else if (nombre === 'acercar') this.k = this.limitarK(this.k / 2);
    else if (nombre === 'todo') { this.k = this.kMax; this.t = (this.tMin + this.tMax) / 2; }
    this.pedirDibujo();
  }

  /** Lleva el deslizador a un año (por ejemplo, al cambiar de panel). */
  irA(t) {
    this.t = this.limitarT(t);
    this.pedirDibujo();
  }

  /**
   * Lleva el año a otra de las marcas de la regla (las pequeñas, donde las hay): tantas más adelante como diga `pasos` o,
   * si es negativo, más atrás. Así se cae siempre en años redondos, y un paso es más o menos largo según el zoom.
   */
  mover(pasos) {
    const U = this.unidad(), sentido = Math.sign(pasos);
    if (U.u === 'y') {
      const paso = U.paso >= 5 ? U.paso / 5 : 1, h = historico(Math.floor(this.t));
      let i = (pasos > 0 ? Math.floor(h / paso) : Math.ceil(h / paso)) + pasos;
      if (i === 0) i += sentido; // no existe el año 0
      this.irA(astro(i * paso) + 0.5);
      return;
    }
    const lejos = (Math.abs(pasos) + 2) * U.paso * (U.u === 'm' ? 1 / 11 : 1 / 360), POCO = 1e-4;
    const marcas = this.marcasRegla(U, this.t - lejos, this.t + lejos, false).map(m => m.t).filter(t => (t - this.t) * sentido > POCO).sort((a, b) => (a - b) * sentido);
    if (marcas.length) this.irA(marcas[Math.min(marcas.length, Math.abs(pasos)) - 1] + POCO / 2);
  }

  /** Barras de contenido bajo la regla: [{inicio, fin, color}] en años decimales. */
  setMarcas(marcas) {
    this.marcas = marcas;
    this.pedirDibujo();
  }

  // ── Entrada: ratón, dedo, rueda y teclado ──

  conectarPunteros() {
    const regla = this.el.regla;
    regla.addEventListener('pointerdown', e => {
      try { regla.setPointerCapture(e.pointerId); } catch { /* sin captura */ }
      if (e.isPrimary) this.punteros.clear(); // empieza un gesto: si quedaba otro dedo apuntado, su final se perdió
      this.punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.punteros.size === 1) {
        this.inicioX = this.ultimoX = e.clientX;
        this.setModo('pendiente');
        clearTimeout(this.temporizador);
        this.temporizador = setTimeout(() => {
          if (this.modo !== 'pendiente') return;
          this.setModo('directo');
          try { navigator.vibrate?.(15); } catch { /* sin vibración */ }
        }, this.pulsacionMs);
      } else if (this.punteros.size === 2) {
        clearTimeout(this.temporizador);
        const [a, b] = [...this.punteros.values()];
        this.pellizco = { distancia: Math.hypot(a.x - b.x, a.y - b.y) || 1, k: this.k };
        this.setModo('zoom');
      }
    });
    regla.addEventListener('pointermove', e => {
      if (!this.punteros.has(e.pointerId)) return;
      this.punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.modo === 'zoom' && this.punteros.size >= 2) {
        const [a, b] = [...this.punteros.values()];
        this.k = this.limitarK(this.pellizco.k * this.pellizco.distancia / (Math.hypot(a.x - b.x, a.y - b.y) || 1));
        this.pedirDibujo();
        return;
      }
      if (this.modo === 'pendiente') {
        if (Math.abs(e.clientX - this.inicioX) > MOVIMIENTO_MINIMO) {
          clearTimeout(this.temporizador);
          this.ultimoX = e.clientX;
          this.setModo('fino');
        }
        return;
      }
      if (this.modo === 'fino' || this.modo === 'directo') {
        const dx = e.clientX - this.ultimoX;
        this.ultimoX = e.clientX;
        // Arrastrar hacia la derecha trae el pasado: la regla sigue al dedo.
        this.t = this.limitarT(this.t - dx * this.aniosPorPixel * (this.modo === 'fino' ? this.factorFino : 1));
        this.pedirDibujo();
      }
    });
    const soltar = e => {
      this.punteros.delete(e.pointerId);
      if (this.punteros.size === 0) { clearTimeout(this.temporizador); this.setModo('reposo'); }
      else if (this.modo === 'zoom') this.setModo('reposo');
    };
    regla.addEventListener('pointerup', soltar);
    regla.addEventListener('pointercancel', soltar);
    regla.addEventListener('contextmenu', e => e.preventDefault());
    // Con el ratón no se queda con el foco: las flechas, después, siguen moviendo el mapa (atajos.js). Con el tabulador, sí.
    regla.addEventListener('mousedown', e => { e.preventDefault(); document.activeElement?.blur(); });
    regla.addEventListener('wheel', e => {
      e.preventDefault();
      const escala = e.deltaMode === 1 ? 33 : 1;
      const dx = e.deltaX * escala, dy = e.deltaY * escala;
      if (Math.abs(dx) > Math.abs(dy)) this.t = this.limitarT(this.t + dx * this.aniosPorPixel * this.factorFino);
      else this.k = this.limitarK(this.k * Math.exp(dy * 0.0015));
      this.pedirDibujo();
    }, { passive: false });
    regla.addEventListener('keydown', e => {
      const paso = this.aniosPorPixel * 10 * (e.shiftKey ? 10 : 1);
      if (e.key === 'ArrowLeft') this.t = this.limitarT(this.t - paso);
      else if (e.key === 'ArrowRight') this.t = this.limitarT(this.t + paso);
      else if (e.key === '+' || e.key === '=') this.k = this.limitarK(this.k / 1.5);
      else if (e.key === '-') this.k = this.limitarK(this.k * 1.5);
      else return;
      e.preventDefault();
      this.pedirDibujo();
    });
  }

  setModo(modo) {
    this.modo = modo;
    const factor = this.factorFino.toLocaleString(this.cfg.idioma);
    const textos = { reposo: 'deslizador.reposo', pendiente: 'deslizador.pendiente', fino: 'deslizador.fino', directo: 'deslizador.directo', zoom: 'deslizador.zoom' };
    this.el.modo.textContent = this.cfg.t(textos[modo], { f: factor });
    this.el.modo.classList.toggle('activo', modo === 'directo');
    this.el.centro.classList.toggle('activo', modo === 'directo');
    this.el.progreso.classList.remove('corriendo');
    if (modo === 'pendiente') {
      this.el.progreso.style.transitionDuration = `${this.pulsacionMs}ms`;
      void this.el.progreso.offsetWidth; // reinicia la animación de la barra
      this.el.progreso.classList.add('corriendo');
    }
    this.el.regla.style.cursor = modo === 'fino' || modo === 'directo' ? 'grabbing' : 'grab';
  }

  // ── Dibujo ──

  pedirDibujo() {
    if (!this.dibujoPendiente) this.dibujoPendiente = requestAnimationFrame(() => this.dibujar());
  }

  /** Elige la unidad de las marcas según el zoom: días, meses o años (con su paso). */
  unidad() {
    const pixelesPorAnio = 1 / this.aniosPorPixel;
    if (pixelesPorAnio >= SEPARACION_ANIOS) {
      const pixelesPorDia = pixelesPorAnio / DIAS_ANIO;
      for (const paso of [1, 2, 5, 10]) if (paso * pixelesPorDia >= 46) return { u: 'd', paso };
      for (const paso of [1, 2, 3, 6]) if (paso * 30.44 * pixelesPorDia >= 56) return { u: 'm', paso };
      return { u: 'y', paso: 1 };
    }
    for (const paso of PASOS_ANIOS) if (paso * pixelesPorAnio >= SEPARACION_ANIOS) return { u: 'y', paso };
    return { u: 'y', paso: PASOS_ANIOS[PASOS_ANIOS.length - 1] };
  }

  textoAnioMarca(h, conEraComun) {
    return formatearFecha({ anio: h, mes: null, dia: null, precision: '' }, this.cfg, { eraComun: conEraComun });
  }

  /** Marcas visibles: [{t, texto}] en años decimales. */
  marcasRegla(U, t0, t1, eraVisible) {
    const salida = [];
    if (U.u === 'y') {
      const h0 = historico(Math.floor(t0)), h1 = historico(Math.ceil(t1));
      for (let i = Math.floor(h0 / U.paso); i <= Math.ceil(h1 / U.paso); i++) {
        const h = i * U.paso;
        if (h === 0) continue; // no existe el año 0
        const t = astro(h);
        if (t >= this.tMin && t <= this.tMax + 1e-3) salida.push({ t, texto: this.textoAnioMarca(h, eraVisible) });
      }
      return salida;
    }
    for (let a = Math.floor(t0); a <= Math.floor(t1); a++) {
      const total = diasAnio(a);
      for (let m = 0; m < 12; m++) {
        if (U.u === 'm') {
          if (m % U.paso) continue;
          const t = a + diasAntes(a, m) / total;
          salida.push({ t, texto: m === 0 ? this.textoAnioMarca(historico(a), eraVisible) : this.cfg.t(`mes.corto.${m + 1}`) });
          continue;
        }
        const largo = diasMes(a, m);
        for (let d = 1; d <= largo; d += U.paso) {
          if (d !== 1 && largo - d < U.paso / 2) continue; // evita que el último día choque con el 1 del mes siguiente
          const t = a + (diasAntes(a, m) + d - 1) / total;
          let texto = String(d);
          if (d === 1) texto = m === 0 ? this.textoAnioMarca(historico(a), eraVisible) : this.cfg.t('fecha.dia_corto', { d: 1, mes: this.cfg.t(`mes.corto.${m + 1}`) });
          salida.push({ t, texto });
        }
      }
    }
    return salida.filter(m => m.t >= this.tMin && m.t <= this.tMax + 1e-3);
  }

  textoVentana() {
    const k = this.k;
    if (k >= 2) {
      const redondeo = Math.pow(10, Math.max(0, Math.floor(Math.log10(k)) - 1));
      return `±${textoAnio(Math.round(k / redondeo) * redondeo)} ${this.cfg.t('unidad.anios')}`;
    }
    if (k * 12 >= 2) return `±${Math.round(k * 12)} ${this.cfg.t('unidad.meses')}`;
    return `±${Math.round(k * DIAS_ANIO)} ${this.cfg.t('unidad.dias')}`;
  }

  /** Fecha del centro con la resolución que permite el zoom. */
  textoFecha(U) {
    if (U.u === 'd' || U.u === 'm') return formatearDecimal(this.t, U.u, this.cfg);
    if (this.aniosPorPixel < 10) return formatearDecimal(this.t, 'y', this.cfg);
    // Con poco zoom, el año exacto sería una precisión falsa: se redondea y se marca con ≈.
    const redondeo = Math.pow(10, Math.floor(Math.log10(this.aniosPorPixel)));
    const h = partesDeDecimal(this.t).anio;
    let redondeado = Math.round(h / redondeo) * redondeo;
    if (redondeado === 0) redondeado = h < 0 ? -redondeo : redondeo;
    return `${this.cfg.t('fecha.aprox')} ${this.textoAnioMarca(redondeado, false)}`;
  }

  dibujar() {
    this.dibujoPendiente = 0;
    // Recogido, la regla no se ve (ancho 0): se sigue con el ancho que tenía, para que el margen de tiempo no cambie.
    if (this.el.regla.clientWidth) this.anchoRegla = this.el.regla.clientWidth;
    const ancho = this.anchoRegla || 600;
    this.aniosPorPixel = (2 * this.k) / ancho;
    const t0 = this.t - this.k, t1 = this.t + this.k;
    const U = this.unidad();
    const eraVisible = t0 < 1; // si se ven años antes de Cristo, los posteriores llevan d. C.
    const X = t => ancho / 2 + (t - this.t) / this.aniosPorPixel;
    const partes = [];

    // Zonas fuera del rango del deslizador, sombreadas.
    const xMin = X(this.tMin), xMax = X(this.tMax);
    if (xMin > 0) partes.push(`<rect class="desl-fuera" x="0" y="0" width="${xMin.toFixed(1)}" height="${ALTO}"/>`);
    if (xMax < ancho) partes.push(`<rect class="desl-fuera" x="${xMax.toFixed(1)}" y="0" width="${(ancho - xMax).toFixed(1)}" height="${ALTO}"/>`);

    // Marcas menores: cinco por cada marca de año con texto.
    if (U.u === 'y' && U.paso >= 5) {
      const paso = U.paso / 5, h0 = historico(Math.floor(t0)), h1 = historico(Math.ceil(t1));
      for (let i = Math.floor(h0 / paso); i <= Math.ceil(h1 / paso); i++) {
        const h = i * paso;
        if (h === 0 || h % U.paso === 0) continue;
        const t = astro(h);
        if (t < this.tMin || t > this.tMax) continue;
        const x = X(t);
        if (x >= -5 && x <= ancho + 5) partes.push(`<line class="desl-menor" x1="${x.toFixed(1)}" y1="0" x2="${x.toFixed(1)}" y2="6"/>`);
      }
    }

    for (const marca of this.marcasRegla(U, t0, t1, eraVisible)) {
      const x = X(marca.t);
      if (x < -80 || x > ancho + 80) continue;
      partes.push(`<line class="desl-marca" x1="${x.toFixed(1)}" y1="0" x2="${x.toFixed(1)}" y2="11"/>`);
      // El texto solo si cabe entero (unos 6,5 px por carácter).
      const mitad = marca.texto.length * 3.3 + 2;
      if (x - mitad < 2 || x + mitad > ancho - 2) continue;
      partes.push(`<text class="desl-texto" x="${x.toFixed(1)}" y="26" text-anchor="middle">${escaparXml(marca.texto)}</text>`);
    }

    // Barras de contenido: dónde hay elementos.
    let dibujadas = 0;
    for (const marca of this.marcas) {
      if (marca.fin < t0 || marca.inicio > t1 || dibujadas > 3000) continue;
      let x0 = X(marca.inicio), w = X(marca.fin) - x0;
      if (w < 3) { x0 = x0 + w / 2 - 1.5; w = 3; }
      partes.push(`<rect class="desl-contenido" x="${x0.toFixed(1)}" y="${44 + (dibujadas % 3) * 5}" width="${w.toFixed(1)}" height="4" rx="2" fill="${escaparXml(marca.color)}"/>`);
      dibujadas++;
    }

    this.el.svg.innerHTML = partes.join('');
    const fecha = this.textoFecha(U);
    this.el.fecha.textContent = fecha;
    this.el.fechaPastilla.textContent = fecha;
    this.el.regla.setAttribute('aria-valuetext', fecha);
    this.el.ventana.textContent = this.cfg.t('deslizador.ventana', { v: this.textoVentana() });
    this.onCambio?.(this.t, this.aniosPorPixel);
  }
}
