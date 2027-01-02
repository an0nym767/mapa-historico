/**
 * Dibujar una forma de un elemento en el mapa: una mancha, un área, una línea o
 * una ruta. El editor (editor-formas.js) se aparta mientras tanto y recibe al
 * final la forma como ha quedado.
 *
 * Un área se pinta y se borra con un pincel, se rodea con un contorno (a mano
 * alzada o punto a punto), se copia de un estado del mapa político o se le
 * mueven los puntos. Una línea se traza a mano alzada o punto a punto, puede
 * seguir el curso de un río y también se le mueven los puntos; si es una ruta,
 * a cada uno se le puede poner la fecha en que se pasa por él.
 *
 * Con el ratón se dibuja con el botón izquierdo, y el mapa se mueve con el
 * derecho, con el del medio o con la barra espaciadora; en una pantalla
 * táctil, se dibuja con un dedo y se mueve con dos. La rueda y el pellizco
 * acercan, como siempre. Un canvas encima del mapa recibe el ratón y los dedos:
 * lo que es para dibujar no pasa de él, y lo demás sigue hasta MapLibre.
 *
 * Cada paso es un estado entero que no se cambia: deshacer es volver al
 * anterior. Las cuentas están en trazos.js; lo que se ve, en dibujo-lienzo.js
 * (el borde y los puntos) y dibujo-capas.js (el color); los botones, en
 * dibujo-barra.js.
 */

import { hiloDeAguas } from './aguas.js';
import { BarraDibujo } from './dibujo-barra.js';
import { CapasDibujo } from './dibujo-capas.js';
import { Vista, medioCerca, pintarEscena, puntoCerca } from './dibujo-lienzo.js';
import { normalizarFecha } from './editor-datos.js';
import { formatearRango, leerFecha, partesDeDecimal } from './fechas.js';
import { momentosDeRuta, problemaDeRuta } from './formas.js';
import { elegir } from './pregunta.js';
import { Plano, aligerar, contornoDe, deTiras, desenredar, empalmar, enLinea, enSuVuelta, meterPunto, moverPunto, pintar, quitarPunto, simplificar, tirasDe, unir } from './trazos.js';

/** Las herramientas, con su tecla. Con las de `traza`, arrastrar dibuja; con las demás, mueve el mapa, y lo que cuenta es dónde se toca. */
const DE_AREA = [{ id: 'pincel', tecla: 'b', traza: true }, { id: 'goma', tecla: 'e', traza: true }, { id: 'contorno', tecla: 'l', traza: true }, { id: 'estado', tecla: 'c' }, { id: 'puntos', tecla: 'p' }, { id: 'mover', tecla: 'h' }];
const DE_LINEA = [{ id: 'trazar', tecla: 'b', traza: true }, { id: 'rio', tecla: 'r' }, { id: 'puntos', tecla: 'p' }, { id: 'mover', tecla: 'h' }];

const GROSOR = { min: 4, max: 90 };        // px: el radio del pincel
const MAX_PASOS = 200;                     // los que se pueden deshacer
const FIRME = { px: 12, ms: 250 };         // desde cuándo un trazo va en serio, y otro dedo no lo cambia por mover el mapa
/** Hasta cuántos píxeles un toque es un toque, y a cuántos se da con un punto, con el medio de un lado y con una línea o un río. */
const TINO = { raton: { toque: 5, punto: 10, medio: 9, linea: 12, rio: 20 }, dedo: { toque: 11, punto: 24, medio: 18, linea: 24, rio: 32 } };
/** El detalle con que se copia un estado: medio píxel de este zoom (unos 150 m) o, si es enorme, el que lo deje en estos puntos. */
const COPIA = { zoom: 8, px: 0.5, puntos: 3000 };

/** Lo que se difumina el borde de un área nueva: unos doce píxeles de donde se empieza a dibujar, en uno de estos km. */
const DIFUMINADO = { px: 12, km: [30, 20, 15, 10, 7, 5, 3, 2, 1] };

let grosor = 22; // el del pincel: se recuerda de una forma a otra
const distancia = ([ax, ay], [bx, by]) => Math.hypot(ax - bx, ay - by);

