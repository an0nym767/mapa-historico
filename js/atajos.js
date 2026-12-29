/**
 * Los atajos de teclado.
 *
 * Cada uno es una fila de ATAJOS: sus teclas, qué acción hace (las pasa app.js)
 * y en qué grupo de la lista sale. Para añadir otro basta con una fila más, su
 * acción y su texto («atajos.<id>», en config/interfaz.csv): la lista que se
 * abre con «?» se hace sola.
 *
 * Son teclas sueltas, como mucho con Mayúsculas: las que llevan Ctrl o Alt son
 * casi todas del navegador o del sistema. No hacen nada mientras se escribe, con
 * un diálogo abierto o mientras se dibuja una forma, que tiene las suyas
 * (dibujo.js). Se pueden apagar en los ajustes, porque a quien maneja el
 * ordenador por voz se le disparan al hablar (criterio 2.1.4 de las WCAG).
 */

const CLAVE = 'mapa-historico.atajos'; // 'no', si se han apagado en este dispositivo
const FLECHAS = { '←': 'ArrowLeft', '→': 'ArrowRight', '↑': 'ArrowUp', '↓': 'ArrowDown' };
/** Con Mayúsculas, la coma y el punto son otro signo, que cambia de un teclado a otro: entonces cuenta en qué tecla están. */
const SITIOS = { ',': 'Comma', '.': 'Period' };

/**
 * - teclas: «S», «⇧Z» (con Mayúsculas) o «⇧?,», que vale con ellas y sin ellas.
 * - hacer(acciones, cuál de sus teclas, si van Mayúsculas).
 * - repite: si sigue mientras se mantiene pulsada.
 * - suelto: solo si no tiene el foco nada que ya la use (el mapa y la regla tienen su + y su −).
 * - fuera: la atiende otro; aquí solo está para la lista. Con `ver`, cómo se escribe en ella (una clave de interfaz.csv).
 */
const ATAJOS = [
  { id: 'buscar', grupo: 'mapa', teclas: ['S'], hacer: a => a.buscar() },
  { id: 'mover', grupo: 'mapa', teclas: ['←', '→', '↑', '↓'], fuera: true },
  { id: 'zoom', grupo: 'mapa', teclas: ['+', '-'], repite: true, suelto: true, hacer: (a, i) => a.zoom(i ? -1 : 1) },
  { id: 'inclinar', grupo: 'mapa', teclas: [], ver: 'atajos.raton', fuera: true },
  { id: 'fronteras', grupo: 'mapa', teclas: ['P'], hacer: a => a.fronteras() },
  { id: 'biomas', grupo: 'mapa', teclas: ['V'], hacer: a => a.biomas() },
  { id: 'relieve', grupo: 'mapa', teclas: ['R'], hacer: a => a.relieve() },
  { id: 'tiempo', grupo: 'tiempo', teclas: ['⇧?,', '⇧?.'], repite: true, hacer: (a, i, mayus) => a.tiempo((i ? 1 : -1) * (mayus ? 10 : 1)) },
  { id: 'linea', grupo: 'tiempo', teclas: ['T'], hacer: a => a.linea() },
  { id: 'recorrido', grupo: 'panel', teclas: ['Z', '⇧Z'], hacer: (a, i) => a.recorrido(i ? 1 : -1) },
  { id: 'paginas', grupo: 'panel', teclas: ['⇧←', '⇧→'], hacer: (a, i) => a.pagina(i ? 1 : -1) },
  { id: 'leer', grupo: 'panel', teclas: ['⇧↑', '⇧↓'], repite: true, hacer: (a, i) => a.leer(i ? 1 : -1) },
  { id: 'completo', grupo: 'panel', teclas: ['F'], hacer: a => a.completo() },
  { id: 'cerrar', grupo: 'panel', teclas: ['Esc'], fuera: true },
  { id: 'ajustes', grupo: 'app', teclas: ['X'], hacer: a => a.ajustes() },
  { id: 'lista', grupo: 'app', teclas: ['?'], hacer: a => a.lista() },
];
const GRUPOS = ['mapa', 'tiempo', 'panel', 'app'];

const escapar = texto => String(texto).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Una tecla de la tabla: {tecla (la de KeyboardEvent.key, en minúsculas), mayus: true, false o null (da igual)}. */
function leerTecla(texto) {
  const [, prefijo, tecla] = /^(⇧\??)?(.+)$/u.exec(texto);
  return { tecla: FLECHAS[tecla] || tecla.toLowerCase(), mayus: prefijo === '⇧?' || !/^[a-z←→↑↓]$/i.test(tecla) ? null : prefijo === '⇧' };
}

const LEIDOS = ATAJOS.map(atajo => ({ ...atajo, leidas: atajo.teclas.map(leerTecla) }));

