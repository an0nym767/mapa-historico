/**
 * Lo que se ve encima del mapa mientras se dibuja una forma (dibujo.js): el
 * borde del área o la línea, sus puntos, el trazo que se está haciendo y el
 * círculo del pincel. Va en un canvas propio, encima del de MapLibre, y se
 * pinta en el mismo fotograma: todo sigue al ratón o al dedo sin esperar a
 * nadie. El color de dentro de un área no va aquí: lo pone el mapa debajo del
 * mar, como se verá después (dibujo-capas.js).
 *
 * Mientras se dibuja, el mapa es plano y tiene el norte arriba (ver
 * Mapa.empezarDibujo): pasar de grados a píxeles es una cuenta sencilla (Vista),
 * que se puede hacer con miles de puntos en cada fotograma.
 */

import { latDe, lonDe, mercX, mercY } from './rejilla.js';
import { Plano } from './trazos.js';

const MUNDO = 512; // lo que mide el mundo en el zoom 0, en píxeles
/** Un lado más largo que esto (px) lleva un punto en medio, para partirlo. */
const LADO_CON_MEDIO = 40;
/** Dos puntos más cerca que esto (px) no se pintan los dos: al acercarse, sí. */
const PUNTOS_JUNTOS = 7;

const TINTA = '#2f251b', ACENTO = '#b5402a', PAPEL = '#fffdf7', HALO = 'rgba(255, 253, 247, 0.85)';

/** La vista del mapa en un momento: de grados a píxeles de la pantalla, y al revés. */
export class Vista {
  /**
   * @param map  el mapa de MapLibre
   * @param {number|null} lon  la longitud del centro de la forma: se mira en la vuelta del mundo que queda más cerca
   */
  constructor(map, lon = null) {
    const { lng, lat } = map.getCenter(), lienzo = map.getCanvas(), medio = map.project([lng, lat]);
    this.zoom = map.getZoom();
    [this.ancho, this.alto] = [lienzo.clientWidth, lienzo.clientHeight];
    this.centro = [lng - 360 * Math.round((lng - (lon ?? 0)) / 360), lat];
    this.escala = MUNDO * 2 ** this.zoom;
    [this.ox, this.oy] = [medio.x, medio.y];
    [this.mx, this.my] = [mercX(this.centro[0]), mercY(lat)];
    this.clave = [lng, lat, this.zoom, this.ancho, this.alto].join('|');
  }

  aPantalla([lon, lat]) { return [(mercX(lon) - this.mx) * this.escala + this.ox, (mercY(lat) - this.my) * this.escala + this.oy]; }
  aMapa([x, y]) { return [lonDe((x - this.ox) / this.escala + this.mx), latDe((y - this.oy) / this.escala + this.my)]; }

  /** El plano de las cuentas (trazos.js): el de la pantalla, con el origen en su centro. */
  plano() { return new Plano(this.centro, this.zoom); }
  aPlano([x, y]) { return [x - this.ox, y - this.oy]; }
}

// ── Qué hay debajo del ratón ────────────────────────────────────────────────

const dista = ([ax, ay], [bx, by]) => Math.hypot(ax - bx, ay - by);
/** Los lados de una tira: cada uno, el punto del que sale y los dos extremos. */
const ladosDe = ({ puntos, cerrada }) => puntos.slice(0, cerrada && puntos.length > 2 ? undefined : -1).map((p, i) => [i, p, puntos[(i + 1) % puntos.length]]);

function masCerca(sitios, donde, radio) {
  let mejor = null, d = radio;
  for (const { k, i, p } of sitios) {
    const lejos = dista(p, donde);
    if (lejos <= d) { d = lejos; mejor = { k, i }; }
  }
  return mejor;
}

/** El punto de unas tiras (tirasDe, en trazos.js) más cercano a un sitio de la pantalla: {k: la tira, i: el punto}, o null si no hay ninguno a `radio` píxeles. */
export const puntoCerca = (tiras, vista, donde, radio) => masCerca(tiras.flatMap((t, k) => t.puntos.map((p, i) => ({ k, i, p: vista.aPantalla(p) }))), donde, radio);