export class Dibujo {
  /**
   * @param {Mapa} p.mapa
   * @param cfg  la configuración
   * @param {'area'|'linea'|'ruta'} p.clase
   * @param {string} p.elemento      su id: sus otras formas se apartan del mapa mientras tanto
   * @param {string} p.titulo        cómo se llama lo que se dibuja
   * @param {object|null} p.geometria  como está ahora (GeoJSON), o null si es nueva
   * @param {string[]|null} p.tiempos  en una ruta, la fecha de cada punto ('' los que no tienen)
   * @param {string[]} p.sustituye     las formas del mapa político a las que ya sustituye
   * @param {string} p.color, p.km, p.mar   cómo se pinta (ver CapasDibujo); sin `km` (null), lo difuminada que esté depende
   *   de lo cerca que se empiece a dibujar
   * @param {{geometria, color, desde, hasta}[]} p.otras  las otras formas del elemento, con sus años (decimales)
   * @param {string[]} p.extremos      en una ruta, las fechas del principio y del final si no se dice otra cosa
   * @param {(resultado) => void} p.alPaso  cada vez que cambia algo, para guardarlo
   */
  constructor({ mapa, cfg, clase, elemento, titulo, geometria, tiempos, sustituye, color, km, mar, otras, extremos, alPaso }) {
    Object.assign(this, { mapa, map: mapa.map, cfg, clase, elemento, color, otras, extremos, alPaso });
    this.esArea = clase === 'area';
    this.herramientas = this.esArea ? DE_AREA : DE_LINEA;
    // Lo que ya está dibujado y tiene pocos puntos (un plano, una ruta) se suele retocar por ellos.
    this.herramienta = !geometria ? this.herramientas[0].id : this.esArea && km > 0 ? 'pincel' : 'puntos';
    this.pasos = [this.esArea ? { geometria, abierto: null, sustituye: sustituye || [], copia: null } : { tiras: tirasDe(geometria, clase === 'ruta' ? tiempos : null) }];
    this.k = 0;               // en cuál se está
    this.tactil = !window.matchMedia('(hover: hover)').matches;
    this.gesto = null;        // lo que se está haciendo con el ratón o el dedo
    this.para = null;         // para quién es lo que se está pulsando: 'dibujo' o 'mapa'
    this.raton = null;        // dónde está (con el dedo, en ningún sitio)
    this.encima = null;       // el punto de debajo
    this.elegido = null;      // el punto elegido: {k: la tira, i}
    this.punta = 'fin';       // por qué extremo sigue la línea
    this.rastros = [];        // lo ya pintado que aún no está en el mapa
    this.aviso = '';
    this.km = km;
    this.capas = new CapasDibujo(this.map, { color, km, mar });
    this.barra = new BarraDibujo(cfg, { titulo, herramientas: this.herramientas, grosor: { ...GROSOR, valor: grosor }, alPulsar: (accion, valor) => this.pulsar(accion, valor) });
  }

  get estado() { return this.pasos[this.k]; }

  /** La forma como tiras de puntos (también un área). */
  get tiras() {
    const { estado } = this;
    return (estado.tiras ??= tirasDe(estado.geometria));
  }

  get tino() { return TINO[this.tactil ? 'dedo' : 'raton']; }

  // ── Abrir y cerrar ──

  /** Se pone encima del mapa y espera: devuelve lo dibujado ({geometria, tiempos, sustituye, km}), o null si se cancela. */
  abrir() {
    this.mapa.empezarDibujo(this, this.elemento);
    this.lienzo = Object.assign(document.createElement('canvas'), { className: 'dibujo-lienzo' });
    this.map.getCanvasContainer().append(this.lienzo);
    document.body.append(this.barra.nodo);
    document.body.classList.add('dibujando');
    this.escuchar();
    this.alCambiarAnio(this.mapa.anio);
    this.cambiado(false);
    this.map.getCanvas().focus({ preventScroll: true }); // las flechas y + y − siguen moviendo el mapa, también con los atajos de la app apagados
    return new Promise(resolver => { this.resolver = resolver; });
  }

  escuchar() {
    const { lienzo, map } = this;
    this.quitar = new AbortController();
    const { signal } = this.quitar, oir = (donde, tipos, f, opciones = {}) => tipos.split(' ').forEach(tipo => donde.addEventListener(tipo, f, { signal, ...opciones }));
    oir(lienzo, 'pointerdown', e => this.alBajar(e));
    oir(lienzo, 'pointermove', e => this.alMover(e));
    oir(lienzo, 'pointerup', e => this.alSubir(e));
    oir(lienzo, 'pointercancel', e => { if (e.pointerId === this.gesto?.id) this.dejarGesto(); });
    oir(lienzo, 'pointerleave', () => { this.raton = this.encima = null; this.repintar(); });
    // MapLibre escucha el ratón y los dedos en el elemento de debajo: solo le llega lo que no es para dibujar.
    oir(lienzo, 'mousedown', e => { if (this.para === 'dibujo' || this.conDedo) e.stopPropagation(); });
    oir(lienzo, 'touchstart touchmove touchend touchcancel', e => {
      if (this.para === 'dibujo') { e.stopPropagation(); if (e.cancelable) e.preventDefault(); }
      if (/end|cancel/.test(e.type) && !e.touches.length) this.para = null;
    }, { passive: false });
    oir(lienzo, 'wheel', e => { if (this.gesto && this.para === 'dibujo') { e.stopPropagation(); e.preventDefault(); } }, { passive: false });
    // Lo que abriría paneles, avisos o menús de la app; el doble clic solo acerca con la mano.
    oir(lienzo, 'click mousemove mouseover mouseout', e => e.stopPropagation());
    oir(lienzo, 'contextmenu', e => { e.stopPropagation(); e.preventDefault(); });
    oir(lienzo, 'dblclick', e => { if (this.herramienta !== 'mover') e.stopPropagation(); });
    oir(window, 'keydown', e => this.alTeclear(e), { capture: true });
    const soltarEspacio = () => { if (this.espacio) { this.espacio = false; this.ponerCursor(); } };
    oir(window, 'keyup', e => { if (e.key === ' ') soltarEspacio(); }, { capture: true });
    oir(window, 'blur', soltarEspacio);
    // El canvas de encima se pinta en el mismo fotograma en que el mapa se mueve.
    const alPintar = () => { if (this.vista?.clave !== this.vistaDeAhora().clave) this.pintarLienzo(); };
    const alParar = () => { if (this.rastros.length && this.capas.alDia && !this.gesto) { this.rastros = []; this.repintar(); } };
    map.on('render', alPintar);
    map.on('idle', alParar);
    signal.addEventListener('abort', () => { map.off('render', alPintar); map.off('idle', alParar); });
  }

