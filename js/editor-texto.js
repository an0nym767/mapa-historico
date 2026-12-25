/**
 * El campo de texto del editor: Markdown con una barra de botones (negrita,
 * cursiva, apartado, lista, enlaces a páginas web, a otros elementos y a formas
 * del mapa, notas e imágenes) y una vista de cómo queda en el panel.
 *
 * Los botones escriben Markdown en el texto, a la vista: se puede escribir
 * igualmente a mano. Lo insertan como si se tecleara, para que «deshacer»
 * (Ctrl+Z) funcione también con ellos.
 */

import { markdownAHtml, cargarImagenes, creditoDe, dibujarEsquemas } from './markdown.js';
import { formatearRango } from './fechas.js';
import { colorDeElemento, colorDeForma } from './modelo.js';

const escapar = texto => String(texto ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ICONOS = {
  negrita: '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/>',
  cursiva: '<path d="M11 5h7M6 19h7M14.5 5l-5 14"/>',
  apartado: '<path d="M6 5v14M18 5v14M6 12h12"/>',
  lista: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  enlace: '<path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700l-1.500 1.500M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700l1.500-1.500"/>',
  elemento: '<path d="M12 21s-7-6.500-7-11.500a7 7 0 0 1 14 0C19 14.500 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>',
  forma: '<path d="M5 8l8-4 6 6-3 9-9 1z"/>',
  nota: '<path d="M5 4h14v11l-5 5H5zM14 20v-5h5"/>',
  imagen: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M4 16l4.500-4.500 4 4L15 13l5 4.500M15 9h.01"/>',
};

export class CampoTexto {
  /**
   * @param {HTMLElement} contenedor
   * @param {object} p
   * @param p.cfg
   * @param {string} p.valor
   * @param {string} p.etiqueta  el nombre del campo, para los lectores de pantalla
   * @param {(texto: string) => void} p.alCambiar
   * @param {() => object} p.contexto  {modelo, fuente}: para los enlaces y las imágenes de la vista
   * @param {(consulta: string) => {id, titulo, detalle, color?}[]} p.buscarElementos
   * @param {(consulta: string) => {id, titulo, detalle, color?}[]} p.buscarFormas
   * @param {() => Promise<{archivo: string, url: string}[]>} p.imagenes  las del elemento, para ponerlas en el texto
   * @param {(archivo: File) => Promise<string|null>} p.anadirImagen  añade una al elemento; su ruta, o null si no se pudo
   */
  constructor(contenedor, opciones) {
    Object.assign(this, opciones);
    this.contenedor = contenedor;
    this.viendo = false;
    this.urls = [];
    const boton = (id, clave) => `<button type="button" data-boton="${id}" title="${escapar(this.cfg.t(clave))}" aria-label="${escapar(this.cfg.t(clave))}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONOS[id]}</svg></button>`;
    contenedor.innerHTML = `
      <div class="texto-barra" role="toolbar" aria-label="${escapar(this.cfg.t('texto.barra'))}">
        <span class="texto-botones">${Object.keys(ICONOS).map(id => boton(id, `texto.${id}`)).join('')}</span>
        <button type="button" class="texto-ver" data-boton="ver" aria-pressed="false">${escapar(this.cfg.t('texto.ver'))}</button>
      </div>
      <div class="texto-caja" hidden></div>
      <textarea rows="14" aria-label="${escapar(this.etiqueta)}" spellcheck="true"></textarea>
      <div class="texto-vista markdown" hidden></div>`;
    this.area = contenedor.querySelector('textarea');
    this.caja = contenedor.querySelector('.texto-caja');
    this.vista = contenedor.querySelector('.texto-vista');
    this.area.value = this.valor;
    this.area.addEventListener('input', () => this.alCambiar(this.area.value));
    this.area.addEventListener('keydown', e => {
      const tecla = (e.ctrlKey || e.metaKey) && !e.altKey && { b: 'negrita', i: 'cursiva', k: 'enlace' }[e.key.toLowerCase()];
      if (tecla) { e.preventDefault(); this.pulsar(tecla); }
    });
    // Una imagen pegada o arrastrada al texto se añade al elemento.
    for (const evento of ['paste', 'drop']) {
      this.area.addEventListener(evento, e => {
        const archivo = [...((e.clipboardData || e.dataTransfer)?.files || [])].find(f => f.type.startsWith('image/'));
        if (!archivo) return;
        e.preventDefault(); e.stopPropagation();
        this.ponerImagenNueva(archivo);
      });
    }
    contenedor.querySelectorAll('[data-boton]').forEach(b => {
      b.addEventListener('mousedown', e => e.preventDefault()); // el texto no pierde el cursor ni la selección
      b.addEventListener('click', () => this.pulsar(b.dataset.boton));
    });
  }

  liberar() {
    this.urls.forEach(url => URL.revokeObjectURL(url));
    this.urls = [];
  }

  get seleccion() { return this.area.value.slice(this.area.selectionStart, this.area.selectionEnd); }

  /** Cambia el trozo [desde, hasta) del texto como si se escribiera, y deja seleccionado [a, b) (contando desde `desde`). */
  escribir(desde, hasta, texto, a = texto.length, b = a) {
    const { area } = this;
    area.focus();
    area.setSelectionRange(desde, hasta);
    // execCommand está anticuado, pero es lo único que deja «deshacer» en su sitio; si no está, se cambia a mano.
    if (!document.execCommand?.(texto ? 'insertText' : 'delete', false, texto)) {
      area.setRangeText(texto, desde, hasta, 'end');
      area.dispatchEvent(new Event('input', { bubbles: true }));
    }
    area.setSelectionRange(desde + a, desde + b);
  }

  pulsar(id) {
    if (id === 'ver') { this.verOEscribir(); return; }
    if (this.viendo) this.verOEscribir();
    if (this.abierta === id) { this.cerrarCaja(); return; }
    this.cerrarCaja();
    if (id === 'negrita') this.envolver('**');
    else if (id === 'cursiva') this.envolver('*');
    else if (id === 'apartado') this.porLineas('## ');
    else if (id === 'lista') this.porLineas('- ');
    else if (id === 'nota') this.ponerNota();
    else if (id === 'enlace') this.pedirDireccion();
    else if (id === 'imagen') this.elegirImagen();
    else this.buscar(id, id === 'elemento' ? this.buscarElementos : this.buscarFormas);
  }

  /** Pone (o quita) una marca a los dos lados de lo seleccionado, sin sus espacios de los extremos. */
  envolver(marca) {
    const { value } = this.area;
    let [a, b] = [this.area.selectionStart, this.area.selectionEnd];
    while (a < b && /\s/.test(value[a])) a++;
    while (b > a && /\s/.test(value[b - 1])) b--;
    const dentro = value.slice(a, b), n = marca.length;
    const lleva = (antes, despues) => antes.endsWith(marca) && despues.startsWith(marca) && !(n === 1 && antes.endsWith('**') && !antes.endsWith('***'));
    if (dentro && lleva(value.slice(0, a), value.slice(b))) this.escribir(a - n, b + n, dentro, 0, dentro.length);
    else this.escribir(a, b, marca + dentro + marca, n, n + dentro.length);
  }

  /** Pone (o quita) un prefijo al principio de cada línea seleccionada. */
  porLineas(prefijo) {
    const { value, selectionStart, selectionEnd } = this.area;
    const desde = value.lastIndexOf('\n', selectionStart - 1) + 1;
    const fin = value.indexOf('\n', selectionEnd), hasta = fin < 0 ? value.length : fin;
    const lineas = value.slice(desde, hasta).split('\n');
    const todas = lineas.every(l => !l.trim() || l.startsWith(prefijo));
    const nuevas = lineas.map(l => (todas && l.trim() ? l.slice(prefijo.length) : l.trim() || lineas.length === 1 ? prefijo + l.replace(/^(#+|-) /, '') : l)).join('\n');
    this.escribir(desde, hasta, nuevas);
  }

  /** Lo seleccionado, en un bloque aparte (con una línea en blanco antes y después). */
  ponerBloque(texto, a, b) {
    const { value, selectionStart: desde, selectionEnd: hasta } = this.area;
    const antes = value.slice(0, desde).replace(/[ \t]+$/, ''), despues = value.slice(hasta);
    const separa = antes && !antes.endsWith('\n\n') ? (antes.endsWith('\n') ? '\n' : '\n\n') : '';
    const sigue = despues.trim() ? (despues.startsWith('\n\n') ? '' : despues.startsWith('\n') ? '\n' : '\n\n') : '';
    this.escribir(desde, hasta, separa + texto + sigue, separa.length + a, separa.length + b);
  }

  ponerNota() {
    const dentro = this.seleccion.trim() || this.cfg.t('texto.nota_ejemplo');
    this.ponerBloque(`:::nota\n${dentro}\n:::`, 8, 8 + dentro.length);
  }

  // ── La caja de debajo de la barra: buscar un elemento o una forma, una dirección o una imagen ──

  abrirCaja(id, html) {
    this.abierta = id;
    this.rango = [this.area.selectionStart, this.area.selectionEnd]; // al escribir en la caja, el texto pierde el cursor
    this.caja.innerHTML = html;
    this.caja.hidden = false;
    this.contenedor.querySelector(`[data-boton="${id}"]`).classList.add('activo');
    this.caja.onkeydown = e => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation(); // no cierra el editor
      this.cerrarCaja();
      this.area.focus();
    };
  }

  cerrarCaja() {
    if (!this.abierta) return;
    this.contenedor.querySelector(`[data-boton="${this.abierta}"]`)?.classList.remove('activo');
    this.abierta = null;
    this.caja.hidden = true;
    this.caja.innerHTML = '';
  }

  /** Cambia lo que estaba seleccionado al abrir la caja por un enlace; sin nada seleccionado, con `titulo` como texto. */
  ponerEnlace(destino, titulo) {
    const [desde, hasta] = this.rango;
    const texto = this.area.value.slice(desde, hasta).trim() || titulo;
    this.cerrarCaja();
    this.escribir(desde, hasta, `[${texto.replace(/[[\]]/g, '')}](${destino})`);
  }

  pedirDireccion() {
    this.abrirCaja('enlace', `<div class="texto-direccion"><input type="url" placeholder="https://…" aria-label="${escapar(this.cfg.t('texto.direccion'))}"><button type="button">${escapar(this.cfg.t('texto.poner'))}</button></div>`);
    const campo = this.caja.querySelector('input');
    const poner = () => {
      const direccion = campo.value.trim();
      if (!direccion) return;
      const completa = /^[a-z]+:/i.test(direccion) ? direccion : `https://${direccion}`;
      this.ponerEnlace(completa.replace(/[()\s]/g, c => ({ '(': '%28', ')': '%29' }[c] || '%20')), direccion.replace(/^https?:\/\//, '')); // un paréntesis cortaría el enlace
    };
    if (/^https?:\/\/\S+$/.test(this.seleccion.trim())) campo.value = this.seleccion.trim();
    campo.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); poner(); } });
    this.caja.querySelector('button').addEventListener('click', poner);
    campo.focus();
  }

  buscar(id, buscar) {
    this.abrirCaja(id, '');
    buscador(this.caja, {
      cfg: this.cfg, etiqueta: this.cfg.t(id === 'elemento' ? 'texto.buscar_elemento' : 'texto.buscar_forma'), buscar,
      consulta: this.seleccion.trim().slice(0, 60), alElegir: r => this.ponerEnlace(`${id}:${r.id}`, r.titulo),
    });
  }

  async elegirImagen() {
    this.abrirCaja('imagen', `<div class="texto-imagenes"></div><label class="texto-subir"><input type="file" accept="image/*" hidden><span>${escapar(this.cfg.t('imagenes.anadir'))}</span></label>`);
    this.caja.querySelector('input').addEventListener('change', e => { if (e.target.files[0]) this.ponerImagenNueva(e.target.files[0]); });
    const lista = await this.imagenes();
    if (this.abierta !== 'imagen') return;
    this.caja.querySelector('.texto-imagenes').replaceChildren(...lista.map(({ archivo, url }) => {
      const boton = Object.assign(document.createElement('button'), { type: 'button', title: archivo.split('/').pop() });
      boton.append(Object.assign(document.createElement('img'), { src: url, alt: boton.title }));
      boton.addEventListener('click', () => this.ponerImagen(archivo));
      return boton;
    }));
  }

  ponerImagen(archivo) {
    if (this.rango) this.area.setSelectionRange(...this.rango);
    this.cerrarCaja();
    const pie = this.cfg.t('texto.pie');
    this.ponerBloque(`![${pie}](${archivo})`, 2, 2 + pie.length); // con el pie seleccionado, para escribirlo
  }

  async ponerImagenNueva(archivo) {
    this.rango = [this.area.selectionStart, this.area.selectionEnd];
    const ruta = await this.anadirImagen(archivo);
    if (ruta) this.ponerImagen(ruta);
    else this.cerrarCaja();
  }

  // ── La vista ──

  async verOEscribir() {
    this.viendo = !this.viendo;
    this.cerrarCaja();
    const boton = this.contenedor.querySelector('.texto-ver');
    boton.setAttribute('aria-pressed', String(this.viendo));
    boton.textContent = this.cfg.t(this.viendo ? 'texto.escribir' : 'texto.ver');
    this.area.hidden = this.viendo;
    this.vista.hidden = !this.viendo;
    this.liberar();
    if (!this.viendo) { this.area.focus(); return; }
    this.urls = await pintarTexto(this.vista, this.area.value, { cfg: this.cfg, ...this.contexto() });
  }
}

/**
 * Pinta un texto como en el panel de un elemento, sin que sus enlaces lleven a
 * ningún sitio (los que no existen se ven como texto normal, con su aviso).
 * @returns {Promise<string[]>} las direcciones temporales de sus imágenes, para liberarlas después
 */
export async function pintarTexto(destino, texto, { cfg, modelo, fuente, imagenes }) {
  if (!texto.trim()) { destino.innerHTML = `<p class="sin-texto">${escapar(cfg.t('texto.vacio'))}</p>`; return []; }
  destino.innerHTML = markdownAHtml(texto, { propia: cfg.t('nota.propia'), traducida: cfg.t('nota.traducida'), verOriginal: '' });
  destino.querySelectorAll('.nota-original').forEach(b => b.remove());
  destino.querySelectorAll('.enlace-elemento').forEach(a => {
    if (modelo.elementos.has(a.dataset.elemento)) return;
    a.classList.add('enlace-roto');
    a.title = cfg.t('panel.enlace_sin_elemento');
  });
  destino.querySelectorAll('.enlace-forma').forEach(a => {
    const entrada = modelo.formas.get(a.dataset.forma);
    if (entrada) a.style.setProperty('--color-forma', colorDeForma(cfg, entrada.elemento, entrada.forma));
    else a.classList.add('enlace-roto');
  });
  destino.onclick = e => { if (e.target.closest('a[href="#"]')) e.preventDefault(); };
  const urls = await cargarImagenes(destino, fuente, ruta => creditoDe((imagenes || modelo.imagenes).get(ruta), cfg));
  dibujarEsquemas(destino);
  return urls;
}

/**
 * Un campo para buscar por título, con sus resultados debajo: se elige con el
 * ratón, con el dedo o con las flechas e Intro.
 * @param {(consulta: string) => {id, titulo, detalle, color?}[]} p.buscar
 * @param {(resultado) => void} p.alElegir
 */
export function buscador(contenedor, { cfg, etiqueta, buscar, alElegir, consulta = '', enfocar = true }) {
  contenedor.innerHTML = `<div class="buscador"><input type="search" autocomplete="off" spellcheck="false" placeholder="${escapar(etiqueta)}" aria-label="${escapar(etiqueta)}"><ul role="listbox"></ul></div>`;
  const campo = contenedor.querySelector('input'), lista = contenedor.querySelector('ul');
  let resultados = [], elegido = 0;
  const pintar = () => {
    lista.replaceChildren(...resultados.map((r, k) => {
      const li = Object.assign(document.createElement('li'), { className: k === elegido ? 'elegido' : '' });
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(k === elegido));
      li.innerHTML = `<span class="buscador-color" style="${r.color ? `background:${escapar(r.color)}` : 'visibility:hidden'}"></span><span class="buscador-titulo">${escapar(r.titulo)}</span><span class="buscador-detalle">${escapar(r.detalle || '')}</span>`;
      li.addEventListener('click', () => alElegir(r));
      return li;
    }));
    if (!resultados.length && campo.value.trim()) lista.append(Object.assign(document.createElement('li'), { className: 'buscador-nada', textContent: cfg.t('texto.sin_resultados') }));
  };
  const actualizar = () => { resultados = buscar(campo.value.trim()); elegido = 0; pintar(); };
  campo.addEventListener('input', actualizar);
  campo.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); if (resultados[elegido]) alElegir(resultados[elegido]); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    elegido = Math.max(0, Math.min(resultados.length - 1, elegido + (e.key === 'ArrowDown' ? 1 : -1)));
    pintar();
    lista.children[elegido]?.scrollIntoView({ block: 'nearest' });
  });
  campo.value = consulta;
  actualizar();
  // Con algo seleccionado que no lleva a nada, mejor empezar por la lista entera.
  if (consulta && !resultados.length) { campo.value = ''; actualizar(); }
  if (enfocar) campo.focus();
}