/** Los puntos de en medio de los lados largos: {k, i: el punto del que sale el lado, p}. */
function mediosDe(tiras, vista) {
  return tiras.flatMap((t, k) => ladosDe(t).flatMap(([i, a, b]) => {
    const [p, q] = [vista.aPantalla(a), vista.aPantalla(b)];
    return dista(p, q) >= LADO_CON_MEDIO ? [{ k, i, p: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] }] : [];
  }));
}
export const medioCerca = (tiras, vista, donde, radio) => masCerca(mediosDe(tiras, vista), donde, radio);

// ── Pintar ──────────────────────────────────────────────────────────────────

/** El camino de una tira, sin los puntos que en la pantalla caen casi en el mismo sitio. */
function caminoDe(ctx, puntos, cerrada, vista) {
  let [px, py] = [Infinity, Infinity];
  puntos.forEach((p, i) => {
    const [x, y] = vista.aPantalla(p);
    if (i && i < puntos.length - 1 && Math.abs(x - px) + Math.abs(y - py) < 0.8) return;
    ctx[i ? 'lineTo' : 'moveTo'](x, y);
    [px, py] = [x, y];
  });
  if (cerrada) ctx.closePath();
}

/** Una línea con un halo claro debajo, para que se vea sobre cualquier fondo. */
function conHalo(ctx, camino, { color, ancho, rayas = [] }) {
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.beginPath();
  camino();
  ctx.setLineDash([]);
  Object.assign(ctx, { strokeStyle: HALO, lineWidth: ancho + 2.5 });
  ctx.stroke();
  ctx.setLineDash(rayas);
  Object.assign(ctx, { strokeStyle: color, lineWidth: ancho });
  ctx.stroke();
  ctx.setLineDash([]);
}

function circulo(ctx, [x, y], radio, relleno, borde, ancho = 1.5) {
  ctx.beginPath();
  ctx.arc(x, y, radio, 0, 2 * Math.PI);
  if (relleno) { ctx.fillStyle = relleno; ctx.fill(); }
  if (borde) { Object.assign(ctx, { strokeStyle: borde, lineWidth: ancho }); ctx.stroke(); }
}

/** El trazo de un pincel (o una goma), por donde va pasando. */
function pintarTrazo(ctx, { puntos, radio, borrar }, color) {
  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  Object.assign(ctx, { globalAlpha: borrar ? 0.55 : 0.4, strokeStyle: borrar ? PAPEL : color, lineWidth: 2 * radio });
  ctx.beginPath();
  puntos.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x, y));
  if (puntos.length === 1) ctx.lineTo(puntos[0][0] + 0.01, puntos[0][1]);
  ctx.stroke();
  ctx.restore();
}

/** Los puntos de las tiras, para moverlos: los que caben, y el medio de los lados largos. */
function pintarPuntos(ctx, vista, { tiras, color, elegido, encima, grueso }) {
  const { ancho, alto } = vista, fuera = ([x, y]) => x < -20 || y < -20 || x > ancho + 20 || y > alto + 20;
  const es = (a, k, i) => Boolean(a) && a.k === k && a.i === i;
  for (const { k, i, p } of mediosDe(tiras, vista)) if (!fuera(p)) circulo(ctx, p, (es(encima?.medio && encima, k, i) ? 5 : 3) * grueso, 'rgba(255, 253, 247, 0.8)', TINTA, 1);
  tiras.forEach(({ puntos, cerrada }, k) => {
    let ultimo = [Infinity, Infinity];
    puntos.forEach((punto, i) => {
      const p = vista.aPantalla(punto), suyo = es(elegido, k, i), debajo = !encima?.medio && es(encima, k, i), extremo = !cerrada && (i === 0 || i === puntos.length - 1);
      if (fuera(p) || (dista(p, ultimo) < PUNTOS_JUNTOS && !suyo && !debajo && !extremo && !punto[2])) return;
      ultimo = p;
      circulo(ctx, p, (suyo ? 6 : debajo ? 5.5 : 4) * grueso, suyo ? ACENTO : punto[2] ? color : PAPEL, suyo ? PAPEL : TINTA);
    });
  });
}