  cerrar(resultado) {
    this.quitar.abort();
    this.cerrado = true;
    this.lienzo.remove();
    this.barra.nodo.remove();
    this.capas.quitar();
    document.body.classList.remove('dibujando');
    this.mapa.acabarDibujo();
    this.resolver(resultado);
  }

  /** La forma como está ahora, con las longitudes en la vuelta del mundo de siempre. */
  resultado() {
    const { estado } = this;
    if (this.esArea) return { geometria: enSuVuelta(estado.geometria), tiempos: null, sustituye: estado.sustituye, km: this.km };
    const { geometria, tiempos } = deTiras(estado.tiras, this.clase === 'ruta');
    return { geometria: enSuVuelta(geometria), tiempos, sustituye: null };
  }

  listo() {
    if (this.estado.abierto?.length > 2) this.cerrarContorno();
    const resultado = this.resultado();
    if (!resultado.geometria) return;
    if (this.esArea && this.k) resultado.geometria = desenredar(resultado.geometria, this.vistaDeAhora().plano());
    this.cerrar(resultado);
  }

  async cancelar() {
    if (this.k) {
      const seguro = await elegir({
        titulo: this.cfg.t('dibujo.descartar_titulo'), texto: this.cfg.t('dibujo.descartar_texto'),
        opciones: [{ id: 'descartar', texto: this.cfg.t('dibujo.descartar'), peligro: true }], cancelar: this.cfg.t('dibujo.seguir'),
      });
      if (!seguro || this.cerrado) return;
    }
    this.cerrar(null);
  }

  // ── Los pasos ──

  /** Un paso más. Con `junto`, los seguidos de la misma clase (ir escribiendo una fecha) son uno solo. */
  hacer(estado, junto = '') {
    const seguido = junto && junto === this.junto && this.k;
    this.pasos = [...this.pasos.slice(0, seguido ? this.k : this.k + 1), estado].slice(-MAX_PASOS);
    this.k = this.pasos.length - 1;
    this.junto = junto;
    this.aviso = '';
    this.cambiado();
  }

  irAlPaso(k) {
    if (k < 0 || k >= this.pasos.length || this.gesto) return;
    this.k = k;
    this.junto = '';
    this.aviso = '';
    this.rastros = [];
    this.cambiado();
  }

  /** Lo que hay que hacer cuando la forma es otra. */
  cambiado(guardar = true) {
    if (this.elegido && !this.tiras[this.elegido.k]?.puntos[this.elegido.i]) this.elegido = null;
    this.encima = null;
    if (this.esArea) {
      if (this.km === null && this.estado.geometria) this.km = this.capas.km = this.difuminado();
      this.capas.poner(this.estado.geometria);
    }
    this.refrescar();
    this.repintar();
    if (guardar) this.alPaso?.(this.resultado());
  }

  /** Cuántos km se difumina un área que se empieza a dibujar a este zoom: de muy cerca (el plano de un edificio), nada. */
  difuminado() {
    const km = DIFUMINADO.px * 40075 * Math.cos(this.map.getCenter().lat * Math.PI / 180) / (512 * 2 ** this.map.getZoom());
    return DIFUMINADO.km.find(n => n <= km * 1.2) || 0;
  }

  // ── El ratón y los dedos ──

  /** Dónde ha sido, en píxeles del mapa. */
  donde(e) {
    const { left, top } = this.lienzo.getBoundingClientRect();
    return [e.clientX - left, e.clientY - top];
  }

  /** Un sitio de la pantalla como punto nuevo de la forma: [lon, lat], con los decimales justos. */
  enMapa(p) { return this.vista.plano().aMapa(this.vista.aPlano(p)); }

  alBajar(e) {
    const p = this.donde(e), lapiz = e.pointerType === 'pen';
    if (this.gesto?.lapiz && !lapiz) return; // la mano, apoyada en la pantalla mientras se dibuja con un lápiz
    if (lapiz) this.dejarGesto();
    this.conDedo = e.pointerType === 'touch';
    this.tactil = this.conDedo;
    if (this.gesto || (this.conDedo && this.para)) {
      // Otro dedo: si el primero acaba de posarse, los dos son para mover el mapa.
      if (this.conDedo && !this.gesto?.firme) { this.gesto = null; this.para = 'mapa'; this.repintar(); }
      return;
    }
    if (this.esperando) { this.para = 'mapa'; return; } // se está buscando un río o un estado
    if (e.pointerType === 'mouse' && e.button) {
      // Con otro botón, el mapa se mueve; MapLibre solo lo hace con el izquierdo.
      this.empezar(e, { tipo: 'mapa', antes: p });
      return;
    }
    if (this.herramienta === 'mover' || this.espacio) { this.para = 'mapa'; return; }
    this.map.stop();
    this.vista = this.vistaDeAhora();
    const { traza } = this.herramientas.find(h => h.id === this.herramienta);
    if (this.herramienta === 'puntos') this.empezar(e, this.cogerPunto(p) || { tipo: 'toque' });
    else if (this.herramienta === 'pincel' || this.herramienta === 'goma') this.empezar(e, { tipo: 'pincel', puntos: [p], borrar: this.herramienta === 'goma' });
    else this.empezar(e, { tipo: traza ? 'mano' : 'toque', puntos: [p] });
  }

