/**
 * El buscador: la lupa que hay junto a los ajustes (o la tecla S) y, debajo, la
 * lista de lo que se va encontrando al escribir.
 *
 * Encuentra todo lo que tiene nombre en el mapa: los elementos y sus formas, los
 * lugares con los nombres de cada época, la geografía de las zonas detalladas,
 * los estados, los pueblos y las culturas, y los ríos y los lagos. Lo de la capa
 * base (unas 5000 cosas) lo prepara el hilo de las fronteras la primera vez
 * (indice-nombres.js); lo de los datos, aquí. También entiende un año. Cómo se
 * compara y se ordena está en busqueda.js; ir hasta ello, en app.js.
 *
 * Cada resultado lleva el símbolo de lo que es (al pasar el ratón, su nombre; en
 * el móvil, escrito debajo) y sus años, más tenues si no es del que se ve.
 */

import { aniosDe, buscar, juntar, preparar } from './busqueda.js';
import { simboloComoUrl } from './iconos.js';
import { SIEMPRE_ANTES, SIEMPRE_DESPUES } from './tiempo.js';
import { astro, formatearFecha, formatearRango, historico } from './fechas.js';

const escapar = texto => String(texto).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CERCA = 10; // años: dos periodos con menos de esto en medio se escriben como uno

/** El dibujo de cada clase de cosa (24 × 24, a línea). Lo que no está aquí lleva el de un lugar. */
const DIBUJOS = {
  estado: 'M6 21V4c4-2 8 2 12 0v9c-4 2-8-2-12 0',
  confederacion: 'M3 19 12 5l9 14ZM12 5v14M12 5l2-2M12 5l-2-2',
  influencia: 'M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM12 6.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z',
  pueblo: 'M9 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM3 20c0-4 3-6 6-6s6 2 6 6M16 5.4a3 3 0 0 1 0 5.2M17.5 14.4c2 .7 3.5 2.5 3.5 5.6',
  cultura: 'M9 3h6M10 3c0 3-4 4-4 9 0 4 3 6 4 9h4c1-3 4-5 4-9 0-5-4-6-4-9M10 6.5C7 6 5 7 6.5 10M14 6.5c3-.5 5 .5 3.5 3.5',
  ciudades: 'M3 20h18M5 20V11h5v9M10 20V6h5v14M15 20v-7h4v7M12.5 9.5v0M12.5 13v0',
  rio: 'M3 7c3-3 6 3 9 0s6-3 9 0M3 12c3-3 6 3 9 0s6-3 9 0M3 17c3-3 6 3 9 0s6-3 9 0',
  lago: 'M12 5c6 0 9 3 9 7s-3 7-9 7-9-3-9-7 3-7 9-7ZM7 12c2-1.5 3 1.5 5 0s3-1.5 5 0',
  canal: 'M4 8h16M4 16h16M8 12h8',
  uadi: 'M3 9c2-2 4-2 6 0M12 9c2 2 4 2 6 0M6 15c2-2 4-2 6 0M15 15c2 2 4 2 6 0',
  oasis: 'M12 21V11M12 11C10 7 6 7 4 9c4-1 6 0 8 2M12 11c2-4 6-4 8-2-4-1-6 0-8 2M12 11c-1-3 0-5 0-7M5 21h14',
  pantano: 'M6 20c0-6-1-9-2-12M12 20V5M18 20c0-6 1-9 2-12M3 20h18',
  depresion: 'M3 7h4l3 8h4l3-8h4M12 3v5M10 6l2 2 2-2',
  catarata: 'M4 5h7v4c0 4 5 2 5 8M8 5v3c0 5 4 4 4 9M4 20c2-2 4 2 6 0s4-2 6 0 3 1 4 0',
  pozo: 'M5 12h14v8H5zM7 12V6l5-3 5 3v6M12 6v4',
  monte: 'M2 20 9 7l4 7 3-5 6 11Z',
  tierra: 'M3 17c3-1 4-6 8-6s6 4 10 3M3 20h18',
  lugar: 'M12 21s7-6.5 7-11.5A7 7 0 0 0 5 9.5C5 14.5 12 21 12 21ZM12 7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
  anio: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7v5l3.5 2',
};
DIBUJOS.mar = DIBUJOS.rio;
DIBUJOS.ciudad = DIBUJOS.ciudades;
DIBUJOS.costa = DIBUJOS.tierra;
const dibujo = clase => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${DIBUJOS[clase] || DIBUJOS.lugar}"/></svg>`;