// ── Buscar elementos y formas ──

/** Un texto para comparar: en minúsculas y sin acentos. */
const simple = texto => String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Los que tienen todas las palabras de la consulta en `buscar`; primero los que la tienen en su título. */
function filtrar(candidatos, consulta, maximo) {
  const palabras = simple(consulta).split(/\s+/).filter(Boolean), entera = palabras.join(' ');
  const puesto = c => { const t = simple(c.titulo); return (c.primero ? 0 : 4) + (entera && t.startsWith(entera) ? 0 : palabras.every(p => t.includes(p)) ? 1 : 2); };
  return candidatos.filter(c => { const donde = simple(c.buscar); return palabras.every(p => donde.includes(p)); })
    .map(c => [puesto(c), c]).sort(([a, x], [b, y]) => a - b || x.titulo.localeCompare(y.titulo)).slice(0, maximo).map(([, c]) => c);
}

/** Los elementos cuyo título (en cualquier idioma) tiene lo que se busca, con su título en `idioma`. */
export function buscarElementos(modelo, cfg, consulta, { salvo = '', idioma = cfg.idioma, maximo = 8 } = {}) {
  return filtrar([...modelo.elementos.values()].filter(el => el.id !== salvo).map(el => ({
    id: el.id, titulo: el.fila[`titulo_${idioma}`] || cfg.campo(el.fila, 'titulo') || el.id, detalle: formatearRango(el.inicio, el.fin, cfg), color: colorDeElemento(cfg, el),
    buscar: [...cfg.idiomas.map(i => el.fila[`titulo_${i.codigo}`]), el.id].join(' '),
  })), consulta, maximo);
}

/** Lo mismo con las formas del mapa (líneas, áreas y rutas), empezando por las del elemento `primero`. */
export function buscarFormas(modelo, cfg, consulta, { primero = '', idioma = cfg.idioma, maximo = 12 } = {}) {
  return filtrar([...modelo.formas].map(([id, { elemento, forma }]) => {
    const props = forma.feature.properties || {}, de = cfg.campo(elemento.fila, 'titulo') || elemento.id;
    return {
      id, titulo: props[`etiqueta_${idioma}`] || cfg.campo(props, 'etiqueta') || id, detalle: de, color: colorDeForma(cfg, elemento, forma), primero: elemento.id === primero,
      buscar: [...cfg.idiomas.map(i => props[`etiqueta_${i.codigo}`]), id, de].join(' '),
    };
  }), consulta, maximo);
}