  empezar(e, gesto) {
    this.gesto = { ...gesto, id: e.pointerId, lapiz: e.pointerType === 'pen', inicio: this.donde(e), hora: performance.now(), recorrido: 0, firme: false };
    // Con una herramienta de tocar, arrastrar es cosa del mapa: también lo recibe él.
    this.para = gesto.tipo === 'toque' ? 'mapa' : 'dibujo';
    try { this.lienzo.setPointerCapture(e.pointerId); } catch { /* ya no está */ }
    this.raton = this.conDedo ? null : this.gesto.inicio;
    this.repintar();
  }

  alMover(e) {
    const p = this.donde(e), { gesto } = this;
    if (e.pointerType !== 'touch') this.raton = p;
    if (!gesto) {
      if (e.pointerType !== 'touch') this.mirarDebajo(p);
      return;
    }
    if (e.pointerId !== gesto.id) return;
    gesto.recorrido = Math.max(gesto.recorrido, distancia(p, gesto.inicio));
    gesto.firme ||= gesto.recorrido > FIRME.px && performance.now() - gesto.hora > FIRME.ms;
    if (gesto.tipo === 'mapa') {
      this.map.panBy([gesto.antes[0] - p[0], gesto.antes[1] - p[1]], { animate: false });
      gesto.antes = p;
    } else if (gesto.tipo === 'pincel' || gesto.tipo === 'mano') {
      // Entre un fotograma y otro, el navegador guarda los sitios por los que ha pasado.
      const todos = e.getCoalescedEvents?.() || [];
      gesto.puntos.push(...(todos.length ? todos : [e]).map(x => this.donde(x)));
    } else if (gesto.tipo === 'punto' && gesto.recorrido > 3) {
      gesto.tiras = moverPunto(gesto.antes, gesto.k, gesto.i, this.enMapa([p[0] + gesto.desfase[0], p[1] + gesto.desfase[1]]));
      gesto.movido = true;
    }
    this.repintar();
  }

  alSubir(e) {
    const { gesto } = this;
    if (!this.conDedo) this.para = null; // con el dedo, cuando se levanta el último (touchend)
    if (!gesto || e.pointerId !== gesto.id) return;
    this.gesto = null;
    const p = this.donde(e), toque = gesto.recorrido <= this.tino.toque;
    try {
      if (gesto.tipo === 'pincel') this.darPincelada(gesto);
      else if (gesto.tipo === 'mano') { if (toque) this.tocar(p); else this.darTrazo(gesto); } else if (gesto.tipo === 'punto') this.dejarPunto(gesto);
      else if (gesto.tipo === 'toque' && toque) this.tocar(p);
    } catch (error) {
      // La biblioteca de polígonos se atasca en algún caso raro: se queda como estaba, y se dice.
      console.warn('Dibujo', error);
      this.avisar('dibujo.no_ha_podido');
    }
    this.repintar();
  }

  /** Lo que se estaba haciendo no cuenta. */
  dejarGesto() {
    this.gesto = null;
    if (!this.conDedo) this.para = null;
    this.repintar();
  }

  /** Lo que hay debajo del ratón, para señalarlo antes de pulsar. */
  mirarDebajo(p) {
    const vista = this.vistaDeAhora(), { tino } = this;
    this.encima = null;
    this.cerraria = this.herramienta === 'contorno' && this.tocaCerrar(vista, p);
    if (this.herramienta === 'puntos') {
      this.encima = puntoCerca(this.tiras, vista, p, tino.punto);
      const medio = !this.encima && medioCerca(this.tiras, vista, p, tino.medio);
      if (medio) this.encima = { ...medio, medio: true };
    }
    this.ponerCursor();
    this.repintar();
  }

  ponerCursor() {
    const mano = this.herramienta === 'mover' || this.espacio;
    this.lienzo.style.cursor = mano ? 'grab' : this.encima || this.cerraria ? 'pointer' : this.herramienta === 'puntos' ? '' : 'crosshair';
  }

  // ── Áreas ──

  darPincelada({ puntos, borrar }) {
    const { vista } = this, { geometria } = this.estado;
    const nueva = pintar(geometria, puntos.map(p => vista.aPlano(p)), grosor, vista.plano(), borrar);
    if (nueva === geometria) return; // donde ya estaba pintado, o la goma donde no había nada
    // Hasta que el mapa enseñe el color nuevo, se queda el trazo.
    this.rastros.push({ puntos: puntos.map(p => vista.aMapa(p)), radio: grosor, zoom: vista.zoom, borrar });
    this.hacer({ ...this.estado, geometria: nueva, tiras: null });
  }

  /** Un contorno punto a punto se cierra al tocar el primero, o el último otra vez (un doble clic). */
  tocaCerrar(vista, p) {
    const { abierto } = this.estado, { tino } = this, a = q => distancia(vista.aPantalla(q), p);
    return abierto?.length > 2 && (a(abierto[0]) <= tino.punto || a(abierto[abierto.length - 1]) <= tino.toque);
  }