/** Si están encendidos en este dispositivo (lo normal). */
export function encendidos() {
  try { return localStorage.getItem(CLAVE) !== 'no'; } catch { return true; }
}

export function encender(si) {
  try { if (si) localStorage.removeItem(CLAVE); else localStorage.setItem(CLAVE, 'no'); } catch { /* sin almacenamiento: dura hasta recargar */ }
}

/** El nombre de un botón con su tecla detrás («Ajustes (X)»), si los atajos valen aquí: con un ratón y encendidos. `cual`: de las suyas, si hace cosas distintas con cada una. */
export function conTecla(texto, id, cual = 0) {
  const atajo = ATAJOS.find(a => a.id === id);
  return atajo && encendidos() && window.matchMedia('(any-hover: hover)').matches ? `${texto} (${atajo.teclas[cual].replace('-', '−')})` : texto;
}

/** Si en lo que tiene el foco se escribe (o, un desplegable, elige con el teclado). */
const seEscribe = destino => Boolean(destino?.closest?.('textarea, select, [contenteditable], input:not([type="checkbox"], [type="radio"], [type="button"])'));

export class Atajos {
  /**
   * @param {object} acciones  las que usa la tabla de arriba, menos `lista`
   * @param {HTMLDialogElement} dialogo  donde sale la lista
   * @param {() => object} cfg  la configuración, para los textos
   * @param {() => boolean} libre  si ahora valen (no, mientras se dibuja o se elige un sitio del mapa)
   */
  constructor(acciones, dialogo, cfg, libre) {
    Object.assign(this, { acciones: { ...acciones, lista: () => this.verLista() }, dialogo, cfg, libre });
    document.addEventListener('keydown', e => this.teclear(e));
    dialogo.addEventListener('click', e => { if (e.target === dialogo) dialogo.close(); }); // clic fuera
  }

  teclear(e) {
    if (e.defaultPrevented || e.isComposing || !e.key || e.ctrlKey || e.metaKey || e.altKey || !encendidos() || seEscribe(e.target)) return;
    const abierto = document.querySelector('dialog[open]');
    if (abierto) {
      if (abierto === this.dialogo && e.key === '?') { e.preventDefault(); abierto.close(); } // la misma tecla la cierra
      return;
    }
    if (!this.libre()) return;
    const pulsada = e.key.length === 1 ? e.key.toLowerCase() : e.key, enElMapa = e.target.closest?.('.maplibregl-map, .desl-regla');
    for (const atajo of LEIDOS) {
      if (atajo.fuera || (atajo.suelto && enElMapa) || (e.repeat && !atajo.repite)) continue;
      const cual = atajo.leidas.findIndex(({ tecla, mayus }) => (pulsada === tecla || (e.shiftKey && e.code === SITIOS[tecla])) && (mayus === null || mayus === e.shiftKey));
      if (cual < 0) continue;
      e.preventDefault();
      atajo.hacer(this.acciones, cual, e.shiftKey);
      return;
    }
  }

  /** La lista de atajos, por grupos. */
  verLista() {
    const cfg = this.cfg();
    const boton = texto => `<kbd>${escapar(texto === '-' ? '−' : texto)}</kbd>`, mayus = `${boton(cfg.t('atajos.mayus'))}+`;
    // Si todas las de una fila van con Mayúsculas, se dice una vez: «Mayús+← →».
    const teclasDe = lista => {
      const conMayus = lista.map(t => /^⇧[^?]/u.test(t)), suyas = lista.map(t => boton(t.replace(/^⇧\??(?=.)/u, '')));
      return conMayus.length && conMayus.every(Boolean) ? mayus + suyas.join(' ') : suyas.map((t, i) => (conMayus[i] ? mayus + t : t)).join(' ');
    };
    const fila = ({ id, teclas, ver }) => `<tr><td>${ver ? escapar(cfg.t(ver)) : teclasDe(teclas)}</td><td>${escapar(cfg.t(`atajos.${id}`))}</td></tr>`;
    this.dialogo.innerHTML = `
      <form method="dialog" class="ajustes atajos">
        <header class="ajustes-cabecera">
          <h2>${escapar(cfg.t('atajos.titulo'))}</h2>
          <button type="submit" class="ajustes-cerrar" aria-label="${escapar(cfg.t('panel.cerrar'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
        </header>
        <table>${GRUPOS.map(grupo => `<tbody><tr><th colspan="2">${escapar(cfg.t(`atajos.grupo.${grupo}`))}</th></tr>${ATAJOS.filter(a => a.grupo === grupo).map(fila).join('')}</tbody>`).join('')}</table>
        <p class="ajustes-ayuda">${escapar(cfg.t('atajos.nota'))}</p>
      </form>`;
    this.dialogo.showModal();
  }
}
