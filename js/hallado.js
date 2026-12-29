/**
 * Señala un momento en el mapa lo que se ha elegido en el buscador y no tiene
 * panel: un estado o un pueblo (su territorio de ese año, teñido y con borde),
 * un río, un lago o un sitio (un anillo a su alrededor). Aparece, se queda unos
 * segundos y se apaga solo.
 *
 * Lo del mapa político va por debajo del agua, como sus colores: sus formas
 * pasan un poco al mar, y así acaban en la costa. Lo demás, por encima.
 */

const COLOR = '#b5402a'; // el de la selección en el mapa
const DURA = 5000, APAGADO = 700; // ms que se ve, y lo que tarda en apagarse
const VACIO = { type: 'FeatureCollection', features: [] };
const de = (parte, tipo) => ['all', ['==', ['get', 'parte'], parte], ['==', ['geometry-type'], tipo]];
/** Las capas y lo que se ve cada una mientras está encendida: su propiedad de opacidad y cuánto. */
const OPACIDADES = { 'hallado-tierra': ['fill-opacity', 0.24], 'hallado-tierra-borde': ['line-opacity', 0.9], 'hallado-agua': ['fill-opacity', 0.35], 'hallado-halo': ['line-opacity', 0.45], 'hallado-linea': ['line-opacity', 0.95], 'hallado-punto': ['circle-stroke-opacity', 0.95] };

const capa = (id, type, filter, paint) => ({
  id, type, source: 'hallado', filter, layout: { visibility: 'none', ...(type === 'line' ? { 'line-join': 'round', 'line-cap': 'round' } : {}) },
  paint: { ...paint, [OPACIDADES[id][0]]: 0, [`${OPACIDADES[id][0]}-transition`]: { duration: APAGADO, delay: 0 } },
});

/** Las que van debajo del agua (dentro del estilo, ver mapa.js). */
export const capasDebajo = () => [
  capa('hallado-tierra', 'fill', de('tierra', 'Polygon'), { 'fill-color': COLOR }),
  capa('hallado-tierra-borde', 'line', de('tierra', 'Polygon'), { 'line-color': COLOR, 'line-width': 2.5 }),
];

/** Y las que van encima. */
export const capasEncima = () => [
  capa('hallado-agua', 'fill', de('encima', 'Polygon'), { 'fill-color': COLOR }),
  capa('hallado-halo', 'line', ['==', ['get', 'parte'], 'encima'], { 'line-color': '#fff7e6', 'line-width': 9, 'line-blur': 3 }),
  capa('hallado-linea', 'line', ['==', ['get', 'parte'], 'encima'], { 'line-color': COLOR, 'line-width': 3 }),
  capa('hallado-punto', 'circle', ['==', ['geometry-type'], 'Point'], { 'circle-radius': 22, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': COLOR, 'circle-stroke-width': 3 }),
];

export class Hallado {
  constructor(map) {
    this.map = map;
    this.relojes = [];
  }

  /** @param {object} geometria  GeoJSON; @param {boolean} politico  si es del mapa político */
  senalar(geometria, politico = false) {
    this.quitar();
    const { map } = this, parte = geometria.type.endsWith('Point') ? 'punto' : politico ? 'tierra' : 'encima';
    map.getSource('hallado').setData({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { parte }, geometry: geometria }] });
    this.poner('visible', 1);
    this.relojes = [setTimeout(() => this.poner('visible', 0), DURA), setTimeout(() => this.quitar(), DURA + APAGADO + 100)];
  }

  poner(visibilidad, cuanto) {
    for (const [id, [propiedad, opacidad]] of Object.entries(OPACIDADES)) {
      this.map.setLayoutProperty(id, 'visibility', visibilidad);
      this.map.setPaintProperty(id, propiedad, opacidad * cuanto);
    }
  }

  quitar() {
    this.relojes.forEach(clearTimeout);
    if (!this.relojes.length) return;
    this.relojes = [];
    this.poner('none', 0);
    this.map.getSource('hallado').setData(VACIO);
  }
}