  /** Cierra el contorno que se lleva a medias, o uno hecho de una vez (`puntos`, [lon, lat]), y lo añade al área. */
  cerrarContorno(puntos = this.estado.abierto) {
    const plano = this.vistaDeAhora().plano(), nuevo = puntos?.length > 2 ? contornoDe(puntos, plano) : null;
    if (!nuevo) { if (this.estado.abierto) this.hacer({ ...this.estado, abierto: null }); return; }
    this.hacer({ ...this.estado, geometria: unir(this.estado.geometria, nuevo, plano), abierto: null, tiras: null });
  }

  /** El estado del mapa político que se ve en un punto, a la forma. */
  async copiarEstado(p) {
    const { cliente, anio } = this.mapa;
    const estado = await this.esperar(cliente?.estadoEn(this.vista.aMapa(p), anio), 'dibujo.buscando_estado');
    if (this.cerrado || estado === undefined) return;
    if (!estado) { this.avisar(cliente ? 'dibujo.sin_estado' : 'dibujo.sin_fronteras'); return; }
    const plano = new Plano(this.vista.centro, COPIA.zoom), cuantos = g => tirasDe(g).reduce((n, t) => n + t.puntos.length, 0);
    let suya = null;
    for (let { px } = COPIA; !suya || cuantos(suya) > COPIA.puntos; px *= 2) suya = aligerar(estado.geometria, plano, px);
    const patrones = estado.patron.split('|'), yaEstaban = this.estado.sustituye;
    this.hacer({
      ...this.estado, geometria: unir(this.estado.geometria, suya, plano), tiras: null,
      sustituye: [...new Set([...yaEstaban, ...patrones])], copia: { nombre: this.cfg.campo(estado.nombres, 'nombre') || patrones[0], patrones, antes: yaEstaban },
    });
  }

  sustituir(si) {
    const { copia, sustituye } = this.estado;
    this.hacer({ ...this.estado, sustituye: si ? [...new Set([...sustituye, ...copia.patrones])] : sustituye.filter(x => copia.antes.includes(x) || !copia.patrones.includes(x)) });
  }

  // ── Líneas y rutas ──

  /** Las tiras nuevas de una línea, con las fechas de una ruta en su sitio. */
  hacerLinea(tiras) {
    this.hacer({ tiras: this.clase === 'ruta' ? tiras.map((t, k) => ({ ...t, puntos: this.conFechas(this.tiras[k]?.puntos || [], t.puntos) })) : tiras });
  }

  /**
   * Una ruta necesita la fecha de su primer punto y del último. Si no se dice
   * otra cosa son las de su elemento; y al alargarla por un extremo que tenía
   * esa, la fecha pasa al extremo nuevo.
   */
  conFechas(antes, puntos) {
    const [inicio, fin] = this.extremos, ultimo = puntos.length - 1;
    return puntos.map((p, i) => {
      let fecha = p[2] || '';
      if (p === antes[0] && i && fecha === inicio) fecha = '';
      if (p === antes[antes.length - 1] && i < ultimo && fecha === fin) fecha = '';
      if (!fecha) fecha = i === 0 ? inicio : i === ultimo ? fin : '';
      return fecha === p[2] ? p : [p[0], p[1], fecha];
    });
  }

  /** El extremo por el que sigue la línea: {k, i}, o null si aún no hay nada. */
  get extremo() {
    const k = this.tiras.length - 1, puntos = this.tiras[k]?.puntos;
    return puntos?.length ? { k, i: this.punta === 'fin' ? puntos.length - 1 : 0 } : null;
  }

  /** Añade puntos ([lon, lat]) a la línea por el extremo por el que sigue. */
  alargar(nuevos) {
    const { extremo, tiras } = this, conHueco = this.clase === 'ruta' ? nuevos.map(([lon, lat]) => [lon, lat, '']) : nuevos;
    if (!extremo) { this.hacerLinea([{ puntos: conHueco, cerrada: false }]); return; }
    this.hacerLinea(tiras.map((t, k) => (k !== extremo.k ? t : { ...t, puntos: this.punta === 'fin' ? [...t.puntos, ...conHueco] : [...conHueco.reverse(), ...t.puntos] })));
  }

  /** Un trazo a mano alzada: en una línea, la alarga o cambia un trozo (ver empalmar); en un área, es un contorno. */
  darTrazo({ puntos }) {
    const { vista } = this, plano = vista.plano(), trazo = puntos.map(p => vista.aPlano(p));
    if (this.esArea) {
      const suyos = simplificar(trazo, 1).map(q => plano.aMapa(q)), { abierto } = this.estado;
      if (!abierto) this.cerrarContorno(suyos);
      else if (distancia(vista.aPantalla(abierto[0]), puntos[puntos.length - 1]) <= this.tino.punto) this.cerrarContorno([...abierto, ...suyos.slice(0, -1)]);
      else this.hacer({ ...this.estado, abierto: [...abierto, ...suyos] });
      return;
    }
    // De varias tiras, la que está más cerca de donde empieza.
    const lejos = this.tiras.map(t => enLinea(t.puntos.map(p => plano.aPlano(p)), trazo[0]).d), k = Math.max(0, lejos.indexOf(Math.min(...lejos)));
    const antes = this.tiras[k]?.puntos || [], conHueco = p => (this.clase === 'ruta' && p.length < 3 ? [p[0], p[1], ''] : p);
    const nuevos = empalmar(antes, trazo, plano, this.tino.linea).map(conHueco);
    if (antes.length && nuevos[nuevos.length - 1] !== antes[antes.length - 1]) this.punta = 'fin';
    else if (antes.length && nuevos[0] !== antes[0]) this.punta = 'inicio';
    this.hacerLinea(antes.length ? this.tiras.map((t, i) => (i === k ? { ...t, puntos: nuevos } : t)) : [{ puntos: nuevos, cerrada: false }]);
  }

