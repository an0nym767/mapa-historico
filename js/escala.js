/**
 * La escala del mapa: una barra en cuatro tramos, oscuros y claros alternos,
 * como la de los mapas de papel, con el 0, la mitad y el final en números
 * redondos (1, 2 o 5 por una potencia de diez, en metros o kilómetros).
 *
 * Mide en el centro del mapa, que es lo que se está mirando: en el globo (y
 * en Mercator lejos del ecuador) la escala cambia de un sitio a otro. Si el
 * centro no cae sobre la Tierra, la barra se esconde.
 *
 * La barra se alarga y se acorta con el zoom, pero su caja no: mide siempre lo
 * que le diga la app (ponerAncho), que es quien sabe el hueco que hay junto al
 * deslizador. Así no cambia de sitio al acercarse o alejarse.
 */

/** Lo que mide la caja: como mucho, y si nadie dice otra cosa (en una pantalla estrecha, menos). */
export const ANCHO_CAJA = 156;
const anchoSuelta = () => Math.min(ANCHO_CAJA, Math.round(innerWidth * 0.3));
const AIRE_IZQUIERDA = 10, AIRE_DERECHA = 26; // de la caja a la barra; a la derecha asoma la mitad del último número, con su unidad
const TRAMOS = 4;

/** Distancia en metros entre dos puntos {lng, lat} (fórmula del semiverseno). */
function metros(a, b) {
  const r = Math.PI / 180;
  const s = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** El número redondo (1, 2 o 5 por una potencia de diez) más grande que no pasa de `maximo`. */
export function redondo(maximo) {
  const potencia = 10 ** Math.floor(Math.log10(maximo));
  return [5, 2, 1].map(f => f * potencia).find(v => v <= maximo) ?? potencia;
}

/** Control de MapLibre (onAdd / onRemove). `idioma()` da el idioma de los números. */
export class Escala {
  constructor(idioma) {
    this.idioma = idioma;
    this.pendiente = false;
    this.ancho = 0; // el de la caja, si lo ha dicho la app
  }

  /** Lo que mide la caja, en píxeles (0: lo de siempre, según la pantalla). La barra más larga es la que cabe en ella. */
  ponerAncho(ancho) {
    if (this.ancho === ancho) return;
    this.ancho = ancho;
    this.actualizar();
  }

  onAdd(map) {
    this.map = map;
    this.contenedor = document.createElement('div');
    this.contenedor.className = 'maplibregl-ctrl escala';
    this.contenedor.setAttribute('aria-hidden', 'true'); // solo es una ayuda visual
    this.contenedor.innerHTML = `<div class="escala-textos"></div><div class="escala-barra">${'<span></span>'.repeat(TRAMOS)}</div>`;
    this.alMover = () => {
      if (this.pendiente) return;
      this.pendiente = true;
      requestAnimationFrame(() => { this.pendiente = false; this.actualizar(); });
    };
    map.on('move', this.alMover);
    map.on('resize', this.alMover);
    this.actualizar();
    return this.contenedor;
  }

  onRemove() {
    this.map.off('move', this.alMover);
    this.map.off('resize', this.alMover);
    this.contenedor.remove();
  }

  actualizar() {
    const { clientWidth: ancho, clientHeight: alto } = this.map.getContainer();
    const [x, y] = [ancho / 2, alto / 2];
    let porPixel = NaN;
    try {
      const [a, b] = [this.map.unproject([x - 50, y]), this.map.unproject([x + 50, y])];
      porPixel = metros(a, b) / 100;
    } catch { /* fuera de la Tierra */ }
    // En el globo, un punto fuera de la Tierra se proyecta sobre el horizonte: la distancia sale absurda.
    const valida = Number.isFinite(porPixel) && porPixel > 0 && porPixel < 2e5;
    this.contenedor.hidden = !valida;
    if (!valida) return;
    const caja = this.ancho || anchoSuelta(), total = redondo(porPixel * (caja - AIRE_IZQUIERDA - AIRE_DERECHA));
    // Mientras se mueve el mapa, casi siempre queda igual: entonces no se toca la página (medir los textos obliga a recolocarla).
    const ancha = Math.round(total / porPixel), puesta = [caja, total, ancha, this.idioma()].join();
    if (puesta === this.puesta) return;
    this.puesta = this.contenedor.isConnected ? puesta : ''; // antes de estar en la página, los textos no se pueden medir
    const enKm = total >= 1000;
    const unidad = enKm ? 'km' : 'm';
    const valor = v => (enKm ? v / 1000 : v).toLocaleString(this.idioma(), { maximumFractionDigits: 2 });
    Object.assign(this.contenedor.style, { width: `${caja}px`, paddingLeft: `${AIRE_IZQUIERDA}px`, paddingRight: `${AIRE_DERECHA}px` });
    this.contenedor.querySelector('.escala-barra').style.width = `${ancha}px`;
    const textos = this.contenedor.querySelector('.escala-textos');
    textos.style.width = `${ancha + 2}px`; // la barra, con su borde
    textos.innerHTML = [0, total / 2, total]
      .map((v, i) => `<span style="left: ${i * 50}%">${valor(v)}${i === 2 ? ` ${unidad}` : ''}</span>`).join('');
    // Con la barra corta (o números largos), el número de la mitad se montaría sobre el del final: entonces no se pone.
    const [, mitad, fin] = textos.children;
    if (mitad.getBoundingClientRect().right + 4 > fin.getBoundingClientRect().left) mitad.hidden = true;
  }
}
