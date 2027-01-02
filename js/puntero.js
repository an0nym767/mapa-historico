/**
 * Lo que hace el mapa con el ratón y con el dedo: abrir elementos, enseñar
 * avisos y sacar el menú.
 *
 * Al pasar el ratón por un símbolo sale un aviso con lo que es; un clic, o
 * tocarlo, abre su panel. Las formas de un elemento (rutas, líneas y áreas)
 * ocupan mucho más, y su aviso puede estorbar: cuándo sale se elige en los
 * ajustes de cada dispositivo.
 *
 *            con ratón                            con el dedo
 *   pasar    el aviso, al pasar por encima;       el aviso, con un toque, con un
 *            un clic abre el panel                botón que abre el panel
 *   clic     el aviso, con un clic;               lo mismo, y dos toques seguidos
 *            un doble clic abre el panel          abren el panel
 *   quieto   el aviso, tras un rato con el        el aviso, manteniendo pulsado;
 *            ratón quieto; un clic abre el panel  un toque abre el panel
 *
 * Donde no hay ningún elemento, un clic dice qué hay: la geografía de
 * detalle, el bioma o que ahí ninguna fuente tiene un estado. Se busca
 * alrededor del punto, no solo en él, para que las líneas finas se puedan
 * pulsar.
 */

import { haySuelo } from './horizonte.js';

/** Cuándo sale el aviso de una forma. El primero es el de siempre. */
export const MODOS_AVISO = ['pasar', 'clic', 'quieto'];

const TEMBLOR = 4;                          // píxeles que se puede mover el ratón sin dejar de estar quieto
const SEGUNDO_TOQUE = { ms: 500, px: 30 };  // lo mismo que espera MapLibre para acercar el mapa con dos toques
const MISMO_DEDO = 15;                      // píxeles que se puede mover un dedo mientras se mantiene pulsado

export class Puntero {
  /**
   * @param {import('./mapa.js').Mapa} mapa
   * @param {number} espera  segundos con el ratón quieto hasta que sale el aviso (modo «quieto»)
   */
  constructor(mapa, espera) {
    this.mapa = mapa;
    this.espera = espera * 1000;
    this.conRaton = window.matchMedia('(hover: hover)').matches;
    this.modo = MODOS_AVISO[0];
    const { map } = mapa;
    map.on('click', evento => this.pulsar(evento));
    map.on('dblclick', evento => this.dobleClic(evento));
    map.on('contextmenu', evento => this.menu(evento));
    map.on('touchstart', () => { this.mantenido = null; });
    if (!this.conRaton) return;
    map.on('mousemove', evento => this.pasar(evento));
    map.on('mouseout', () => { if (!mapa.avisoFijo) mapa.quitarAviso(); });
  }

  setModo(modo) {
    this.modo = MODOS_AVISO.includes(modo) ? modo : MODOS_AVISO[0];
    this.mapa.quitarAviso();
  }

  pulsar(evento) {
    const { mapa, modo, conRaton } = this;
    const { point, lngLat } = evento;
    const suelo = haySuelo(mapa.map, point); // con el mapa muy inclinado, encima está el cielo
    if (mapa.eligiendo) { if (suelo) mapa.eligiendo(lngLat); return; }
    if (this.esDelMenu(point)) return;
    if (!suelo) { mapa.quitarAviso(); return; }
    if (modo === 'clic' && this.esSegundo(evento)) return;
    const objetivo = mapa.objetivoEn(point, conRaton ? 6 : 14);
    this.abierto = objetivo?.tipo === 'elemento' || objetivo?.tipo === 'cercanos';
    if (!objetivo) {
      mapa.quitarAviso();
      if (!mapa.mostrarGeografia(point, lngLat, conRaton ? 4 : 10)) mapa.mostrarLugar(lngLat);
    } else if (objetivo.tipo === 'cercanos') {
      mapa.acercarCercanos(objetivo);
      return;
    } else if (objetivo.tipo === 'forma' && (modo === 'clic' || (modo === 'pasar' && !conRaton))) {
      mapa.mostrarAviso(objetivo, lngLat, { abrir: () => this.abrir(objetivo) });
    } else {
      // El panel ya dice lo que decía el aviso, menos el nombre de la forma, si está a la vista.
      if (objetivo.tipo === 'elemento' || modo === 'quieto') mapa.quitarAviso();
      this.pulsado = point; // el ratón se queda donde está, y el aviso no sale hasta que se mueva
      mapa.onSeleccion(objetivo.elemento);
      return;
    }
    if (modo === 'clic' && !conRaton) this.esperarOtroToque(point);
  }

  abrir(objetivo) {
    this.mapa.quitarAviso();
    this.mapa.onSeleccion(objetivo.elemento);
  }