  /** De donde acaba la línea hasta un punto, por el río; si no los une ninguno, en línea recta. */
  async seguirRio(p) {
    const { vista, extremo } = this, hasta = this.enMapa(p), desde = extremo && this.tiras[extremo.k].puntos[extremo.i].slice(0, 2);
    const { rios } = this.mapa.rios.capas || {};
    if (!rios) { this.avisar('dibujo.sin_rios'); return; }
    const pedido = { hacer: 'curso', anio: this.mapa.anio, rios, zoom: vista.zoom, radio: this.tino.rio, a: desde || hasta, b: hasta, solo: !desde };
    const respuesta = await this.esperar(hiloDeAguas().encolar(pedido), 'dibujo.buscando_rio');
    if (this.cerrado || respuesta === undefined) return;
    const { puntos } = respuesta;
    if (!desde) {
      if (puntos) this.alargar([puntos[0]]); else this.avisar('dibujo.sin_rio_cerca');
      return;
    }
    // El río empieza en su cauce, que puede no ser justo donde acababa la línea.
    this.alargar(puntos ? puntos.slice(distancia(vista.aPantalla(puntos[0]), vista.aPantalla(desde)) < 2 ? 1 : 0) : [hasta]);
    if (!puntos) this.avisar('dibujo.sin_rio');
  }

  // ── Los puntos ──

  /** Si debajo hay un punto (o el medio de un lado, que pasa a serlo), se elige, y se mueve mientras no se suelte. */
  cogerPunto(p) {
    const { vista, tiras, tino } = this, punto = puntoCerca(tiras, vista, p, tino.punto), medio = !punto && medioCerca(tiras, vista, p, tino.medio);
    if (!punto && !medio) return null;
    let [antes, { k, i }] = [tiras, punto || medio];
    if (medio) {
      const nuevo = this.enMapa(p);
      antes = meterPunto(tiras, k, i, this.clase === 'ruta' ? [...nuevo, ''] : nuevo);
      i++;
    }
    this.elegido = { k, i };
    this.encima = null;
    this.refrescar();
    const suyo = vista.aPantalla(antes[k].puntos[i]);
    return { tipo: 'punto', k, i, antes, tiras: antes, nuevo: Boolean(medio), desfase: [suyo[0] - p[0], suyo[1] - p[1]] };
  }

  dejarPunto({ k, i, tiras, nuevo, movido }) {
    if (nuevo || movido) this.ponerTiras(tiras, tiras[k].puntos[i]); // si no, solo se ha elegido
  }

  /** La forma con otras tiras. `donde`: el punto que sigue elegido, que en un área desenredada puede tener otro número. */
  ponerTiras(tiras, donde = null) {
    if (!this.esArea) { this.hacerLinea(tiras); return; }
    const { geometria } = deTiras(tiras), limpia = geometria && desenredar(geometria, this.vista.plano());
    this.hacer({ ...this.estado, geometria: limpia, tiras: limpia === geometria && geometria ? tiras : null });
    if (donde && limpia !== geometria) { this.elegido = puntoCerca(this.tiras, this.vista, this.vista.aPantalla(donde), 3); this.refrescar(); }
  }

  quitarElegido() {
    const { elegido } = this;
    if (!elegido) return;
    this.vista = this.vistaDeAhora();
    this.elegido = null;
    const tiras = quitarPunto(this.tiras, elegido.k, elegido.i);
    this.ponerTiras(this.esArea ? tiras : tiras.filter(t => t.puntos.length));
  }

  // ── Tocar ──

  tocar(p) {
    const { herramienta, estado } = this;
    if (herramienta === 'estado') this.copiarEstado(p);
    else if (herramienta === 'puntos') { this.elegido = null; this.refrescar(); } else if (herramienta === 'contorno') {
      if (this.tocaCerrar(this.vista, p)) this.cerrarContorno();
      else this.hacer({ ...estado, abierto: [...(estado.abierto || []), this.enMapa(p)] });
    } else if (this.elegirPunta(p)) this.repintar(); // el otro extremo de la línea: desde ahora sigue por él
    else if (herramienta === 'rio') this.seguirRio(p);
    else this.alargar([this.enMapa(p)]);
  }

  /** Si en ese sitio está uno de los extremos de la línea, es por el que sigue desde ahora. */
  elegirPunta(p) {
    const { extremo } = this, puntos = extremo && this.tiras[extremo.k].puntos;
    if (!puntos || puntos.length < 2) return false;
    const [primera, ultima] = [puntos[0], puntos[puntos.length - 1]].map(q => distancia(this.vista.aPantalla(q), p));
    if (Math.min(primera, ultima) > this.tino.punto) return false;
    this.punta = primera < ultima ? 'inicio' : 'fin';
    return true;
  }

