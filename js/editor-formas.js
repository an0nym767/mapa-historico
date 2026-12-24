/**
 * La pestaña «Formas» del editor (editor.js): las manchas, las áreas, las
 * líneas y las rutas del elemento. Aquí se les pone nombre, años, color y
 * borde; dibujarlas es cosa del mapa (dibujo.js), al que se va con «Dibujar» y
 * del que se vuelve aquí.
 *
 * Cada forma es una fila de la instantánea (formas.js) y su tarjeta, una más de
 * las del editor: sus campos van con `data-celda`, como los demás. Los que no
 * se escriben tal cual en los datos (el difuminado en km, el color propio, si
 * una línea es una ruta y las fechas de sus paradas) los lee `leer`.
 */

import { anadirForma, continuarForma, fechaDe, normalizarFecha, numeroComoTexto, quitarForma, usosDeForma } from './editor-datos.js';
import { formatearRango, leerFecha, periodo } from './fechas.js';
import { claseDe, esArea, geometriaDe, sustituyeDe, tiemposDe } from './formas.js';
import { kmDifusa } from './manchas.js';
import { miniatura } from './miniatura.js';
import { colorDeElemento } from './modelo.js';
import { elegir } from './pregunta.js';

const escapar = texto => String(texto ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CRUZ = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const LAPIZ = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1.1-4.4L15.6 5.1a1.8 1.8 0 012.5 0l.8.8a1.8 1.8 0 010 2.5L8.4 18.9zM14 6.8l3.2 3.2"/></svg>';

/** El color de una forma del borrador: el suyo o el de la categoría del elemento. */
export const colorDeFila = (cfg, inst, forma) => (/^#[0-9a-f]{6}$/i.test(forma.color || '') ? forma.color : colorDeElemento(cfg, inst.fila));

/** Cómo se pinta en una miniatura. */
export const comoMiniatura = forma => ({ difusa: 'mancha' }[claseDe(forma)] || claseDe(forma));

/** Cómo se llama una forma: su nombre en ese idioma (o en otro) o, si no tiene, lo que es («Mancha»). */
export const nombreDeForma = (cfg, forma, idioma = cfg.idioma) => forma[`etiqueta_${idioma}`] || cfg.campo(forma, 'etiqueta') || cfg.t(`formas.${claseDe(forma)}`);

/** El modelo de la app con las formas del borrador en lugar de las que tiene el elemento: para enlazarlas en los textos antes de guardarlas. */
export function conFormasDelBorrador(modelo, { id, ahora }) {
  const { fila } = ahora, elemento = modelo.elementos.get(id) || { id, fila, categoria: fila.categoria };
  const suyas = ahora.formas.map(({ id: forma, geometria, color, ...properties }) => [forma, { elemento, forma: { id: forma, color: color || '', feature: { properties } } }]);
  return { ...modelo, formas: new Map([...[...modelo.formas].filter(([, f]) => f.elemento.id !== id), ...suyas]) };
}

export class PestanaFormas {
  /** @param editor  el Editor, para su borrador, sus acciones y sus mensajes */
  constructor(editor) {
    this.editor = editor;
    this.nombres = new Map();  // patrón de `sustituye` → los nombres de esos estados
    this.continuando = null;   // la forma que se va a seguir con otra: se pide el año
  }

  get cfg() { return this.editor.acciones.contexto().cfg; }
  get inst() { return this.editor.borrador.ahora; }
  get formas() { return this.inst.formas; }

  /** Una celda como estaba en los datos (para no escribir «no» donde no había nada, ni al revés). */
  comoEstaba(forma, celda) {
    return this.editor.borrador.inicio?.formas?.find(f => f.id === forma.id)?.[celda] || '';
  }

  // ── Las tarjetas ──

  html() {
    const { cfg } = this, t = clave => escapar(cfg.t(clave));
    return `
      <p class="ajustes-ayuda">${t('formas.ayuda')}</p>
      <ul class="editor-lista">${this.formas.map((f, k) => this.tarjeta(f, k)).join('')}</ul>
      <div class="editor-acciones">
        ${['area', 'linea', 'ruta'].map(clase => `<button type="button" data-accion="forma-nueva" data-clase="${clase}">+ ${t(`formas.nueva_${clase}`)}</button>`).join('')}
      </div>`;
  }

  tarjeta(f, k) {
    const { cfg, editor, inst } = this, t = (clave, v) => escapar(cfg.t(clave, v)), clase = claseDe(f), area = esArea(f);
    const color = colorDeFila(cfg, inst, f), otras = this.formas.filter(x => x !== f).map(x => ({ geometria: geometriaDe(x), color: colorDeFila(cfg, inst, x), como: 'tenue' }));
    const casilla = (celda, clave, marcada, no = '') => `<label class="ajustes-casilla"><input type="checkbox" data-celda="${celda}" data-no="${no}" ${marcada ? 'checked' : ''}> ${t(clave)}</label>`;
    const sino = (celda, clave) => casilla(celda, clave, f[celda] === 'si', this.comoEstaba(f, celda) === 'no' ? 'no' : '');
    const fecha = (celda, clave) => `<div>${editor.campo(cfg.t(clave), celda, f, `placeholder="${t('formas.siempre')}"`)}<p class="editor-vista" data-fecha="${celda}"></p></div>`;
    const abierta = this.abiertas?.has(f.id), dibujo = miniatura([...otras, { geometria: geometriaDe(f), color, como: comoMiniatura(f) }]);
    return `<li class="editor-tarjeta editor-forma" data-fila="forma:${k}">
      <button type="button" class="editor-miniatura" data-accion="forma-dibujar" title="${t('formas.dibujar')}" aria-label="${t('formas.dibujar')}">${dibujo || LAPIZ}</button>
      <div>
        <div class="editor-tarjeta-cabecera"><span class="editor-tarjeta-titulo">${t(`formas.${clase}`)} <small>${escapar(this.resumen(f))}</small></span>
          <button type="button" class="editor-quitar" data-accion="forma-quitar" aria-label="${t('editor.quitar')}" title="${t('editor.quitar')}">${CRUZ}</button></div>
        ${editor.campo(editor.enIdioma('formas.nombre'), `etiqueta_${editor.borrador.idioma}`, f, `maxlength="80" ${this.ejemplo(f)}`)}
        ${f.tiempos ? this.paradas(f) : ''}
        <details class="editor-mas" ${abierta ? 'open' : ''}>
          <summary>${t(area ? 'formas.mas_area' : 'formas.mas_linea')}</summary>
          <div class="editor-fila">${fecha('desde', 'formas.desde')}${fecha('hasta', 'formas.hasta')}</div>
          <div class="editor-fila">
            <div class="ajustes-campo"><span>${t('formas.color')}</span>
              <div class="editor-color"><input type="color" data-celda="color" value="${color}" aria-label="${t('formas.color')}">
                ${f.color ? `<button type="button" class="ajustes-enlace" data-accion="forma-color">${t('formas.color_categoria')}</button>` : `<small>${t('formas.color_de_categoria')}</small>`}</div></div>
            ${area ? editor.campo(cfg.t('formas.difuminado'), 'difuminado', { difuminado: numeroComoTexto(kmDifusa(f.difusa)) || '0' }, 'inputmode="decimal" data-campo="difusa"') : ''}
          </div>
          ${area ? sino('mar', 'formas.mar') + sino('solo_seleccion', 'formas.solo_seleccion') : ''}
          ${!area && geometriaDe(f)?.type === 'LineString' ? casilla('ruta', 'formas.con_fechas', Boolean(f.tiempos)) : ''}
          ${area ? this.sustituidos(f) : ''}
        </details>
        <div class="editor-acciones">
          <button type="button" data-accion="forma-dibujar" data-campo="geometria">${LAPIZ} ${t('formas.dibujar')}</button>
          <button type="button" data-accion="forma-duplicar">${t('formas.duplicar')}</button>
          <button type="button" data-accion="forma-continuar">${t('formas.continuar')}</button>
        </div>
        ${this.continuando === f.id ? `<div class="editor-nueva">
          <p class="ajustes-ayuda">${t('formas.continuar_ayuda')}</p>
          <div class="editor-lugar">${editor.campo(cfg.t('formas.continuar_desde'), 'continuar', {}, `placeholder="${t('editor.fecha_ejemplo')}"`)}
            <button type="button" data-accion="forma-continuar-si">${t('formas.continuar_si')}</button></div>
        </div>` : ''}
      </div>
    </li>`;
  }

  /** Lo que se lee junto a lo que es: sus años, si los tiene. */
  resumen(f) {
    const [desde, hasta] = ['desde', 'hasta'].map(c => fechaDe(f, c)).map(x => (x instanceof Error ? null : x)), { cfg } = this;
    if (desde && hasta) return formatearRango(desde, hasta, cfg);
    if (desde || hasta) return cfg.t(desde ? 'geografia.desde' : 'geografia.hasta', { fecha: formatearRango(desde || hasta, null, cfg) });
    return '';
  }

  /** En un idioma sin nombre, el que tiene en otro, en gris. */
  ejemplo(f) {
    const otro = this.cfg.campo(f, 'etiqueta');
    return `placeholder="${escapar(otro || this.cfg.t('formas.sin_nombre'))}"`;
  }

  /** Las fechas de una ruta: la del primer punto, la del último y las que tengan los demás. */
  paradas(f) {
    const { cfg, editor } = this, tiempos = tiemposDe(f), ultimo = tiempos.length - 1;
    const suyas = tiempos.map((fecha, i) => ({ fecha, i })).filter(({ fecha, i }) => fecha || i === 0 || i === ultimo);
    const nombre = i => cfg.t(i === 0 ? 'formas.parada_primera' : i === ultimo ? 'formas.parada_ultima' : 'formas.parada_n', { n: i + 1 });
    return `<details class="editor-mas" ${suyas.length < 5 ? 'open' : ''}><summary>${escapar(cfg.t('formas.paradas'))} <span class="editor-rango">${suyas.length}</span></summary>
      <div class="editor-paradas">${suyas.map(({ fecha, i }) => editor.campo(nombre(i), `tiempo-${i}`, { [`tiempo-${i}`]: fecha })).join('')}</div>
      <p class="ajustes-ayuda">${escapar(cfg.t('formas.paradas_ayuda'))}</p></details>`;
  }

  /** Los estados del mapa político que no se dibujan mientras se ve, con un botón para añadir otro. */
  sustituidos(f) {
    const { cfg } = this, t = clave => escapar(cfg.t(clave)), grupos = this.porEstados(sustituyeDe(f));
    return `<div class="editor-sustituye"><span>${t(grupos.length ? 'formas.sustituye' : 'formas.sustituye_nada')}</span>
      ${grupos.map(({ nombre, patrones }) => `<span class="editor-ficha">${escapar(nombre)}<button type="button" data-accion="forma-restituir" data-patrones="${escapar(patrones.join('|'))}" aria-label="${t('editor.quitar')}" title="${t('editor.quitar')}">${CRUZ}</button></span>`).join('')}
      <button type="button" class="ajustes-enlace" data-accion="forma-sustituir">${t('formas.sustituye_elegir')}</button></div>`;
  }

  /** Los patrones de `sustituye`, juntos los que son del mismo estado (sus nombres llegan después: montar). */
  porEstados(patrones) {
    const grupos = new Map();
    for (const p of patrones) {
      const nombre = (this.nombres.get(p) || []).map(n => this.cfg.campo(n, 'nombre')).join(', ') || p;
      grupos.set(nombre, [...(grupos.get(nombre) || []), p]);
    }
    return [...grupos].map(([nombre, suyos]) => ({ nombre, patrones: suyos }));
  }

  async montar() {
    const { editor } = this;
    editor.verFechas();
    // Se recuerda qué tarjetas están desplegadas, que se dibujan otra vez con cada cambio.
    editor.cuerpo.querySelectorAll('.editor-forma > div > details:not(:has(.editor-paradas))').forEach(d => d.addEventListener('toggle', () => {
      const { id } = editor.filaDe(d);
      (this.abiertas ??= new Set())[d.open ? 'add' : 'delete'](id);
    }));
    // Con un color propio elegido aparece el botón para volver al de la categoría, y la miniatura cambia.
    editor.cuerpo.querySelectorAll('input[type="color"]').forEach(c => c.addEventListener('change', () => this.redibujar()));
    const faltan = [...new Set(this.formas.flatMap(sustituyeDe))].filter(p => !this.nombres.has(p));
    if (!faltan.length) return;
    const nombres = await editor.acciones.nombresDeEstados(faltan);
    for (const p of faltan) this.nombres.set(p, nombres?.[p] || []);
    // Solo donde se escriben: entre tanto se puede estar escribiendo en otro campo.
    if (nombres && editor.borrador?.pestana === 'formas') editor.cuerpo.querySelectorAll('.editor-sustituye').forEach(n => { n.outerHTML = this.sustituidos(editor.filaDe(n)); });
  }

  // ── Lo que se escribe ──

  /** Lo escrito en un campo de una forma. Devuelve false si es una celda como las demás (la lee el editor). */
  leer(celda, campo, f) {
    if (celda === 'continuar') return true; // aún no es de ninguna forma
    if (celda === 'difuminado') {
      const texto = campo.value.trim().replace(',', '.'), antes = this.comoEstaba(f, 'difusa');
      // Se deja escrito como estaba si dice lo mismo («si» son 30 km; «no» o nada, ninguno).
      const igual = /^\d*\.?\d*$/.test(texto) && kmDifusa(antes) === (Number(texto) || 0);
      f.difusa = igual ? antes : Number(texto) === 0 ? 'no' : texto;
    } else if (celda === 'ruta') {
      const puntos = geometriaDe(f).coordinates, [inicio, fin] = this.extremos(f);
      f.tiempos = campo.checked ? JSON.stringify(puntos.map((_, i) => (i === 0 ? inicio : i === puntos.length - 1 ? fin : ''))) : '';
      this.redibujar();
    } else if (celda.startsWith('tiempo-')) {
      const tiempos = tiemposDe(f).map(x => x || '');
      tiempos[Number(celda.slice(7))] = normalizarFecha(campo.value);
      f.tiempos = JSON.stringify(tiempos);
    } else return false;
    campo.classList.remove('mal');
    this.editor.tocado();
    return true;
  }

  /** Cuándo empieza y cuándo acaba una ruta si no se dice otra cosa: como ella o como su elemento. */
  extremos(f, fila = this.inst.fila) { return [f.desde || fila.inicio || '', f.hasta || fila.fin || fila.inicio || '']; }

  // ── Los botones ──

  /** @param {HTMLElement} boton  el pulsado; `k`, la tarjeta en la que está */
  async ejecutar(accion, k, boton) {
    const { editor, inst, cfg } = this, f = this.formas[k];
    switch (accion) {
      case 'forma-nueva': await this.nueva(boton.dataset.clase); break;
      case 'forma-dibujar': await this.dibujar(f.id); break;
      case 'forma-quitar': await this.quitar(f); break;
      case 'forma-color': f.color = ''; editor.tocado(); this.redibujar(); break;
      case 'forma-duplicar': anadirForma(inst, { ...f }); editor.tocado(); editor.editar(); this.ver(this.formas.length - 1); break;
      case 'forma-continuar': this.continuando = this.continuando === f.id ? null : f.id; this.redibujar(); if (this.continuando) this.ver(k, '[data-celda="continuar"]'); break;
      case 'forma-continuar-si': await this.continuar(f); break;
      case 'forma-restituir': {
        const fuera = boton.dataset.patrones.split('|');
        f.sustituye = sustituyeDe(f).filter(p => !fuera.includes(p)).join('|');
        editor.tocado();
        this.redibujar();
        break;
      }
      case 'forma-sustituir': await this.sustituir(f); break;
      default: editor.mensaje(cfg.t('error.otro', { detalle: accion }), true);
    }
  }

  /** Las tarjetas otra vez, sin moverse de donde se está. */
  redibujar() {
    const { cuerpo } = this.editor, { scrollTop } = cuerpo;
    this.editor.dibujarPestana();
    cuerpo.scrollTop = scrollTop;
  }

  /** Enseña una tarjeta y, si se dice, pone el cursor en uno de sus campos. */
  ver(k, campo = 'input') {
    const tarjeta = this.editor.cuerpo.querySelectorAll('.editor-lista > *')[k];
    tarjeta?.scrollIntoView({ block: 'nearest' });
    tarjeta?.querySelector(campo)?.focus({ preventScroll: true });
  }

  /** Una forma nueva se empieza por dibujarla; si se cancela, no queda nada. */
  async nueva(clase) {
    const id = anadirForma(this.inst, clase === 'ruta' ? { tiempos: '[]' } : {});
    if (!await this.dibujar(id, clase)) return;
    this.ver(this.formas.findIndex(f => f.id === id));
  }

  /** Va al mapa a dibujar una forma y vuelve con ella. Devuelve si se ha dibujado algo. */
  async dibujar(id, clase = null) {
    const { editor } = this, { borrador: b } = editor, f = b.ahora.formas.find(x => x.id === id), antes = { ...f }, nueva = !f.geometria;
    const poner = ({ geometria, tiempos, sustituye, km }) => {
      f.geometria = geometria ? JSON.stringify(geometria) : '';
      if (tiempos) f.tiempos = JSON.stringify(tiempos);
      if (sustituye) f.sustituye = sustituye.join('|');
      // Un área nueva empieza con el borde difuminado (según lo cerca que se dibuje) y entonces, como todas las manchas de
      // los datos, solo se ve con su elemento seleccionado.
      if (nueva && km) Object.assign(f, { difusa: String(km), solo_seleccion: 'si' });
    };
    editor.apartar();
    const resultado = await editor.acciones.onDibujar(b, f, clase || (esArea(f) ? 'area' : claseDe(f)), { extremos: this.extremos(f, b.ahora.fila), alPaso: r => { poner(r); editor.tocado(); } });
    if (editor.borrador !== b) return false; // mientras tanto se ha descartado
    if (resultado) poner(resultado);
    else if (nueva) b.ahora.formas = b.ahora.formas.filter(x => x !== f);
    else { for (const c of Object.keys(f)) delete f[c]; Object.assign(f, antes); }
    editor.tocado();
    editor.abrir(b);
    return Boolean(resultado);
  }

  async quitar(f) {
    const { cfg, editor, inst } = this, paginas = usosDeForma(inst, f.id);
    const seguro = await elegir({
      titulo: cfg.t('formas.quitar_titulo', { nombre: nombreDeForma(cfg, f, editor.borrador.idioma) }),
      texto: [cfg.t('formas.quitar_texto'), ...(paginas.length ? [cfg.t('formas.quitar_enlaces')] : [])],
      opciones: [{ id: 'quitar', texto: cfg.t('formas.quitar'), peligro: true }], cancelar: cfg.t('editor.cancelar'),
    });
    if (!seguro) return;
    quitarForma(inst, f.id);
    editor.tocado();
    editor.editar();
  }

  /** «Cambia con el tiempo»: desde una fecha, la sigue otra forma, que empieza igual y se dibuja ya. */
  async continuar(f) {
    const { cfg, editor, inst } = this, campo = editor.cuerpo.querySelector('[data-celda="continuar"]'), fecha = normalizarFecha(campo.value);
    const mal = clave => { campo.classList.add('mal'); campo.focus(); editor.mensaje(cfg.t(clave), true); };
    let momento;
    try { [momento] = periodo(leerFecha(fecha)); } catch { mal('editor.fecha_mal'); return; }
    const [inicio, fin] = this.extremos(f).map((x, i) => { try { return periodo(leerFecha(x))[i]; } catch { return i ? Infinity : -Infinity; } });
    if (momento <= inicio || momento >= fin) { mal('formas.continuar_fuera'); return; }
    this.continuando = null;
    const id = continuarForma(inst, f.id, fecha);
    editor.tocado();
    await this.dibujar(id);
    this.ver(this.formas.findIndex(x => x.id === id));
  }

  /** Un estado del mapa político, elegido en él, que no se dibuja mientras se ve la forma. */
  async sustituir(f) {
    const { cfg, editor } = this, { borrador: b } = editor;
    editor.apartar();
    const estado = await editor.acciones.onElegirEstado(b, f);
    if (editor.borrador !== b) return;
    if (estado) {
      const patrones = estado.patron.split('|');
      f.sustituye = [...new Set([...sustituyeDe(f), ...patrones])].join('|');
      for (const p of patrones) this.nombres.set(p, [estado.nombres]);
      editor.tocado();
    }
    editor.abrir(b);
    this.ver(this.formas.indexOf(f), 'details:not(:has(.editor-paradas)) summary');
    if (estado === null) editor.mensaje(cfg.t('dibujo.sin_estado'), true);
  }
}