  // ── Modo «clic»: un clic, el aviso; dos, lo que hace el botón del aviso ──

  /** Si es el segundo clic de un doble clic (lo atiende dobleClic) o el segundo toque seguido, que ya pulsa el botón. */
  esSegundo({ point, originalEvent }) {
    if (this.conRaton) return originalEvent?.detail > 1;
    const { toque } = this;
    this.toque = null;
    if (!toque || performance.now() - toque.cuando > SEGUNDO_TOQUE.ms || point.dist(toque.punto) > SEGUNDO_TOQUE.px) return false;
    const boton = this.mapa.botonAbrir;
    boton?.click();
    return Boolean(boton);
  }

  dobleClic(evento) {
    if (this.modo !== 'clic' || this.mapa.eligiendo) return;
    const boton = this.mapa.botonAbrir;
    if (!boton && !this.abierto) return; // aquí no hay nada que abrir: acerca el mapa, como siempre
    evento.preventDefault();
    boton?.click();
  }

  /** MapLibre se queda con dos toques seguidos para acercar el mapa: tras tocar algo que se puede abrir, un momento sin eso. */
  esperarOtroToque(punto) {
    const { doubleClickZoom } = this.mapa.map;
    if (!this.mapa.botonAbrir || !doubleClickZoom.isEnabled()) return;
    this.toque = { cuando: performance.now(), punto };
    doubleClickZoom.disable();
    setTimeout(() => doubleClickZoom.enable(), SEGUNDO_TOQUE.ms);
  }

  // ── El ratón, al pasar ──

  pasar({ point, lngLat }) {
    const { mapa, modo } = this;
    if (mapa.eligiendo) return;
    const objetivo = haySuelo(mapa.map, point) ? mapa.objetivoEn(point, 4) : null;
    mapa.map.getCanvas().style.cursor = objetivo ? 'pointer' : '';
    if (mapa.avisoFijo) return; // salió con un clic y tiene botones: se queda hasta el siguiente
    if (objetivo?.tipo === 'forma' && modo === 'quieto') { this.esperar(point); return; }
    if (!objetivo || (objetivo.tipo === 'forma' && modo === 'clic')) { mapa.quitarAviso(); return; }
    this.parar();
    // Sobre un símbolo (o su distintivo), el aviso se queda junto a él; sobre una forma, sigue al ratón.
    mapa.mostrarAviso(objetivo, objetivo.coordenadas || lngLat);
  }

  // ── Modo «quieto»: el aviso, cuando el ratón lleva un rato parado encima ──

  esperar(punto) {
    if ([this.parado, this.pulsado].some(p => p && punto.dist(p) <= TEMBLOR)) return;
    this.pulsado = null;
    this.mapa.quitarAviso(); // y con él, la espera de antes
    this.parado = punto;
    this.reloj = setTimeout(() => this.mostrarParado(), this.espera);
  }

  mostrarParado() {
    const { mapa, parado } = this;
    if (mapa.map.isMoving()) { this.reloj = setTimeout(() => this.mostrarParado(), this.espera); return; }
    const objetivo = mapa.objetivoEn(parado, 4); // puede haber cambiado, si se ha acercado el mapa sin mover el ratón
    if (objetivo?.tipo === 'forma') mapa.mostrarAviso(objetivo, mapa.map.unproject(parado));
  }

  /** Lo llama también quitarAviso() del mapa: sin aviso, tampoco hay ninguno esperando. */
  parar() {
    clearTimeout(this.reloj);
    this.parado = null;
  }

  // ── El menú ──

  /** Botón derecho, o mantener pulsado en una pantalla táctil (MapLibre lo convierte en el mismo evento). */
  menu({ point, lngLat, originalEvent }) {
    const { mapa } = this;
    if (mapa.eligiendo || !haySuelo(mapa.map, point)) return;
    const menu = mapa.menuEn?.(lngLat);
    if (!menu) return;
    originalEvent?.preventDefault();
    this.mantenido = this.conRaton ? null : point;
    // Con el dedo no se puede estar «quieto encima»: el aviso de la forma sale al mantenerla pulsada, sobre el menú.
    const objetivo = !this.conRaton && this.modo === 'quieto' ? mapa.objetivoEn(point, 14) : null;
    const aviso = objetivo?.tipo === 'forma' ? mapa.contenidoAviso(objetivo, { abrir: () => this.abrir(objetivo) }) : null;
    mapa.mostrarMenu(lngLat, aviso ? [aviso, menu] : [menu]);
  }

  /** Si un clic es el del dedo que ha sacado el menú, al levantarse (algunos navegadores lo mandan): lo cerraría. */
  esDelMenu(punto) {
    const { mantenido } = this;
    this.mantenido = null;
    return Boolean(mantenido) && punto.dist(mantenido) <= MISMO_DEDO;
  }
}