/** Unos años (periodos de años decimales) como se escriben: «753–509 a. C.», «hasta 1932», «962–1139, 1305–1450»; '' si es de siempre. */
export function textoDeAnios(periodos, cfg) {
  if (!periodos?.length) return '';
  const juntos = [];
  for (const [desde, hasta] of periodos) {
    if (juntos.length && desde - juntos.at(-1)[1] < CERCA) juntos.at(-1)[1] = hasta;
    else juntos.push([desde, hasta]);
  }
  const fecha = h => ({ anio: h, mes: null, dia: null, precision: '', aprox: false });
  const uno = ([desde, hasta]) => {
    const [a, b] = [fecha(historico(Math.floor(desde))), fecha(historico(Math.ceil(hasta) - 1))];
    if (desde <= SIEMPRE_ANTES) return cfg.t('geografia.hasta', { fecha: formatearFecha(b, cfg) });
    if (hasta >= SIEMPRE_DESPUES) return cfg.t('geografia.desde', { fecha: formatearFecha(a, cfg) });
    return formatearRango(a, b.anio < a.anio ? a : b, cfg);
  };
  return juntos.length > 2 ? uno([juntos[0][0], juntos.at(-1)[1]]) : juntos.map(uno).join(', ');
}

/** Los textos de un objeto en cada idioma: {es: …, en: …} de sus columnas `prefijo_es`, `prefijo_en`… */
const enIdiomas = (fila, prefijo) => Object.fromEntries(Object.entries(fila).filter(([c, v]) => c.startsWith(`${prefijo}_`) && v).map(([c, v]) => [c.slice(prefijo.length + 1), String(v)]));

/** Lo que se puede encontrar en los datos: los elementos, sus formas con nombre propio, los lugares y la geografía. */
export function cosasDelModelo(modelo) {
  const salida = [];
  const apuntar = cosa => { if (Object.keys(cosa.nombres).length) salida.push({ ...cosa, formas: preparar(cosa.nombres) }); };
  for (const el of modelo.elementos.values()) {
    const nombres = enIdiomas(el.fila, 'titulo'), suyo = { categoria: el.categoria, tipo: el.tipo };
    apuntar({ que: 'elemento', id: el.id, nombres, periodos: [[el.span.nInicio, el.span.nFin]], fechas: [el.inicio, el.fin], peso: 2 + (el.impacto || 0) / 5, ...suyo });
    const vistos = new Set(Object.values(nombres));
    for (const g of el.geometrias) {
      const etiquetas = enIdiomas(g.feature.properties || {}, 'etiqueta'), desde = Math.max(g.desde, el.span.nInicio), hasta = Math.min(g.hasta, el.span.nFin), clave = JSON.stringify(etiquetas);
      if (vistos.has(clave) || Object.values(etiquetas).every(e => vistos.has(e)) || !(desde < hasta)) continue;
      vistos.add(clave); // la misma etiqueta en varias formas del elemento (una por fase), una vez
      apuntar({ que: 'forma', id: g.id, nombres: etiquetas, de: nombres, periodos: [[desde, hasta]], peso: 1.5, ...suyo });
    }
  }
  // Un lugar, con cada uno de sus nombres. Si en los idiomas de la app se llama igual en dos épocas (Constantinopla, de los
  // romanos y de los otomanos), una vez, con los dos nombres originales.
  for (const lugar of modelo.lugares.values()) {
    const suyos = new Map();
    for (const { fila, desde, hasta } of modelo.nombres.get(lugar.id) || []) {
      const [a, b] = [Math.max(desde, lugar.desde), Math.min(hasta, lugar.hasta)], { original, ...nombres } = enIdiomas(fila, 'nombre'), clave = JSON.stringify(nombres);
      if (a >= b) continue;
      if (!suyos.has(clave)) suyos.set(clave, { nombres, originales: new Set(), tramos: [] });
      suyos.get(clave).tramos.push([a, b]);
      if (original) suyos.get(clave).originales.add(original);
    }
    for (const { nombres, originales, tramos } of suyos.values()) {
      apuntar({ que: 'lugar', id: lugar.id, clase: lugar.tipo === 'ciudad' ? 'ciudad' : 'lugar', nombres: originales.size ? { ...nombres, original: [...originales] } : nombres, periodos: juntar(tramos), peso: 1 + (lugar.importancia || 0) / 5 });
    }
  }
  for (const { id, tipo, desde, hasta, feature } of modelo.geografia) apuntar({ que: 'geografia', id, clase: tipo, nombres: enIdiomas(feature.properties || {}, 'nombre'), periodos: siempre(desde, hasta), peso: 1.2 });
  // Los nombres de cada época de los ríos y los lagos de la capa base; en vez del que traen (sinRepetir).
  for (const [id, suyos] of modelo.nombres) {
    const clase = /^(rio|lago)-/.exec(id)?.[1];
    if (clase) for (const { fila, desde, hasta } of suyos) apuntar({ que: 'base', clave: id, clase, nombres: enIdiomas(fila, 'nombre'), periodos: siempre(desde, hasta), peso: 0.5 });
  }
  return salida;
}
const siempre = (desde, hasta) => (desde <= SIEMPRE_ANTES && hasta >= SIEMPRE_DESPUES ? [] : [[desde, hasta]]);