/** Las fechas de las paradas de una ruta, junto a su punto; las que pisarían a otra no se escriben. */
function pintarFechas(ctx, vista, { tiras, fechaComoTexto }) {
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  const puestas = [];
  for (const punto of tiras.flatMap(t => t.puntos)) {
    if (!punto[2]) continue;
    const [x, y] = vista.aPantalla(punto), texto = fechaComoTexto(punto[2]), ancho = ctx.measureText(texto).width, caja = [x + 9, y - 17, x + 13 + ancho, y - 1];
    if (puestas.some(c => c[0] < caja[2] && caja[0] < c[2] && c[1] < caja[3] && caja[1] < c[3])) continue;
    puestas.push(caja);
    Object.assign(ctx, { lineWidth: 3.5, strokeStyle: HALO, lineJoin: 'round', fillStyle: TINTA });
    ctx.strokeText(texto, x + 11, y - 9);
    ctx.fillText(texto, x + 11, y - 9);
  }
}

/**
 * Pinta la escena entera en el canvas (ya a la escala de la pantalla).
 * @param {object} e
 * @param {'area'|'linea'|'ruta'} e.clase
 * @param {object[]} e.tiras       la forma, como tiras de puntos (tirasDe, en trazos.js)
 * @param {string} e.color         el suyo
 * @param {object[]} e.trazos      los del pincel que aún no están en el mapa: {puntos (en la pantalla), radio, borrar}
 * @param {number[][]|null} e.mano   un trazo a mano alzada, en la pantalla
 * @param {number[][]|null} e.abierto  un contorno a medio hacer, punto a punto ([lon, lat])
 * @param {boolean} e.conPuntos    si se ven los puntos
 * @param {{k, i}|null} e.elegido, e.encima   el punto elegido y el de debajo del ratón (con `medio`, el de un lado)
 * @param {{k, i}|null} e.punta    el extremo por el que sigue la línea
 * @param {object|null} e.pincel   el círculo del pincel: {donde, radio, borrar}
 * @param {number} e.grueso        cuánto más grandes los puntos (en una pantalla táctil)
 */
export function pintarEscena(ctx, vista, e) {
  ctx.clearRect(0, 0, vista.ancho, vista.alto);
  for (const t of e.trazos) pintarTrazo(ctx, t, e.color);
  const forma = (color, ancho, rayas) => conHalo(ctx, () => e.tiras.forEach(t => caminoDe(ctx, t.puntos, t.cerrada, vista)), { color, ancho, rayas });
  if (e.clase === 'area') forma(ACENTO, 1.6, [5, 3]);
  else forma(e.color, 2.8, e.clase === 'ruta' ? [6, 5] : []);
  if (e.abierto) {
    // Lo que se lleva y, hasta el ratón, por dónde seguiría.
    conHalo(ctx, () => { caminoDe(ctx, e.abierto, false, vista); if (e.raton) ctx.lineTo(...e.raton); }, { color: ACENTO, ancho: 1.8 });
    e.abierto.forEach((p, i) => circulo(ctx, vista.aPantalla(p), (i ? 3.5 : 6) * e.grueso, i ? PAPEL : ACENTO, i ? TINTA : PAPEL));
  }
  if (e.mano) conHalo(ctx, () => e.mano.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x, y)), { color: e.clase === 'area' ? ACENTO : e.color, ancho: 2.2 });
  if (e.conPuntos) pintarPuntos(ctx, vista, e);
  if (e.punta) {
    const p = e.tiras[e.punta.k]?.puntos[e.punta.i];
    if (p) circulo(ctx, vista.aPantalla(p), 7 * e.grueso, e.color, PAPEL, 2.5);
  }
  if (e.clase === 'ruta') pintarFechas(ctx, vista, e);
  if (e.pincel) {
    circulo(ctx, e.pincel.donde, e.pincel.radio, null, HALO, 3);
    circulo(ctx, e.pincel.donde, e.pincel.radio, null, e.pincel.borrar ? ACENTO : TINTA, 1.2);
  }
}
