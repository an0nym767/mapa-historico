/**
 * Texturas de los biomas al acercarse: encima de los colores de los biomas
 * (paisaje.js), unos signos pequeños que dicen qué vegetación es (árboles en
 * los bosques, matas de hierba en la estepa, dunas en el desierto…), como en
 * los atlas. De lejos no se ven; desde el zoom DESDE van apareciendo. Dónde
 * caen y cómo se dibujan, en signos.js.
 *
 * Solo se calculan los puntos de la vista (con un margen), cuando el mapa se
 * mueve. Cada punto toma el bioma que pinta paisaje-celdas.js ahí, con el
 * mismo voto, en los dos mapas del modelo entre los que está el año; entre
 * uno y otro, cada punto cambia en un año al azar, y los signos cambian poco
 * a poco, como los colores (con el año del deslizador, en la GPU). Donde hay un
 * área de bioma de los datos (areas-bioma.js), manda ella en sus años, y donde
 * hay un pantano (pantanos.js), que lleva sus propios signos, aquí ninguno.
 */

import { SIN_GRUPO, grupoEn } from './paisaje-celdas.js';
import { azar, latDe, lonDe } from './rejilla.js';
import { avanceEn } from './parcelas.js';
import { dibujarSigno, opacidadDeSignos, puntosEnVista } from './signos.js';
import { Ultimo } from './ultimo.js';

/** Zooms entre los que aparecen las texturas. */
const DESDE = 4.4, HASTA = 5.8;
/** Opacidad de los signos. */
const OPACIDAD = 0.75;
/** Separación de los signos en la pantalla, en píxeles (ver puntosEnVista en signos.js). */
const SEPARACION = 34;
/** Cada cuánto, como mucho, se rehacen los puntos mientras el mapa se mueve (ms). */
const CADA = 250;
const LEJOS = 1e9; // un año que no llega nunca

/**
 * Las texturas: cuántos puntos llevan signo (de 0 a 1), cuántas variantes tiene
 * el signo y cuánto puede girar al azar (grados). Cada grupo de biomas del
 * modelo lleva la de su id (base/biomas/indice.json) y los de config/biomas.csv,
 * la que digan (`parcelas` no lleva signos: la dibuja areas-bioma.js).
 */
const TEXTURAS = {
  // En los bosques, todos los puntos llevan signo, y uno de cada tres es un grupo de dos o tres árboles.
  selva: { densidad: 1, variantes: 3, giro: 0 },
  'bosque-tropical-seco': { densidad: 0.85, variantes: 3, giro: 0 },
  'bosque-templado': { densidad: 1, variantes: 3, giro: 0 },
  taiga: { densidad: 1, variantes: 3, giro: 0 },
  sabana: { densidad: 0.5, variantes: 3, giro: 0 }, // fuera de los trópicos, la variante 0 es la 3 (ver ponerUno)
  matorral: { densidad: 0.45, variantes: 2, giro: 0 },
  estepa: { densidad: 0.5, variantes: 2, giro: 12 },
  desierto: { densidad: 0.35, variantes: 3, giro: 15 },
  'estepa-tundra': { densidad: 0.4, variantes: 2, giro: 10 },
  tundra: { densidad: 0.45, variantes: 2, giro: 0 },
  juncos: { densidad: 0.8, variantes: 3, giro: 0 },
};
/** En el borde de un área de bioma no se pone ninguno: ni los suyos ni los de fuera caben a menos de esto (en píxeles). */
const SITIO = 6;

export class Texturas {
  /**
   * @param map  el mapa de MapLibre
   * @param paisaje  el de paisaje.js, ya con los datos cargados
   * @param {string} antesDe  capa debajo de la que va la de las texturas
   */
  constructor(map, paisaje, antesDe) {
    this.map = map;
    this.paisaje = paisaje;
    this.antesDe = antesDe;
    this.activo = false;
    this.par = null;
    this.celdas = new Map(); // mapa del modelo → celdas preparadas (las últimas)
    this.puntos = new Ultimo(() => this.ponerPuntos(), '');
    const pedir = () => { if (this.activo) this.puntos.pedir(); };
    let ultimaVez = 0;
    map.on('move', () => { const ahora = performance.now(); if (ahora - ultimaVez > CADA) { ultimaVez = ahora; pedir(); } });
    map.on('moveend', pedir);
  }