  /** Espera a algo que hace otro hilo (y mientras, lo dice). Devuelve undefined si falla. */
  async esperar(promesa, clave) {
    this.esperando = true;
    this.avisar(clave, false);
    try {
      return (await promesa) ?? null;
    } catch (error) {
      console.warn('Dibujo', error);
      if (!this.cerrado) this.avisar('dibujo.no_ha_podido');
      return undefined;
    } finally {
      this.esperando = false;
      if (this.cfg.t(clave) === this.aviso?.texto) { this.aviso = ''; if (!this.cerrado) this.refrescar(); }
    }
  }

  // ── La barra y el teclado ──

  pulsar(accion, valor) {
    const acciones = {
      listo: () => this.listo(), cancelar: () => this.cancelar(), deshacer: () => this.irAlPaso(this.k - 1), rehacer: () => this.irAlPaso(this.k + 1),
      herramienta: () => this.elegirHerramienta(valor), grosor: () => this.ponerGrosor(valor), 'quitar-punto': () => this.quitarElegido(),
      'cerrar-contorno': () => this.cerrarContorno(), fecha: () => this.fechar(valor), sustituir: () => this.sustituir(valor),
    };
    acciones[accion]?.();
    if (!['fecha', 'grosor', 'sustituir'].includes(accion) && !this.cerrado && !document.querySelector('dialog[open]')) this.map.getCanvas().focus({ preventScroll: true });
  }

  elegirHerramienta(id) {
    this.herramienta = id;
    this.elegido = this.encima = null;
    this.aviso = '';
    this.refrescar();
    this.repintar();
  }

  ponerGrosor(px) {
    grosor = Math.round(Math.min(GROSOR.max, Math.max(GROSOR.min, px)));
    // Se enseña en medio del mapa mientras se cambia.
    this.muestra = true;
    clearTimeout(this.finMuestra);
    this.finMuestra = setTimeout(() => { this.muestra = false; if (!this.cerrado) this.repintar(); }, 900);
    this.refrescar();
    this.repintar();
  }

  /** La fecha del punto elegido de una ruta ('' para que la app la calcule). */
  fechar(texto) {
    const { elegido, tiras } = this, fecha = normalizarFecha(texto);
    if (!elegido) return;
    const { k, i } = elegido;
    this.hacer({ tiras: tiras.map((t, n) => (n === k ? { ...t, puntos: t.puntos.map((p, j) => (j === i ? [p[0], p[1], fecha] : p)) } : t)) }, `fecha|${k}|${i}`);
  }

  alTeclear(e) {
    if (!e.key || document.querySelector('dialog[open]') || e.target.closest?.('input[type="text"], textarea, select')) return;
    const mando = e.ctrlKey || e.metaKey, tecla = e.key.toLowerCase();
    const acciones = [
      [mando && !e.altKey && tecla === 'z', () => this.irAlPaso(this.k + (e.shiftKey ? 1 : -1))],
      [mando && !e.altKey && tecla === 'y', () => this.irAlPaso(this.k + 1)],
      ['[,'.includes(tecla) && this.conPincel, () => this.ponerGrosor(grosor * 0.85 - 1)], // en un teclado alemán, los corchetes van con AltGr
      ['].'.includes(tecla) && this.conPincel, () => this.ponerGrosor(grosor * 1.15 + 1)],
      [mando || e.altKey, null],
      [tecla === 'escape', () => this.soltar()],
      [tecla === 'enter' && this.estado.abierto, () => this.cerrarContorno()],
      [(tecla === 'delete' || tecla === 'backspace') && this.elegido, () => this.quitarElegido()],
      [tecla === ' ', () => { this.espacio = true; this.ponerCursor(); }],
      [this.herramientas.some(h => h.tecla === tecla), () => this.elegirHerramienta(this.herramientas.find(h => h.tecla === tecla).id)],
    ];
    const [, accion] = acciones.find(([vale]) => vale) || [];
    if (!accion) return;
    e.preventDefault();
    e.stopPropagation();
    accion();
  }

  /** Esc: suelta lo que se tenga entre manos (un trazo, un contorno a medias, el punto elegido). */
  soltar() {
    if (this.gesto) this.dejarGesto();
    else if (this.estado.abierto) this.hacer({ ...this.estado, abierto: null });
    else if (this.elegido) { this.elegido = null; this.refrescar(); this.repintar(); }
  }

  get conPincel() { return this.herramienta === 'pincel' || this.herramienta === 'goma'; }

  /** Algo que decir en la línea de ayuda hasta el paso siguiente. */
  avisar(clave, mal = true) {
    this.aviso = { texto: this.cfg.t(clave), mal };
    this.refrescar();
  }

  fechaComoTexto(fecha) {
    try { return formatearRango(leerFecha(fecha), null, this.cfg); } catch { return fecha; }
  }