export class Buscador {
  /**
   * @param {HTMLElement} caja
   * @param {object} con
   * @param {() => object} con.cfg
   * @param {() => object} con.modelo
   * @param {() => number} con.anio  el del deslizador
   * @param {() => Promise<object[]>} con.base  el índice de la capa base (Mapa.indiceDeNombres)
   * @param {([number, number]) => boolean} con.valeAnio  si un año está en el deslizador
   * @param {(cosa: object) => void} con.onElegir  ir a lo que se ha elegido ({que: 'anio', anio} si es un año)
   */
  constructor(caja, con) {
    Object.assign(this, { caja, con, propias: null, base: null, resultados: [], elegido: 0, simbolos: new Map() });
    caja.innerHTML = `<input type="search" class="buscar-texto" role="combobox" aria-expanded="false" aria-controls="buscar-lista" aria-autocomplete="list" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go">
      <ul id="buscar-lista" class="buscar-lista" role="listbox"></ul><p class="buscar-nota" role="status"></p>`;
    this.texto = caja.querySelector('input');
    this.lista = caja.querySelector('ul');
    this.nota = caja.querySelector('p');
    this.texto.addEventListener('input', () => this.escribir());
    this.texto.addEventListener('keydown', e => this.teclear(e));
    // El clic, y no el pulsar: el dedo puede estar moviendo la lista. Al pulsar solo se evita que el texto pierda el foco.
    this.lista.addEventListener('mousedown', e => e.preventDefault());
    this.lista.addEventListener('click', e => { const fila = e.target.closest('[data-n]'); if (fila) this.elegir(Number(fila.dataset.n)); });
    // Al pulsar fuera, se cierra. (La lupa ya lo hace ella.)
    document.addEventListener('pointerdown', e => { if (this.abierto && !caja.contains(e.target) && !e.target.closest('#boton-buscar')) this.cerrar(); });
    // El teclado del móvil tapa parte de la pantalla: la lista llega hasta él.
    window.visualViewport?.addEventListener('resize', () => this.medir());
  }

  get abierto() { return !this.caja.hidden; }

  abrir() {
    this.caja.hidden = false;
    this.refrescarTextos();
    this.medir();
    this.texto.focus();
    this.texto.select();
    this.preparar();
    this.escribir();
  }

  cerrar() {
    if (!this.abierto) return;
    this.caja.hidden = true;
    this.texto.setAttribute('aria-expanded', 'false');
    this.texto.blur();
  }

  /** Los datos o las fronteras han cambiado: la próxima vez se prepara de nuevo. */
  olvidar() {
    this.propias = this.base = this.deLaBase = null;
    if (this.abierto) { this.preparar(); this.escribir(); }
  }

  medir() {
    if (this.abierto) this.caja.style.setProperty('--alto-visible', `${Math.round(window.visualViewport?.height || innerHeight)}px`);
  }

  refrescarTextos() {
    const cfg = this.con.cfg();
    this.texto.placeholder = cfg.t('buscar.texto');
    this.texto.setAttribute('aria-label', cfg.t('buscar.titulo'));
  }

  /** Lo que se puede encontrar: lo de los datos, ya; lo de la capa base, cuando lo tenga el otro hilo. */
  preparar() {
    this.propias ??= cosasDelModelo(this.con.modelo());
    this.base ??= this.con.base().then(cosas => {
      const conNombre = new Set(this.propias?.filter(c => c.que === 'base').map(c => c.clave));
      this.deLaBase = cosas.map(c => ({ que: 'base', ...c })).filter(c => !conNombre.has(c.clave));
      if (this.abierto) this.escribir();
    }).catch(error => { console.warn('Buscador: sin los nombres de la capa base', error); this.base = null; });
  }

