/**
 * Diálogo de ajustes: descargar todo el mapa para usarlo sin conexión, idioma,
 * estilo de las fronteras, paisaje de fondo, cuándo sale el aviso de las
 * formas, los atajos de teclado, conexión con el repositorio de datos (y si su
 * token puede escribir), tus elementos (añadir uno, lo que está a medias y los
 * cambios de este dispositivo), lo que se exporta para Claude, los elementos
 * ocultos en este dispositivo, los paquetes (vista previa y los que están solo
 * aquí), medir el rendimiento y avisos.
 *
 * La conexión (repositorio y token) se guarda solo en este dispositivo. El
 * token nunca se muestra después de guardarlo.
 */

import { conTecla } from './atajos.js';
import { MODOS_AVISO } from './puntero.js';

const escapar = texto => String(texto).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Página de GitHub para crear un token de acceso de grano fino.
const URL_NUEVO_TOKEN = 'https://github.com/settings/personal-access-tokens/new';

export class Ajustes {
  /**
   * @param {HTMLDialogElement} dialogo
   * @param {object} acciones
   * @param {(codigo: string) => void} acciones.onIdioma
   * @param {(repo: string, token: string) => Promise<void>} acciones.onConectar  lanza un Error con mensaje si falla
   * @param {() => Promise<void>} acciones.onSincronizar
   * @param {() => Promise<void>} acciones.onDesconectar
   * @param {(id: string|null) => void} acciones.onEditar  abre el editor de un elemento (null: uno nuevo)
   * @param {(id: string) => void} acciones.onCambio  enseña lo cambiado en este dispositivo en un elemento
   * @param {() => void} acciones.onSubirCambios      sube todos los cambios al repositorio
   * @param {() => void} acciones.onDescargarCambios  los descarga en un archivo
   * @param {() => void} acciones.onIndice  exporta el índice de tus datos para Claude
   * @param {() => void} acciones.onPorTraducir  exporta para Claude los elementos con algo por traducir
   * @param {() => void} acciones.onDescargar  descarga todo el mapa en este dispositivo
   * @param {() => void} acciones.onPararDescarga
   * @param {(encendidos: boolean) => void} acciones.onAtajos  enciende o apaga los atajos de teclado
   * @param {() => void} acciones.onListaAtajos  enseña la lista de atajos
   * @param {() => void} acciones.onMedir  mide lo fluido que va el mapa en este dispositivo
   * @param {() => Promise<boolean|null>} acciones.onComprobarToken  pregunta a GitHub si el token puede escribir
   * @param {(ids: string[]|null) => void} acciones.onMostrar  vuelve a mostrar elementos ocultos (null: todos)
   * @param {(id: string) => Promise<void>} acciones.onSubirPaquete   sube al repositorio un paquete de este dispositivo
   * @param {(id: string) => Promise<void>} acciones.onQuitarPaquete  lo quita del dispositivo
   */
  constructor(dialogo, acciones) {
    this.dialogo = dialogo;
    this.acciones = acciones;
    dialogo.addEventListener('click', e => { if (e.target === dialogo) dialogo.close(); }); // clic fuera
  }

  /**
   * @param cfg configuración
   * @param {object} estado {modo, repo, ultimaSincronizacion, avisos, version}
   */
  abrir(cfg, estado) {
    this.cfg = cfg;
    this.estado = estado;
    this.dibujar();
    if (!this.dialogo.open) this.dialogo.showModal();
  }

  /** Cambia parte del estado sin volver a dibujar el diálogo: solo los textos del estado de la conexión y del token. */
  actualizarEstado(cambios) {
    if (!this.estado) return;
    Object.assign(this.estado, cambios);
    const parrafo = this.dialogo.querySelector('.ajustes-estado');
    if (parrafo) parrafo.textContent = this.textoEstado();
    const token = this.dialogo.querySelector('.ajustes-token-texto');
    if (token) token.textContent = this.textoToken();
  }

