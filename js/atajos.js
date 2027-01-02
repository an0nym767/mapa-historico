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
 *
 * Valen tenga lo que tenga el foco: también las flechas, que mueven el mapa
 * aunque lo último que se pulsó sea el panel o el deslizador. Por eso son de aquí
 * y no de MapLibre, que solo las oye con el foco en el mapa; las suyas se quedan
 * para cuando estas se apagan (Mapa.dejarTeclas). Solo la regla del deslizador se
 * queda las flechas, el + y el −, y solo si se llega a ella con el tabulador.
 */

const CLAVE = 'mapa-historico.atajos'; // 'no', si se han apagado en este dispositivo
const FLECHAS = { '←': 'ArrowLeft', '→': 'ArrowRight', '↑': 'ArrowUp', '↓': 'ArrowDown' };
/** Con Mayúsculas, la coma y el punto son otro signo, que cambia de un teclado a otro: entonces cuenta en qué tecla están. */
const SITIOS = { ',': 'Comma', '.': 'Period' };

/**
 * - teclas: «S», «⇧Z» (con Mayúsculas) o «⇧?,», que vale con ellas y sin ellas.
 * - tambien: otras que hacen lo mismo, en el mismo orden, y que no salen en la lista.
 * - hacer(acciones, cuál de sus teclas, el KeyboardEvent).
 * - repite: si sigue mientras se mantiene pulsada.
 * - siempre: también mientras se dibuja o se elige un sitio en el mapa.
 * - dialogo: el que abre (su id); con él abierto, la misma tecla lo cierra.
 * - fuera: la atiende otro; aquí solo está para la lista.
 */
const ATAJOS = [
  { id: 'buscar', grupo: 'mapa', teclas: ['S'], hacer: a => a.buscar() },
  { id: 'mover', grupo: 'mapa', teclas: ['←', '→', '↑', '↓'], repite: true, siempre: true, hacer: (a, i) => a.mover(i) },
  { id: 'zoom', grupo: 'mapa', teclas: ['+', '-'], repite: true, siempre: true, hacer: (a, i) => a.zoom(i ? -1 : 1) },
  { id: 'inclinar', grupo: 'mapa', teclas: ['⇧+', '⇧-'], repite: true, hacer: (a, i, e) => a.inclinar((i ? -1 : 1) * (e.repeat ? 2 : 10)) }, // mantenida, poco a poco
  { id: 'fronteras', grupo: 'mapa', teclas: ['P'], hacer: a => a.fronteras() },
  { id: 'biomas', grupo: 'mapa', teclas: ['V'], hacer: a => a.biomas() },
  { id: 'leyenda', grupo: 'mapa', teclas: ['B'], hacer: a => a.leyenda() },
  { id: 'relieve', grupo: 'mapa', teclas: ['R'], hacer: a => a.relieve() },
  { id: 'tiempo', grupo: 'tiempo', teclas: ['⇧?,', '⇧?.'], repite: true, hacer: (a, i, e) => a.tiempo((i ? 1 : -1) * (e.shiftKey ? 10 : 1)) },
  { id: 'linea', grupo: 'tiempo', teclas: ['T'], hacer: a => a.linea() },
  // La Y, igual que la Z: en un teclado alemán con el sistema en español (o al revés), la tecla en la que pone Z da una Y.
  { id: 'recorrido', grupo: 'panel', teclas: ['Z', '⇧Z'], tambien: ['Y', '⇧Y'], hacer: (a, i) => a.recorrido(i ? 1 : -1) },
  { id: 'paginas', grupo: 'panel', teclas: ['⇧←', '⇧→'], hacer: (a, i) => a.pagina(i ? 1 : -1) },
  { id: 'leer', grupo: 'panel', teclas: ['⇧↑', '⇧↓'], repite: true, hacer: (a, i) => a.leer(i ? 1 : -1) },
  { id: 'completo', grupo: 'panel', teclas: ['F'], hacer: a => a.completo() },
  { id: 'cerrar', grupo: 'panel', teclas: ['Esc'], fuera: true },
  { id: 'ajustes', grupo: 'app', teclas: ['X'], dialogo: 'ajustes', hacer: a => a.ajustes() },
  { id: 'lista', grupo: 'app', teclas: ['?'], dialogo: 'atajos', hacer: a => a.lista() },
];
const GRUPOS = ['mapa', 'tiempo', 'panel', 'app'];

const escapar = texto => String(texto).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Una tecla de la tabla: {tecla (la de KeyboardEvent.key, en minúsculas), mayus: true, false o null (da igual)}. */
function leerTecla(texto) {
  const [, prefijo, tecla] = /^(⇧\??)?(.+)$/u.exec(texto);
  return { tecla: FLECHAS[tecla] || tecla.toLowerCase(), mayus: prefijo === '⇧?' || !/^[a-z←→↑↓+-]$/i.test(tecla) ? null : prefijo === '⇧' };
}

/**
 * La tecla pulsada, de la misma forma. Del + y el − cuenta la tecla y no el signo que sale: en un teclado alemán o español,
 * Mayúsculas y + dan «*», y Mayúsculas y −, «_». En uno inglés el + ya lleva las Mayúsculas: ahí es solo un +, como el de la
 * tecla «=» sola.
 */
function leerPulsada({ key, code, shiftKey }) {
  if (key === '+' || key === '-') return { tecla: key, mayus: shiftKey && code.startsWith('Numpad') };
  if (shiftKey && key === '_') return { tecla: '-', mayus: true };
  if (shiftKey && key === '*' && code.startsWith('Bracket')) return { tecla: '+', mayus: true };
  if (!shiftKey && key === '=' && code === 'Equal') return { tecla: '+', mayus: false };
  return { tecla: key.length === 1 ? key.toLowerCase() : key, mayus: shiftKey };
}

const LEIDOS = ATAJOS.map(atajo => ({ ...atajo, leidas: [...atajo.teclas, ...atajo.tambien || []].map(leerTecla) }));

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
const seEscribe = destino => Boolean(destino?.closest?.('textarea, select, [contenteditable], input:not([type="checkbox"], [type="radio"], [type="button"], [type="file"])'));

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
    if (e.defaultPrevented || e.isComposing || !e.key || e.ctrlKey || e.metaKey || e.altKey || !encendidos()) return;
    const abierto = [...document.querySelectorAll('dialog[open]')].at(-1); // el de encima, si hay varios
    // En los ajustes, el foco se queda en el desplegable que se acaba de usar, y no por eso se está escribiendo.
    if (seEscribe(e.target) && !(abierto && e.target.matches('select'))) return;
    const pulsada = leerPulsada(e), libre = this.libre();
    for (const atajo of LEIDOS) {
      if (atajo.fuera || (e.repeat && !atajo.repite) || (abierto ? atajo.dialogo !== abierto.id : !libre && !atajo.siempre)) continue;
      const cual = atajo.leidas.findIndex(({ tecla, mayus }) => (pulsada.tecla === tecla || (e.shiftKey && e.code === SITIOS[tecla])) && (mayus === null || mayus === pulsada.mayus));
      if (cual < 0) continue;
      e.preventDefault();
      if (abierto) abierto.close(); // la misma tecla que lo abre lo cierra
      else atajo.hacer(this.acciones, cual % atajo.teclas.length, e);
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
    const fila = ({ id, teclas }) => `<tr><td>${teclasDe(teclas)}</td><td>${escapar(cfg.t(`atajos.${id}`))}</td></tr>`;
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
