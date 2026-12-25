/**
 * Enseñar las diferencias entre dos versiones de un elemento (instantáneas, ver
 * cambios.js): qué has cambiado en este dispositivo y, si algo ha cambiado
 * también en los datos, las dos versiones para elegir. Los dibujos de sus
 * formas, en miniatura, con la versión anterior a rayas.
 */

import { diferencias } from './diferencias.js';
import { claveRelacion, unidadDe } from './cambios.js';
import { fechaDe } from './editor-datos.js';
import { colorDeFila, comoMiniatura, nombreDeForma } from './editor-formas.js';
import { formatearRango, leerFecha } from './fechas.js';
import { geometriaDe, tiemposDe } from './formas.js';
import { kmDifusa } from './manchas.js';
import { miniatura } from './miniatura.js';

const escapar = texto => String(texto ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lista = texto => (texto ? String(texto).split('|').filter(Boolean) : []);

// ── Con palabras ────────────────────────────────────────────────────────────

const deIdioma = /^(titulo|resumen|fecha_epoca|nota|etiqueta)_(\w+)$/;
/** Lo que no hace falta contar: lo pone la app sola. */
const CALLADAS = new Set(['por_traducir', 'orden', 'origen', 'panel_id', 'id', 'idioma_origen']);

/** El nombre de una columna, como en el editor: «Título (alemán)». */
function nombreDe(columna, cfg) {
  const [, base, idioma] = deIdioma.exec(columna) || [];
  return base ? `${cfg.t(`cambio.${base}`)} (${cfg.nombreIdioma(idioma)})` : cfg.t(`cambio.${columna}`);
}

/** El valor de una columna, como se lee en la app. */
function valorDe(columna, fila, cfg) {
  if (!fila) return '';
  if (columna === 'lugar') return fila.lat ? `${fila.lat}, ${fila.lon}` : '';
  if (['inicio', 'fin', 'desde', 'hasta'].includes(columna)) {
    const fecha = fechaDe(fila, columna);
    return fecha && !(fecha instanceof Error) ? formatearRango(fecha, null, cfg) : fila[columna] || '';
  }
  const valor = fila[columna] || '';
  if (columna === 'difusa') return kmDifusa(valor) ? `${kmDifusa(valor)} km` : cfg.t('cambio.difusa_nada');
  if (columna === 'mar' || columna === 'solo_seleccion') return cfg.t(valor === 'si' ? 'cambio.si' : 'cambio.no');
  if (columna === 'color') return valor || cfg.t('cambio.color_categoria');
  if (!valor) return '';
  if (columna === 'sustituye') return lista(valor).join(' · ');
  if (columna === 'tipo') return cfg.t(`tipo.${valor}`);
  if (columna === 'categoria') return cfg.campo(cfg.categorias.get(valor) || {}, 'nombre') || valor;
  if (columna === 'calendario_epoca') return cfg.campo(cfg.calendarios.get(valor) || {}, 'nombre') || valor;
  if (columna === 'impacto') return `${valor} · ${cfg.t(`editor.impacto_${valor}`)}`;
  if (columna === 'revisado') return cfg.t(valor === 'si' ? 'cambio.si' : 'cambio.no');
  if (columna === 'etiquetas') return lista(valor).join(' · ');
  return valor;
}

const tituloDe = (fila, cfg) => cfg.campo(fila, 'titulo');

/** Las fechas de los puntos de una ruta que la tienen: «mayo de 1618 → 1620 → 1632». */
const fechasDeRuta = (fila, cfg) => (tiemposDe(fila) || []).filter(Boolean).map(t => { try { return formatearRango(leerFecha(t), null, cfg); } catch { return t; } }).join(' → ');

/** El dibujo de una forma y, si se da, el de antes debajo. */
function dibujoDe(cfg, inst, forma, antes = null) {
  const capa = (f, como) => (f?.geometria ? [{ geometria: geometriaDe(f), color: colorDeFila(cfg, inst, f), como }] : []);
  return miniatura([...capa(forma, forma && comoMiniatura(forma)), ...capa(antes, 'antes')], { ancho: 200, alto: 130 });
}

/** «Forma parte de «Unificación»», vista desde el elemento `id`. */
export function nombreRelacion(r, id, { cfg, modelo }) {
  const inversa = r.destino === id && r.origen !== id;
  const otro = modelo.elementos.get(inversa ? r.origen : r.destino);
  const clave = inversa && r.tipo !== 'relacionado_con' ? `relacion.${r.tipo}.inversa` : `relacion.${r.tipo}`;
  return `${cfg.t(clave)} ${cfg.comillas(otro ? cfg.campo(otro.fila, 'titulo') : inversa ? r.origen : r.destino)}`;
}

/**
 * Qué cambia de una instantánea a otra, con las palabras de la app.
 * @param antes  null si el elemento es nuevo
 * @returns {{etiqueta: string, antes: string, ahora: string, texto?: boolean, dibujo?: string}[]}  `texto`: un texto
 *   largo, para enseñar solo los párrafos que cambian; `dibujo`: un SVG
 */
export function describir(antes, ahora, contexto) {
  const { cfg } = contexto;
  const id = ahora.fila.id;
  const salida = [];
  const poner = (etiqueta, a, b, resto = {}) => { if (a !== b) salida.push({ etiqueta, antes: a, ahora: b, ...resto }); };
  const celdas = (vieja, nueva, prefijo = '') => {
    const columnas = [...new Set([...Object.keys(nueva), ...Object.keys(vieja)].filter(c => (vieja[c] || '') !== (nueva[c] || '')).map(unidadDe))];
    for (const c of columnas) if (!CALLADAS.has(c)) poner(prefijo + nombreDe(c, cfg), valorDe(c, vieja, cfg), valorDe(c, nueva, cfg));
  };
  if (antes) celdas(antes.fila, ahora.fila);

  const [paginasAntes, paginasAhora] = [antes?.paneles || [], ahora.paneles].map(l => new Map(l.map(p => [p.panel_id, p])));
  const variasPaginas = paginasAntes.size > 1 || paginasAhora.size > 1;
  const nombrePagina = p => tituloDe(p, cfg) || p.panel_id;
  const textoDe = (inst, panel) => cfg.ordenIdiomas.map(i => inst.textos[`${panel}.${i}`]).find(Boolean) || '';
  for (const [panel, p] of paginasAhora) {
    const vieja = paginasAntes.get(panel);
    if (!vieja) { if (antes) poner(cfg.t('cambio.pagina_nueva', { titulo: nombrePagina(p) }), '', textoDe(ahora, panel), { texto: true }); continue; }
    const prefijo = variasPaginas ? `${cfg.comillas(nombrePagina(p))}: ` : '';
    if (variasPaginas) celdas(vieja, p, prefijo);
    for (const { codigo } of cfg.idiomas) {
      const clave = `${panel}.${codigo}`;
      poner(`${prefijo}${cfg.t('cambio.texto')} (${cfg.nombreIdioma(codigo)})`, antes.textos[clave] || '', ahora.textos[clave] || antes.textos[clave] || '', { texto: true });
    }
  }
  for (const [panel, p] of paginasAntes) if (!paginasAhora.has(panel)) poner(cfg.t('cambio.pagina_quitada', { titulo: nombrePagina(p) }), textoDe(antes, panel), '', { texto: true });
  const orden = (de, en) => [...de.keys()].filter(k => en.has(k));
  if (orden(paginasAntes, paginasAhora).join('|') !== orden(paginasAhora, paginasAntes).join('|')) {
    const nombres = m => orden(m, m === paginasAntes ? paginasAhora : paginasAntes).map(k => nombrePagina(paginasAhora.get(k))).join(' → ');
    poner(cfg.t('cambio.orden'), nombres(paginasAntes), nombres(paginasAhora));
  }

  const comparar = (viejas, nuevas, clave, nombre, tipo) => {
    const [a, b] = [viejas, nuevas].map(l => new Map(l.map(f => [clave(f), f])));
    for (const [k, f] of b) {
      if (!a.has(k)) { if (antes) poner(cfg.t(`cambio.${tipo}_nueva`), '', nombre(f)); continue; }
      const resto = x => JSON.stringify(Object.entries(x).filter(([c, v]) => v && c !== 'orden').sort());
      if (resto(a.get(k)) !== resto(f)) poner(cfg.t(`cambio.${tipo}`), detalle(a.get(k), nombre), detalle(f, nombre));
    }
    for (const [k, f] of a) if (!b.has(k)) poner(cfg.t(`cambio.${tipo}_quitada`), nombre(f), '');
  };
  // Con lo mismo en dos idiomas, una vez.
  const detalle = (f, nombre) => [...new Set([nombre(f), ...['nota', 'autor', 'licencia', 'fuente_url', ...cfg.idiomas.flatMap(i => ['referencia', 'nota', 'autor', 'licencia'].map(c => `${c}_${i.codigo}`))].map(c => f[c])])].filter(Boolean).join(' · ');
  comparar(antes?.relaciones || [], ahora.relaciones, claveRelacion, r => nombreRelacion(r, id, contexto), 'relacion');
  comparar(antes?.fuentes || [], ahora.fuentes, f => `${cfg.comun(f, 'referencia')}|${f.url || ''}`, f => [cfg.comun(f, 'referencia'), f.url].filter(Boolean).join(' '), 'fuente');
  comparar(antes?.imagenes || [], ahora.imagenes, f => f.archivo, f => f.archivo.split('/').pop(), 'imagen');
  describirFormas(antes, ahora, { cfg, salida, celdas });
  return salida;
}

/** Las formas nuevas, las quitadas y lo que cambia en las demás: sus celdas, como las del elemento, y su dibujo. */
function describirFormas(antes, ahora, { cfg, salida, celdas }) {
  if (!antes) return;
  const [viejas, nuevas] = [antes, ahora].map(inst => new Map((inst.formas || []).map(f => [f.id, f]))), llamar = f => cfg.comillas(nombreDeForma(cfg, f));
  for (const [id, f] of nuevas) {
    const vieja = viejas.get(id);
    if (!vieja) { salida.push({ etiqueta: cfg.t('cambio.forma_nueva', { nombre: llamar(f) }), antes: '', ahora: fechasDeRuta(f, cfg), dibujo: dibujoDe(cfg, ahora, f) }); continue; }
    const prefijo = `${llamar(f)}: `, sinDibujo = ({ geometria, tiempos, ...resto }) => resto; // eslint-disable-line no-unused-vars
    celdas(sinDibujo(vieja), sinDibujo(f), prefijo);
    if ((vieja.geometria || '') !== (f.geometria || '')) salida.push({ etiqueta: prefijo + cfg.t('cambio.geometria'), antes: '', ahora: '', dibujo: dibujoDe(cfg, ahora, f, vieja) });
    const [a, b] = [vieja, f].map(x => fechasDeRuta(x, cfg));
    if (a !== b) salida.push({ etiqueta: prefijo + cfg.t('cambio.tiempos'), antes: a, ahora: b });
  }
  for (const [id, f] of viejas) if (!nuevas.has(id)) salida.push({ etiqueta: cfg.t('cambio.forma_quitada', { nombre: llamar(f) }), antes: '', ahora: '', dibujo: dibujoDe(cfg, antes, null, f) });
}

// ── En pantalla ─────────────────────────────────────────────────────────────

/** Dos versiones de un texto con lo que cambia marcado; de uno largo (`parrafos`), solo los párrafos que cambian. */
function htmlDiferencias(antes, ahora, parrafos) {
  if (!antes || !ahora) {
    const [etiqueta, texto] = antes ? ['del', antes] : ['ins', ahora];
    const corto = parrafos && texto.length > 600 ? `${texto.slice(0, 600)}…` : texto;
    return `<${etiqueta}>${escapar(corto)}</${etiqueta}>`;
  }
  // Los trozos, partidos por líneas: cada línea sabe si algo suyo cambia.
  const lineas = [{ html: '', cambia: false }];
  for (const { tipo, texto } of diferencias(antes, ahora)) {
    texto.split('\n').forEach((trozo, k) => {
      if (k) lineas.push({ html: '', cambia: false });
      const linea = lineas[lineas.length - 1];
      if (!trozo) return;
      linea.html += tipo === 'igual' ? escapar(trozo) : `<${tipo === 'puesto' ? 'ins' : 'del'}>${escapar(trozo)}</${tipo === 'puesto' ? 'ins' : 'del'}>`;
      linea.cambia ||= tipo !== 'igual';
    });
  }
  if (!parrafos) return lineas.map(l => l.html).join('<br>');
  const partes = [];
  lineas.forEach((l, k) => {
    if (l.cambia) partes.push(`<p>${l.html}</p>`);
    else if (l.html && (k === 0 || partes[partes.length - 1] !== '<p class="cambio-salto">⋯</p>')) partes.push('<p class="cambio-salto">⋯</p>');
  });
  return partes.join('');
}

const htmlCambio = c => `<li><span class="cambio-nombre">${escapar(c.etiqueta)}</span>${c.dibujo ? `<div class="cambio-dibujo">${c.dibujo}</div>` : ''}
  ${c.antes || c.ahora ? `<div class="cambio-valor${c.texto ? ' cambio-texto' : ''}">${htmlDiferencias(c.antes, c.ahora, c.texto)}</div>` : ''}</li>`;

/** Un diálogo como los demás, que se quita solo al cerrarse. `alCerrar` recibe su returnValue. */
function dialogo(html, clase, alCerrar = () => {}) {
  const d = Object.assign(document.createElement('dialog'), { className: `pregunta ${clase}`, innerHTML: html });
  d.addEventListener('close', () => { alCerrar(d.returnValue); d.remove(); });
  document.body.append(d);
  d.showModal();
  return d;
}

/**
 * «Ver qué ha cambiado»: tus cambios en un elemento, uno a uno.
 * @param {{texto, accion}[]} acciones  botones para hacer algo con ellos (deshacerlos, subirlos…)
 */
export function verCambios({ titulo, antes, ahora, contexto, acciones = [] }) {
  const { cfg } = contexto;
  const cambios = describir(antes, ahora, contexto);
  const cuerpo = antes ? `<ul class="cambio-lista">${cambios.map(htmlCambio).join('')}</ul>` : `<p class="pregunta-texto">${escapar(cfg.t('cambio.elemento_nuevo'))}</p>`;
  const d = dialogo(`
    <form method="dialog">
      <h2>${escapar(cfg.t('cambio.titulo_dialogo', { titulo }))}</h2>
      ${cambios.length || !antes ? cuerpo : `<p class="pregunta-texto">${escapar(cfg.t('cambio.nada'))}</p>`}
      <div class="pregunta-pie">
        ${acciones.map((a, k) => `<button type="submit" value="${k}" class="pregunta-cancelar${a.peligro ? ' peligro' : ''}">${escapar(a.texto)}</button>`).join('')}
        <button type="submit" value="" class="pregunta-cancelar principal">${escapar(cfg.t('panel.cerrar'))}</button>
      </div>
    </form>`, 'comparar', valor => acciones[valor]?.accion());
  d.querySelector('.principal').focus();
}

/** Cómo se llama lo que choca. */
function nombreChoque(c, { cfg, panelesDe, formasDe }) {
  if (c.clase === 'elemento') return cfg.t('choque.elemento');
  if (c.tabla === 'formas') {
    const nombre = cfg.comillas(nombreDeForma(cfg, formasDe(c.clave)));
    return c.clase === 'fila' ? cfg.t('choque.forma', { nombre }) : `${nombre}: ${nombreDe(c.columna, cfg)}`;
  }
  const pagina = c.tabla === 'paneles' ? panelesDe(c.clave) : '';
  if (c.clase === 'fila') return cfg.t('choque.pagina', { titulo: pagina });
  const nombre = c.clase === 'texto' ? `${cfg.t('cambio.texto')} (${cfg.nombreIdioma(c.columna.slice(6))})` : nombreDe(c.columna, cfg);
  return pagina ? `${cfg.comillas(pagina)}: ${nombre}` : nombre;
}

/**
 * Cuando un elemento ha cambiado en este dispositivo y también en los datos:
 * enseña cada cosa que choca con lo que hizo cada uno, y espera a que se elija.
 * @param {object[]} p.choques   los de fusionar()
 * @param {object[]} p.instantaneas  las que hay (la tuya, la de los datos…), para los títulos de las páginas
 * @returns {Promise<Map<string, 'mio'|'suyo'>|null>}  lo elegido, o null si se cancela
 */
export function elegirVersiones({ titulo, choques, instantaneas, contexto }) {
  const { cfg } = contexto;
  // El título de la página, si hay varias (en un elemento de una sola, sobra).
  const vistas = instantaneas.filter(Boolean);
  const panelesDe = id => {
    const p = vistas.flatMap(i => i.paneles).find(x => x.panel_id === id);
    return vistas.some(i => i.paneles.length > 1) ? (p && tituloDe(p, cfg)) || id : '';
  };
  const formasDe = id => vistas.flatMap(i => i.formas || []).find(f => f.id === id) || { id };
  const version = (c, quien) => {
    const valor = c[quien], forma = c.tabla === 'formas';
    if (c.clase === 'elemento') return escapar(cfg.t(`choque.elemento_${quien}`));
    if (c.clase === 'fila') return escapar(cfg.t(`choque.${forma ? 'forma' : 'pagina'}_${valor ? 'cambiada' : 'quitada'}`)) + (forma && valor ? dibujoDe(cfg, vistas[0], valor) : '');
    // El dibujo de cada uno, con el de antes de los dos cambios debajo.
    if (forma && c.columna === 'geometria') return dibujoDe(cfg, vistas[0], { ...formasDe(c.clave), ...valor }, { ...formasDe(c.clave), ...c.base }) + escapar(fechasDeRuta(valor, cfg));
    if (c.clase === 'texto') return c.trozos.map(t => htmlDiferencias(t.base, t[quien], true)).join('<p class="cambio-salto">⋯</p>');
    return escapar(valorDe(c.columna, valor, cfg) || cfg.t('choque.vacio'));
  };
  return new Promise(listo => {
    const d = dialogo(`
      <form method="dialog">
        <h2>${escapar(cfg.t('choque.titulo', { titulo }))}</h2>
        <p class="pregunta-texto">${escapar(cfg.t('choque.texto'))}</p>
        <ol class="choque-lista">${choques.map((c, k) => `
          <li><fieldset>
            <legend>${escapar(nombreChoque(c, { cfg, panelesDe, formasDe }))}</legend>
            ${['mio', 'suyo'].map(quien => `<label class="choque-version">
              <input type="radio" name="choque-${k}" value="${quien}" ${quien === 'mio' ? 'checked' : ''}>
              <span class="choque-quien">${escapar(cfg.t(`choque.${quien}`))}</span>
              <span class="choque-valor${c.clase === 'texto' ? ' cambio-texto' : ''}">${version(c, quien)}</span>
            </label>`).join('')}
          </fieldset></li>`).join('')}</ol>
        <div class="pregunta-pie">
          <button type="submit" value="" class="pregunta-cancelar">${escapar(cfg.t('choque.despues'))}</button>
          <button type="submit" value="elegir" class="pregunta-cancelar principal">${escapar(cfg.t('choque.guardar'))}</button>
        </div>
      </form>`, 'comparar', valor => {
      if (valor !== 'elegir') { listo(null); return; }
      listo(new Map(choques.map((c, k) => [c.id, d.querySelector(`[name="choque-${k}"]:checked`).value])));
    });
    d.querySelector('input').focus();
  });
}