  escribir() {
    const cfg = this.con.cfg(), escrito = this.texto.value, t = this.con.anio();
    const anios = aniosDe(escrito).map(anio => ({ cosa: { que: 'anio', clase: 'anio', anio } })).filter(({ cosa }) => this.con.valeAnio(astro(cosa.anio)));
    this.resultados = [...anios, ...buscar([...this.propias || [], ...this.deLaBase || []], escrito, t, cfg.idioma)];
    this.elegido = 0;
    this.lista.innerHTML = this.resultados.map((r, n) => this.fila(r, n, cfg)).join('');
    this.lista.scrollTop = 0;
    this.nota.textContent = !escrito.trim() ? cfg.t('buscar.ayuda') : this.resultados.length ? '' : cfg.t(this.deLaBase ? 'buscar.nada' : 'buscar.cargando');
    this.nota.hidden = !this.nota.textContent;
    this.texto.setAttribute('aria-expanded', String(this.resultados.length > 0));
    this.marcar();
    this.ponerSimbolos();
  }

  /** El nombre de la clase de una cosa: la categoría y el tipo de un elemento, «Estado», «Río»… */
  nombreDeClase({ que, clase, categoria, tipo }, cfg) {
    if (que === 'elemento' || que === 'forma') {
      const suya = cfg.categorias.get(categoria);
      return `${suya ? cfg.campo(suya, 'nombre') : categoria} · ${cfg.t(`tipo.${tipo}`)}`;
    }
    return cfg.t(['rio', 'lago'].includes(clase) || que === 'geografia' ? `geografia.${clase}` : `buscar.clase.${clase}`);
  }

  fila({ cosa, otro, lejos }, n, cfg) {
    const enOrden = nombres => cfg.ordenIdiomas.map(i => nombres[i]).find(Boolean) || Object.values(nombres)[0];
    const clase = this.nombreDeClase(cosa, cfg);
    let nombre, detalle = '', anios = '';
    if (cosa.que === 'anio') nombre = cfg.t('buscar.ir_al_anio', { anio: formatearFecha({ anio: cosa.anio, mes: null, dia: null, precision: '' }, cfg, { eraComun: cosa.anio > 0 }) });
    else {
      nombre = enOrden(cosa.nombres);
      detalle = [otro !== nombre ? otro : '', cosa.que === 'forma' ? enOrden(cosa.de) : ''].filter(Boolean).join(' · ');
      anios = cosa.fechas ? formatearRango(...cosa.fechas, cfg) : textoDeAnios(cosa.periodos, cfg);
    }
    const simbolo = cosa.categoria === undefined ? dibujo(cosa.clase) : `<img alt="" data-simbolo="${escapar(`${cosa.categoria}|${cosa.tipo}`)}">`;
    return `<li role="option" id="hallado-${n}" data-n="${n}"${lejos ? ' class="lejos"' : ''}><span class="buscar-simbolo" title="${escapar(clase)}">${simbolo}</span>
      <span class="buscar-nombre">${escapar(nombre)}${detalle ? ` <small>${escapar(detalle)}</small>` : ''}<small class="buscar-clase">${escapar(cosa.que === 'anio' ? '' : clase)}</small></span>
      <span class="buscar-anios">${escapar(anios)}</span></li>`;
  }

  /** Los símbolos de las categorías se dibujan una vez y se ponen cuando están. */
  ponerSimbolos() {
    const cfg = this.con.cfg();
    this.lista.querySelectorAll('img[data-simbolo]').forEach(img => {
      const clave = img.dataset.simbolo;
      if (!this.simbolos.has(clave)) this.simbolos.set(clave, simboloComoUrl(cfg, ...clave.split('|')));
      this.simbolos.get(clave).then(url => { img.src = url; });
    });
  }

  marcar() {
    const filas = [...this.lista.children];
    filas.forEach((fila, n) => fila.setAttribute('aria-selected', String(n === this.elegido)));
    if (filas[this.elegido]) this.texto.setAttribute('aria-activedescendant', filas[this.elegido].id);
    else this.texto.removeAttribute('aria-activedescendant');
    filas[this.elegido]?.scrollIntoView({ block: 'nearest' });
  }

  teclear(e) {
    const n = this.resultados.length, pasos = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (e.key === 'Escape') this.cerrar();
    else if (e.key === 'Enter') this.elegir(this.elegido);
    else if (pasos && n) { this.elegido = Math.abs(pasos) === 1 ? (this.elegido + pasos + n) % n : Math.max(0, Math.min(n - 1, this.elegido + pasos)); this.marcar(); }
    else return;
    e.preventDefault();
    e.stopPropagation(); // que Esc no cierre también el panel
  }

  elegir(n) {
    const cosa = this.resultados[n]?.cosa;
    if (!cosa) return;
    this.cerrar();
    this.con.onElegir(cosa);
  }
}