  /** Enciende o apaga las texturas (con los biomas). */
  poner(activo) {
    this.activo = activo;
    if (!activo) {
      if (this.map.getLayer('texturas')) this.map.setLayoutProperty('texturas', 'visibility', 'none');
      return;
    }
    if (!this.map.getSource('texturas')) {
      this.ponerImagenes();
      this.map.addSource('texturas', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, buffer: 32 });
      this.map.addLayer({
        id: 'texturas', type: 'symbol', source: 'texturas', minzoom: DESDE - 0.2,
        layout: {
          'icon-image': ['concat', 'textura-', ['get', 'g'], '-', ['to-string', ['get', 'v']]],
          'icon-allow-overlap': true, 'icon-ignore-placement': true,
          'icon-rotate': ['get', 'r'],
          'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.9, 9, 1.1, 13, 1.25],
        },
        paint: { 'icon-opacity': opacidadDeSignos(SEPARACION, DESDE, HASTA, OPACIDAD) },
      }, this.antesDe);
    }
    this.map.setLayoutProperty('texturas', 'visibility', 'visible');
    this.puntos.pedir();
  }

  /** El año ha cambiado: si toca otro par de mapas del modelo, se rehacen los puntos. */
  actualizar(par) {
    if (this.par && this.par[0] === par[0] && this.par[1] === par[1]) return;
    this.par = par;
    if (this.activo) this.puntos.pedir();
  }

  /** Las celdas preparadas de un mapa del modelo (se guardan las cuatro últimas). */
  celdasDe(paso) {
    if (!this.celdas.has(paso)) {
      this.celdas.set(paso, this.paisaje.celdasDe(paso));
      if (this.celdas.size > 4) this.celdas.delete(this.celdas.keys().next().value);
    }
    return this.celdas.get(paso);
  }

  /** Calcula los puntos de la vista y los pone en el mapa. */
  ponerPuntos() {
    const par = this.par;
    if (!this.activo || !par || !this.paisaje.datos) return;
    const zoom = this.map.getZoom();
    const fuente = this.map.getSource('texturas');
    if (!fuente) return;
    if (zoom < DESDE - 0.2) { fuente.setData({ type: 'FeatureCollection', features: [] }); return; }
    const { rejilla, anios } = this.paisaje.indice;
    const { grupos, areas } = this.paisaje;
    const [celdasA, celdasB] = [this.celdasDe(par[0]), this.celdasDe(par[1])];
    const [anioA, anioB] = [anios[par[0]], anios[par[1]]];

    const sitio = SITIO / (512 * 2 ** zoom);
    const vecinos = p => [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dx, dy]) => [p.x + dx * sitio, p.y + dy * sitio]);

    const rasgos = [];
    const ponerUno = (p, g, d, h, desplazamiento) => {
      const { id, textura } = grupos[g];
      const tipo = TEXTURAS[textura];
      if (!tipo || azar(p.n, p.i, p.j, 3 + g) >= tipo.densidad) return;
      const lat = latDe(p.y);
      let v = Math.floor(azar(p.n, p.i, p.j, 5) * tipo.variantes);
      // La sabana y el bosque abierto: con acacias en los trópicos; fuera, con árboles redondos (un bosque claro).
      if (textura === 'sabana' && v === 0 && Math.abs(lat) > 23.5) v = 3;
      rasgos.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lonDe(p.x + desplazamiento), lat] },
        properties: { g: id, n: p.n, d, h, v, r: tipo.giro ? Math.round((azar(p.n, p.i, p.j, 6) * 2 - 1) * tipo.giro) : 0 },
      });
    };
    puntosEnVista(this.map, SEPARACION, (p, vuelta) => {
      const [lon, lat] = [lonDe(p.x), latDe(p.y)];
      const gA = grupoEn(celdasA, rejilla, lon, lat);
      const gB = par[1] === par[0] ? gA : grupoEn(celdasB, rejilla, lon, lat);
      // Entre los dos mapas, cada punto cambia de signo en un año al azar.
      const cambio = gA === gB ? LEJOS : anioA + azar(p.n, p.i, p.j, 4) * (anioB - anioA);
      let tramos = [[gA, -LEJOS, cambio], [gB, cambio, LEJOS]].filter(([g, d, h]) => g !== SIN_GRUPO && d < h);
      // Las áreas de bioma tapan en sus años lo de debajo, también en su borde; los suyos, donde caben enteros.
      const cerca = areas.cerca(p.x, p.y, sitio);
      const alrededor = cerca.length ? vecinos(p) : [];
      for (const area of cerca) {
        const [dentro, rodeado] = [area.contiene(p.x, p.y), alrededor.map(([x, y]) => area.contiene(x, y))];
        if (!dentro && !rodeado.some(Boolean)) continue;
        // En los cultivos, un poco antes: la parcela que hay ahí llega entera, y no a la vez que su punto.
        const [d, h] = area.anios(Math.max(0, avanceEn(p.x, p.y) - (area.parcelas ? 0.07 : 0)));
        tramos = tramos.flatMap(([g, a, b]) => [[g, a, Math.min(b, d)], [g, Math.max(a, h), b]].filter(([, x, y]) => x < y));
        if (area.grupo >= 0 && dentro && rodeado.every(Boolean)) tramos.push([area.grupo, d, h]);
      }
      for (const [g, d, h] of tramos) if (d <= anioB && h >= anioA) ponerUno(p, g, d, h, vuelta);
    });
    fuente.setData({ type: 'FeatureCollection', features: rasgos });
  }

  /** Dibuja los signos de cada grupo (con sus variantes) y los añade al mapa. */
  ponerImagenes() {
    for (const { id: grupo, textura, color } of this.paisaje.grupos) {
      const tipo = TEXTURAS[textura];
      if (!tipo) continue;
      for (let v = 0; v < tipo.variantes + (textura === 'sabana' ? 1 : 0); v++) {
        const id = `textura-${grupo}-${v}`;
        if (this.map.hasImage(id)) this.map.removeImage(id);
        this.map.addImage(id, dibujarSigno(textura, v, color), { pixelRatio: 2 });
      }
    }
  }
}