  /** Lo que se dice del punto elegido: cuál es y, en una ruta, su fecha o la que calcula la app. */
  delPunto() {
    const { elegido, cfg } = this;
    if (!elegido) return null;
    const { puntos } = this.tiras[elegido.k], texto = cfg.t('dibujo.punto_n', { n: elegido.i + 1, total: puntos.length });
    if (this.clase !== 'ruta') return { texto, conFecha: false, nota: '' };
    const tiempos = puntos.map(p => p[2] || ''), problema = problemaDeRuta(tiempos), fecha = tiempos[elegido.i];
    if (problema) return { texto, conFecha: true, fecha, mal: problema.punto === elegido.i, nota: cfg.t(`dibujo.fecha_${problema.motivo}`, { n: problema.punto + 1 }) };
    if (fecha || puntos.length < 2) return { texto, conFecha: true, fecha, nota: '' };
    // La calculada, con el mes solo si las dos fechas de los lados están cerca.
    const momentos = momentosDeRuta(puntos, tiempos), conFecha = momentos.filter((_, i) => tiempos[i]), aqui = momentos[elegido.i];
    const [antes, despues] = [conFecha.findLast(m => m <= aqui), conFecha.find(m => m >= aqui)], { anio, mes } = partesDeDecimal(aqui);
    const calculada = { anio, mes: despues - antes < 5 ? mes : null, dia: null, precision: '', aprox: false };
    return { texto, conFecha: true, fecha, nota: cfg.t('dibujo.fecha_calculada', { fecha: formatearRango(calculada, null, cfg) }) };
  }

  refrescar() {
    const { cfg, estado } = this, punto = this.herramienta === 'puntos' ? this.delPunto() : null;
    const ayuda = this.aviso?.texto || punto?.nota || [cfg.t(`dibujo.ayuda_${this.herramienta}`), this.herramienta === 'mover' ? '' : cfg.t(this.tactil ? 'dibujo.mover_dedo' : 'dibujo.mover_raton')].filter(Boolean).join(' ');
    this.barra.poner({
      herramienta: this.herramienta, grosor: this.conPincel ? grosor : null, punto, contorno: Boolean(estado.abierto), ayuda, aviso: this.aviso?.mal || punto?.mal,
      copia: estado.copia && this.herramienta === 'estado' ? { texto: cfg.t('dibujo.sustituir', { nombre: cfg.comillas(estado.copia.nombre) }), marcada: estado.copia.patrones.every(x => estado.sustituye.includes(x)) } : null,
      atras: this.k > 0, adelante: this.k < this.pasos.length - 1, listo: Boolean(this.resultado().geometria || estado.abierto?.length > 2),
    });
    this.ponerCursor();
  }

  // ── Pintar ──

  vistaDeAhora() {
    if (this.centroDe !== this.estado) {
      // El centro de la forma: en qué vuelta del mundo se mira (ver Vista).
      let [x0, x1] = [Infinity, -Infinity];
      for (const { puntos } of this.tiras) for (const [x] of puntos) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
      this.centroDe = this.estado;
      this.lon = x0 <= x1 ? (x0 + x1) / 2 : this.estado.abierto?.[0][0] ?? null;
    }
    return new Vista(this.map, this.lon);
  }

  repintar() {
    if (this.porPintar || this.cerrado) return;
    this.porPintar = requestAnimationFrame(() => { this.porPintar = 0; if (!this.cerrado) this.pintarLienzo(); });
  }

  pintarLienzo() {
    const { lienzo, gesto, estado } = this, vista = (this.vista = this.vistaDeAhora()), densidad = window.devicePixelRatio || 1;
    const [ancho, alto] = [vista.ancho, vista.alto].map(n => Math.round(n * densidad));
    if (lienzo.width !== ancho || lienzo.height !== alto) Object.assign(lienzo, { width: ancho, height: alto });
    const ctx = lienzo.getContext('2d');
    ctx.setTransform(densidad, 0, 0, densidad, 0, 0);
    const enPantalla = ({ puntos, radio, zoom, borrar }) => ({ puntos: puntos.map(p => vista.aPantalla(p)), radio: radio * 2 ** (vista.zoom - zoom), borrar });
    const donde = this.muestra ? [vista.ancho / 2, vista.alto / 2] : this.raton;
    pintarEscena(ctx, vista, {
      clase: this.clase, tiras: gesto?.tiras || this.tiras, color: this.color, fechaComoTexto: fecha => this.fechaComoTexto(fecha),
      trazos: [...this.rastros.map(enPantalla), ...(gesto?.tipo === 'pincel' ? [{ puntos: gesto.puntos, radio: grosor, borrar: gesto.borrar }] : [])],
      mano: gesto?.tipo === 'mano' && gesto.recorrido > this.tino.toque ? gesto.puntos : null,
      abierto: estado.abierto, raton: this.herramienta === 'contorno' && !gesto ? this.raton : null,
      conPuntos: this.herramienta === 'puntos', elegido: this.elegido, encima: this.encima,
      punta: !this.esArea && (this.herramienta === 'trazar' || this.herramienta === 'rio') ? this.extremo : null,
      pincel: this.conPincel && donde && gesto?.tipo !== 'mapa' ? { donde, radio: grosor, borrar: this.herramienta === 'goma' } : null, grueso: this.tactil ? 1.4 : 1,
    });
  }

  /** El deslizador se ha movido (lo avisa el mapa): se ven las otras formas de ese año. */
  alCambiarAnio(anio) {
    const suyas = this.otras.filter(f => f.desde <= anio && anio < f.hasta), clave = suyas.map(f => this.otras.indexOf(f)).join();
    if (clave === this.otrasPuestas) return;
    this.otrasPuestas = clave;
    this.capas.ponerOtras(suyas);
  }
}