  /**
   * Cómo va lo de tener todo el mapa en este dispositivo (el `estado` de descargas.js). Mientras
   * descarga cambia a menudo: solo la cifra y la barra, y así el botón no pierde el foco.
   */
  ponerDescarga(descarga) {
    if (!this.estado) return;
    this.estado.descarga = descarga;
    const caja = this.dialogo.querySelector('.ajustes-descarga');
    if (!caja) return;
    if (caja.dataset.fase !== descarga.fase || descarga.fase !== 'bajando') { caja.outerHTML = this.dibujoDescarga(); this.escucharDescarga(); return; }
    caja.querySelector('p').textContent = this.textoDescarga();
    caja.querySelector('progress').value = descarga.hechos / descarga.total;
  }

  textoDescarga() {
    const { cfg, estado: { descarga: { fase, error, hechos, total, ocupa } } } = this;
    if (fase === 'bajando') return cfg.t('descarga.bajando', { hechos: this.megas(hechos), total: this.megas(total) });
    return cfg.t(`descarga.${(fase === 'falta' && error) || fase}`, { mb: this.megas(ocupa, 0) });
  }

  megas(bytes = 0, decimales = 1) {
    return (bytes / 1e6).toLocaleString(this.cfg.idioma, { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
  }

  dibujoDescarga() {
    const { cfg, estado: { descarga: { fase, bytes, hechos, total, empezada } } } = this;
    const dibujo = fase === 'completo' ? 'M5 12.5l4.5 4.5L19 7.5' : 'M12 4v11M7 10.5l5 5 5-5M5 20h14';
    const boton = { falta: cfg.t(empezada ? 'descarga.seguir' : 'descarga.boton', { mb: this.megas(Math.max(bytes, 1e5)) }), bajando: cfg.t('descarga.parar') }[fase];
    return `<section class="ajustes-descarga" data-fase="${fase}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${dibujo}"/></svg>
          <h3>${escapar(cfg.t('descarga.titulo'))}</h3>
          <p>${escapar(this.textoDescarga())}</p>
          ${fase === 'bajando' ? `<progress max="1" value="${hechos / total}"></progress>` : ''}
          ${boton ? `<button type="button" class="${fase === 'falta' ? 'principal' : ''}">${escapar(boton)}</button>` : ''}
        </section>`;
  }

  /** Su botón va aparte de los demás, que se apagan mientras uno de ellos trabaja. */
  escucharDescarga() {
    const { fase } = this.estado.descarga;
    this.dialogo.querySelector('.ajustes-descarga button')?.addEventListener('click', () => this.acciones[fase === 'bajando' ? 'onPararDescarga' : 'onDescargar']());
  }

  /** Lo que puede hacer el token de este dispositivo: leer y escribir, solo leer, o aún no se sabe. */
  textoToken() {
    const { cfg, estado } = this;
    return cfg.t(estado.escritura === true ? 'ajustes.token_escribe' : estado.escritura === false ? 'ajustes.token_solo_lee' : 'ajustes.token_sin_comprobar');
  }

  textoEstado() {
    const { cfg, estado } = this;
    if (estado.modo === 'github') {
      const fecha = estado.ultimaSincronizacion ? new Date(estado.ultimaSincronizacion).toLocaleString(cfg.idioma) : '—';
      return cfg.t('ajustes.estado_github', { repo: estado.repo, fecha });
    }
    if (estado.modo === 'local') return cfg.t('ajustes.estado_local');
    return cfg.t('ajustes.estado_ejemplo');
  }

  dibujar() {
    const { cfg, estado } = this;
    const conectado = estado.modo === 'github';
    const opciones = cfg.idiomas.map(i => `<option value="${escapar(i.codigo)}" ${i.codigo === cfg.idioma ? 'selected' : ''}>${escapar(i.nombre)}</option>`).join('');
    const avisos = estado.avisos.map(a => `<li>${escapar(a)}</li>`).join('');
    this.dialogo.innerHTML = `
      <form method="dialog" class="ajustes">
        <header class="ajustes-cabecera">
          <h2>${escapar(cfg.t('ajustes.titulo'))}</h2>
          <button type="submit" class="ajustes-cerrar" aria-label="${escapar(cfg.t('panel.cerrar'))}" title="${escapar(conTecla(cfg.t('panel.cerrar'), 'ajustes'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
        </header>

        ${this.dibujoDescarga()}

        <label class="ajustes-campo">${escapar(cfg.t('ajustes.idioma'))}
          <select name="idioma">${opciones}</select>
        </label>

        <label class="ajustes-campo">${escapar(cfg.t('ajustes.fronteras'))}
          <select name="fronteras">${['auto', 'colores', 'lineas', 'ocultas'].map(v =>
            `<option value="${v}" ${v === estado.fronteras ? 'selected' : ''}>${escapar(cfg.t(`ajustes.fronteras_${v}`))}</option>`).join('')}</select>
        </label>

        <label class="ajustes-campo">${escapar(cfg.t('ajustes.paisaje'))}
          <select name="paisaje">${['ninguno', 'biomas'].map(v =>
            `<option value="${v}" ${v === estado.paisaje ? 'selected' : ''}>${escapar(cfg.t(`ajustes.paisaje_${v}`))}</option>`).join('')}</select>
        </label>

        <label class="ajustes-casilla" ${estado.paisaje === 'biomas' ? '' : 'hidden'}>
          <input type="checkbox" name="texturas" ${estado.texturas ? 'checked' : ''}> ${escapar(cfg.t('ajustes.texturas'))}
        </label>
        <label class="ajustes-casilla">
          <input type="checkbox" name="relieve" ${estado.relieve ? 'checked' : ''}> ${escapar(cfg.t('ajustes.relieve'))}
        </label>
        <label class="ajustes-casilla" ${estado.densidad > 1 ? '' : 'hidden'}>
          <input type="checkbox" name="ahorro" ${estado.ahorro ? 'checked' : ''}> ${escapar(cfg.t('ajustes.ahorro'))}
        </label>

        <label class="ajustes-campo">${escapar(cfg.t('ajustes.aviso_formas'))}
          <select name="avisoFormas">${MODOS_AVISO.map(v =>
            `<option value="${v}" ${v === estado.avisoFormas ? 'selected' : ''}>${escapar(cfg.t(`ajustes.aviso_formas_${v}${estado.conRaton ? '' : '_dedo'}`))}</option>`).join('')}</select>
        </label>

        <p class="ajustes-casilla" ${estado.conRaton ? '' : 'hidden'}>
          <label><input type="checkbox" name="atajos" ${estado.atajos ? 'checked' : ''}> ${escapar(cfg.t('ajustes.atajos'))}</label>
          <button type="button" data-accion="lista-atajos" class="ajustes-enlace">${escapar(cfg.t('ajustes.atajos_lista'))}</button>
        </p>

        <fieldset class="ajustes-datos">
          <legend>${escapar(cfg.t('ajustes.datos'))}</legend>
          <p class="ajustes-estado">${escapar(this.textoEstado())}</p>
          ${conectado ? `<p class="ajustes-token"><span class="ajustes-token-texto">${escapar(this.textoToken())}</span>
            <button type="button" data-accion="comprobar-token" class="ajustes-enlace">${escapar(cfg.t('ajustes.token_comprobar'))}</button></p>` : ''}
          <div class="ajustes-conexion" ${estado.modo === 'local' ? 'hidden' : ''}>
            <label class="ajustes-campo">${escapar(cfg.t('ajustes.repositorio'))}
              <input name="repo" autocomplete="off" spellcheck="false" placeholder="usuario/mapa-historico-datos" value="${escapar(estado.repo || '')}">
            </label>
            <label class="ajustes-campo">${escapar(cfg.t('ajustes.token'))}
              <input name="token" type="password" autocomplete="off" spellcheck="false" placeholder="${escapar(conectado ? cfg.t('ajustes.token_guardado') : 'github_pat_…')}">
            </label>
            <p class="ajustes-ayuda">${escapar(cfg.t('ajustes.ayuda_token'))} <a href="${URL_NUEVO_TOKEN}" target="_blank" rel="noopener">${escapar(cfg.t('ajustes.crear_token'))}</a></p>
            <div class="ajustes-botones">
              <button type="button" data-accion="conectar" class="principal">${escapar(cfg.t('ajustes.conectar'))}</button>
              ${conectado ? `<button type="button" data-accion="sincronizar">${escapar(cfg.t('ajustes.sincronizar'))}</button>
              <button type="button" data-accion="desconectar">${escapar(cfg.t('ajustes.desconectar'))}</button>` : ''}
            </div>
          </div>
          <p class="ajustes-mensaje" role="status"></p>
        </fieldset>

        <fieldset class="ajustes-datos">
          <legend>${escapar(cfg.t('ajustes.a_mano'))}</legend>
          <p class="ajustes-ayuda">${escapar(cfg.t('ajustes.a_mano_ayuda'))}</p>
          <div class="ajustes-botones">
            ${estado.borradores?.some(b => !b.id) ? '' : `<button type="button" data-accion="editar" data-id="">${escapar(cfg.t('ajustes.a_mano_boton'))}</button>`}
            <button type="button" data-accion="paquete">${escapar(cfg.t('cambios.abrir_copia'))}</button>
          </div>
          ${estado.borradores?.length ? `
          <h3>${escapar(cfg.t('ajustes.a_medias'))}</h3>
          <ul class="ajustes-lista">${estado.borradores.map(b => `<li><span>${escapar(b.titulo || cfg.t('editor.nuevo'))}</span>
            <button type="button" data-accion="editar" data-id="${escapar(b.id)}">${escapar(cfg.t('panel.seguir'))}</button></li>`).join('')}</ul>` : ''}
          ${estado.cambios?.length ? `
          <h3>${escapar(cfg.t('cambios.titulo', { n: estado.cambios.length }))}</h3>
          <ul class="ajustes-lista ajustes-cambios">${estado.cambios.map(c => `<li><span>${escapar(c.titulo)} <small class="marca-${c.estado}">${escapar(cfg.t(`cambios.${c.estado}`))}</small></span>
            <button type="button" data-accion="cambio" data-id="${escapar(c.id)}">${escapar(cfg.t(c.estado === 'choque' ? 'choque.elegir' : 'cambios.ver'))}</button></li>`).join('')}</ul>
          <p class="ajustes-ayuda">${escapar(cfg.t(estado.puedeSubir === false ? (conectado ? 'cambios.ayuda_solo_lee' : 'cambios.ayuda_sin_github') : 'cambios.ayuda'))}</p>
          <div class="ajustes-botones">
            ${estado.puedeSubir === false || estado.cambios.every(c => c.estado === 'enviado') ? '' : `<button type="button" data-accion="subir-cambios" class="principal">${escapar(cfg.t('cambios.subir_todos'))}</button>`}
            <button type="button" data-accion="descargar-cambios">${escapar(cfg.t('cambios.copia'))}</button>
          </div>` : ''}
        </fieldset>

        <fieldset class="ajustes-datos">
          <legend>${escapar(cfg.t('ajustes.claude'))}</legend>
          <p class="ajustes-ayuda">${escapar(cfg.t('ajustes.indice_ayuda'))}</p>
          <div class="ajustes-botones">
            <button type="button" data-accion="indice">${escapar(cfg.t('ajustes.indice_boton'))}</button>
          </div>
          ${estado.porTraducir ? `<p class="ajustes-ayuda">${escapar(cfg.t('traducir.ayuda', { n: estado.porTraducir }))}</p>
          <div class="ajustes-botones"><button type="button" data-accion="por-traducir">${escapar(cfg.t('traducir.boton', { n: estado.porTraducir }))}</button></div>` : ''}
        </fieldset>

        <fieldset class="ajustes-datos ajustes-ocultos" ${estado.ocultos?.length ? '' : 'hidden'}>
          <legend>${escapar(cfg.t('ajustes.ocultos'))}</legend>
          <p class="ajustes-ayuda">${escapar(cfg.t('ajustes.ocultos_ayuda'))}</p>
          <ul class="ajustes-lista">${(estado.ocultos || []).map(o => `<li><span>${escapar(o.titulo)}</span>
            <button type="button" data-accion="mostrar" data-id="${escapar(o.id)}">${escapar(cfg.t('ajustes.mostrar'))}</button></li>`).join('')}</ul>
          ${estado.ocultos?.length > 1 ? `<div class="ajustes-botones"><button type="button" data-accion="mostrar-todos">${escapar(cfg.t('ajustes.mostrar_todos'))}</button></div>` : ''}
        </fieldset>

        <fieldset class="ajustes-datos">
          <legend>${escapar(cfg.t('ajustes.paquete'))}</legend>
          <p class="ajustes-ayuda">${escapar(cfg.t('ajustes.paquete_ayuda'))}</p>
          <div class="ajustes-botones">
            <button type="button" data-accion="paquete">${escapar(cfg.t('ajustes.paquete_boton'))}</button>
            <input type="file" name="paquete" accept=".zip,application/zip" hidden>
          </div>
          ${estado.paquetes?.length ? `
          <h3>${escapar(cfg.t('paquetes.titulo', { n: estado.paquetes.length }))}</h3>
          <ul class="ajustes-lista ajustes-paquetes">${estado.paquetes.map(p => `<li><span>${escapar(p.titulo)}${p.estado ? ` <small class="marca-${p.estado}">${escapar(cfg.t(`paquetes.${p.estado}`))}</small>` : ''}</span>
            ${p.estado || estado.puedeSubir === false ? '' : `<button type="button" data-accion="subir-paquete" data-id="${escapar(p.id)}">${escapar(cfg.t('paquetes.subir_corto'))}</button>`}
            <button type="button" data-accion="quitar-paquete" data-id="${escapar(p.id)}">${escapar(cfg.t('editor.quitar'))}</button></li>`).join('')}</ul>
          <p class="ajustes-ayuda">${escapar(cfg.t('paquetes.ayuda'))}</p>` : ''}
        </fieldset>

        <fieldset class="ajustes-datos">
          <legend>${escapar(cfg.t('ajustes.medir'))}</legend>
          <p class="ajustes-ayuda">${escapar(cfg.t('ajustes.medir_ayuda'))}</p>
          <div class="ajustes-botones">
            <button type="button" data-accion="medir">${escapar(cfg.t('ajustes.medir_boton'))}</button>
          </div>
        </fieldset>

        <details class="ajustes-avisos" ${avisos ? '' : 'hidden'}>
          <summary>${escapar(cfg.t('ajustes.avisos', { n: estado.avisos.length }))}</summary>
          <ul>${avisos}</ul>
        </details>

        <p class="ajustes-version">${escapar(cfg.t('ajustes.version', { v: estado.version }))}</p>
      </form>`;

    this.escucharDescarga();
    const form = this.dialogo.querySelector('form');
    form.idioma.addEventListener('change', () => this.acciones.onIdioma(form.idioma.value));
    form.fronteras.addEventListener('change', () => this.acciones.onFronteras?.(form.fronteras.value));
    form.paisaje.addEventListener('change', () => {
      form.texturas.closest('label').hidden = form.paisaje.value !== 'biomas'; // las texturas son de los biomas
      this.acciones.onPaisaje?.(form.paisaje.value);
    });
    form.texturas.addEventListener('change', () => this.acciones.onTexturas?.(form.texturas.checked));
    form.relieve.addEventListener('change', () => this.acciones.onRelieve?.(form.relieve.checked));
    form.ahorro.addEventListener('change', () => this.acciones.onAhorro?.(form.ahorro.checked));
    form.avisoFormas.addEventListener('change', () => this.acciones.onAvisoFormas?.(form.avisoFormas.value));
    form.atajos.addEventListener('change', () => this.acciones.onAtajos?.(form.atajos.checked));
    form.querySelectorAll('[data-accion]').forEach(boton => boton.addEventListener('click', () => this.ejecutar(boton.dataset.accion, form, boton)));
    form.paquete.addEventListener('change', () => {
      const archivo = form.paquete.files[0];
      if (!archivo) return;
      this.dialogo.close();
      this.acciones.onPaquete?.(archivo);
    });
  }

  mensaje(texto, error = false) {
    const p = this.dialogo.querySelector('.ajustes-mensaje');
    p.textContent = texto;
    p.classList.toggle('error', error);
  }

  async ejecutar(accion, form, boton) {
    const { cfg } = this;
    const botones = form.querySelectorAll('[data-accion]');
    botones.forEach(b => { b.disabled = true; });
    try {
      if (accion === 'conectar') {
        const repo = form.repo.value.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '');
        const token = form.token.value.trim();
        if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(cfg.t('ajustes.error_repo'));
        if (!token && this.estado.repo !== repo) throw new Error(cfg.t('ajustes.error_token_vacio'));
        this.mensaje(cfg.t('ajustes.conectando'));
        await this.acciones.onConectar(repo, token);
      } else if (accion === 'sincronizar') {
        this.mensaje(cfg.t('ajustes.sincronizando'));
        await this.acciones.onSincronizar();
      } else if (accion === 'desconectar') {
        await this.acciones.onDesconectar();
      } else if (accion === 'paquete') {
        form.paquete.click();
      } else if (accion === 'subir-paquete') {
        await this.acciones.onSubirPaquete?.(boton.dataset.id);
      } else if (accion === 'quitar-paquete') {
        await this.acciones.onQuitarPaquete?.(boton.dataset.id);
      } else if (accion === 'editar') {
        this.dialogo.close();
        this.acciones.onEditar?.(boton.dataset.id || null);
      } else if (accion === 'cambio') {
        this.acciones.onCambio?.(boton.dataset.id);
      } else if (accion === 'subir-cambios') {
        this.dialogo.close();
        this.acciones.onSubirCambios?.();
      } else if (accion === 'descargar-cambios') {
        await this.acciones.onDescargarCambios?.();
      } else if (accion === 'indice') {
        this.dialogo.close();
        this.acciones.onIndice?.();
      } else if (accion === 'por-traducir') {
        this.dialogo.close();
        this.acciones.onPorTraducir?.();
      } else if (accion === 'lista-atajos') {
        this.dialogo.close();
        this.acciones.onListaAtajos?.();
      } else if (accion === 'medir') {
        this.dialogo.close();
        this.acciones.onMedir?.();
      } else if (accion === 'comprobar-token') {
        this.mensaje(cfg.t('ajustes.token_comprobando'));
        const escribe = await this.acciones.onComprobarToken?.();
        this.mensaje(escribe === null ? cfg.t('ajustes.token_sin_respuesta') : '', escribe === null);
      } else if (accion === 'mostrar') {
        this.acciones.onMostrar?.([boton.dataset.id]);
      } else if (accion === 'mostrar-todos') {
        this.acciones.onMostrar?.(null);
      }
    } catch (error) {
      this.mensaje(error.message, true);
    } finally {
      botones.forEach(b => { b.disabled = false; });
    }
    boton.blur();
  }
}
