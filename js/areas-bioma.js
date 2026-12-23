/**
 * Las áreas de bioma de los datos (base/propio/geografia.geojson, tipo =
 * bioma, desde el esquema 10): dónde y cuándo la vegetación no es la que da el
 * modelo del clima (paisaje.js). La vega de un río en el desierto, un valle
 * cultivado, un Sáhara más verde. Se pintan justo encima de los colores del
 * modelo y debajo de todo lo demás (las fronteras, el relieve, los ríos, el
 * mar), solo con los biomas encendidos.
 *
 * Cada área tiene uno de los biomas del modelo o uno de los de
 * config/biomas.csv, y cuatro momentos: `desde`, `pleno_desde`, `pleno_hasta`
 * y `hasta`. Entre los dos primeros se va extendiendo y entre los dos últimos
 * se va retirando; entre medias, ocupa toda su forma. De lejos, mientras se
 * extiende, su color es más o menos opaco; de cerca, con las texturas, va
 * apareciendo por partes: los signos de su vegetación (texturas.js) o, en los
 * cultivos, parcela a parcela (parcelas.js), por manchas que crecen.
 *
 * De lejos son un relleno. De cerca, su borde se difumina, para que pasen poco
 * a poco a la vegetación de alrededor (suaves.js), salvo en los cultivos: ahí
 * solo están las parcelas, cada una entera, con el borde en escalones.
 *
 * Las parcelas son teselas vectoriales que se calculan aquí mismo, en otro
 * hilo (parcelas-hilo.js), cuando MapLibre las pide con un protocolo propio
 * («parcelas»): al mover el mapa solo se hacen las que faltan. Cada rasgo de
 * una tesela lleva en su id en qué paso de la expansión aparece, y al cambiar
 * de año solo se encienden o se apagan (feature-state) los que cambian.
 */

import { Area } from './area.js';
import { PASOS, TONOS, avanceEn, deId, idDe, teselaDeParcelas } from './parcelas.js';
import { Suaves, kmDeBorde, sePuede } from './suaves.js';

const PROTOCOLO = 'parcelas';
/** Zooms entre los que aparecen las parcelas (antes, el valle de un río es más estrecho que una de ellas). */
const DESDE = 6.2, HASTA = 7.2;
const ZOOM_MAX = 14; // las teselas de más cerca son las de este zoom ampliadas: aquí las parcelas ya no se parten (NIVEL_FINO, en parcelas.js)
const VACIO = { type: 'FeatureCollection', features: [] };
/** Cuánto se difumina el borde de un área, en partes de su anchura media (si no lo dice ella; ver kmDeBorde). */
const DIFUMINADO = 0.06;

/** Los colores de las parcelas (un campo verde, uno segado, uno en barbecho…), cada uno con cuánto pesa frente al de su bioma. */
const COLORES = [['#94ad62', 0.6], ['#aec079', 0.6], ['#7d9a5c', 0.55], ['#d6c88d', 0.7], ['#bda678', 0.55], ['#e2dcae', 0.7]];
const BORDE = ['#5d6430', 0.28];

const mezclar = (color, otro, a) => {
  const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  const [x, y] = [rgb(color), rgb(otro)];
  return `#${x.map((v, i) => Math.round(v * a + y[i] * (1 - a)).toString(16).padStart(2, '0')).join('')}`;
};

/** La parte de su forma que ocupa un área en el año del deslizador, como expresión de MapLibre (de 0 a 1). */
const PARTE = (() => {
  const t = ['global-state', 'anio'], p = c => ['get', c];
  return ['case',
    ['any', ['<', t, p('d')], ['>=', t, p('h')]], 0,
    ['<', t, p('pd')], ['/', ['-', t, p('d')], ['-', p('pd'), p('d')]],
    ['>', t, p('ph')], ['/', ['-', p('h'), t], ['-', p('h'), p('ph')]],
    1];
})();

/** La opacidad del relleno: la parte que ocupa; de cerca, solo si no hay otra cosa en su lugar (las parcelas o la imagen de borde suave). */
const OPACIDAD_RELLENO = ['interpolate', ['linear'], ['zoom'], DESDE, PARTE, HASTA, ['case', ['==', ['get', 'cerca'], 1], PARTE, 0]];

export class AreasBioma {
  /**
   * @param maplibregl  la biblioteca (para su protocolo)
   * @param map  el mapa de MapLibre
   * @param {string} antesDe  capa debajo de la que van
   */
  constructor(maplibregl, map, antesDe) {
    this.map = map;
    this.antesDe = antesDe;
    this.activo = false;
    this.conParcelas = true;
    this.areas = [];
    this.tapan = [];             // otras áreas que tapan los signos de los biomas (los pantanos)
    this.version = 0;
    this.suaves = new Suaves(map, 'bioma-suave', 'areas-bioma', () => this.ponerRelleno());
    this.encendidas = new Set(); // ids de los rasgos de las parcelas que se ven este año
    this.cola = [];              // las teselas pedidas que esperan al hilo
    maplibregl.addProtocol(PROTOCOLO, ({ url }, control) => {
      const [version, z, x, y] = url.split('/').slice(-4).map(Number);
      return new Promise((resolve, reject) => {
        this.cola.push({ version, z, x, y, control, resolve, reject });
        this.siguienteTesela();
      });
    });
  }

  /**
   * Las áreas de los datos.
   * @param lista  modelo.biomas
   * @param grupos  los grupos de biomas ({id, color, textura}), con los de config/biomas.csv
   * @param {(color: string) => string} pintado  el color con el que se pinta el de un grupo (mezclado con el papel)
   */
  setAreas(lista, grupos, pintado) {
    if (!lista.length && !this.areas.length) return;
    this.areas = [];
    for (const datos of lista) {
      const g = grupos.findIndex(x => x.id === datos.bioma);
      if (g < 0) { console.warn(`Biomas: «${datos.id}» tiene un bioma desconocido («${datos.bioma}»)`); continue; }
      const area = new Area(datos, g);
      area.parcelas = grupos[g].textura === 'parcelas';
      area.color = pintado(grupos[g].color);
      const km = kmDeBorde(datos.geometria, datos.feature?.properties?.difusa, DIFUMINADO);
      area.km = sePuede(datos.geometria, km) ? km : 0;
      this.areas.push(area);
    }
    // Las de parcelas, encima: un valle cultivado va sobre su vega. Lo demás, en el orden del archivo.
    this.areas.sort((a, b) => a.parcelas - b.parcelas);
    this.version++;
    this.ponerFuentes();
  }

  /** Enciende o apaga las áreas (con los biomas). */
  poner(activo) {
    this.activo = activo;
    this.ponerFuentes();
  }

  /** Con las texturas apagadas, las áreas son solo de color. */
  setParcelas(encendidas) {
    this.conParcelas = encendidas;
    this.ponerFuentes();
  }

  /** Deja en el mapa lo que toca: las fuentes y las capas, la primera vez que hacen falta, y sus datos, si han cambiado. */
  ponerFuentes() {
    const { map } = this;
    const conParcelas = this.conParcelas && this.areas.some(a => a.parcelas);
    if (this.activo && this.areas.length && !map.getSource('areas-bioma')) {
      map.addSource('areas-bioma', { type: 'geojson', data: VACIO });
      map.addLayer({ id: 'areas-bioma', type: 'fill', source: 'areas-bioma', layout: { 'fill-sort-key': ['get', 'orden'] },
                     paint: { 'fill-color': ['get', 'color'], 'fill-opacity': OPACIDAD_RELLENO } }, map.getLayer('texturas') ? 'texturas' : this.antesDe);
    }
    if (this.activo && conParcelas && !map.getSource('parcelas')) {
      this.prepararHilo();
      this.versionParcelas = this.version;
      map.addSource('parcelas', { type: 'vector', tiles: [this.direccion()], minzoom: Math.floor(DESDE), maxzoom: ZOOM_MAX });
      map.addLayer({ id: 'parcelas', type: 'fill', source: 'parcelas', 'source-layer': 'parcelas', minzoom: DESDE,
                     paint: { 'fill-color': ['get', 'color'], 'fill-outline-color': ['get', 'borde'],
                              'fill-opacity': ['interpolate', ['linear'], ['zoom'], DESDE, 0, HASTA, ['case', ['boolean', ['feature-state', 've'], false], 1, 0]] } },
                   map.getLayer('texturas') ? 'texturas' : this.antesDe);
    }
    const ver = (capa, si) => { if (map.getLayer(capa)) map.setLayoutProperty(capa, 'visibility', si ? 'visible' : 'none'); };
    ver('areas-bioma', this.activo);
    ver('parcelas', this.activo && conParcelas);
    if (map.getSource('areas-bioma')) {
      // De cerca, con el borde suave: todas menos las que ya son parcelas. Apagados los biomas, ninguna se ve (ni se pinta).
      this.suaves.poner(this.areas.filter(a => a.km && !this.enParcelas(a))
        .map(a => ({ geometria: a.geometria, color: a.color, km: a.km, zmin: DESDE, presencia: t => (this.activo ? a.parte(t) : 0) })));
      this.ponerRelleno();
    }
    if (map.getSource('parcelas') && this.versionParcelas !== this.version) {
      this.versionParcelas = this.version;
      this.prepararHilo();
      map.removeFeatureState({ source: 'parcelas', sourceLayer: 'parcelas' });
      this.encendidas.clear();
      map.getSource('parcelas').setTiles([this.direccion()]);
    }
    this.actualizar(this.anio);
  }

  /** ¿Se ve de cerca como parcelas? */
  enParcelas(area) { return area.parcelas && this.conParcelas; }

  /** Los datos del relleno; en cada área, si de cerca sigue siendo él lo que se ve. */
  ponerRelleno() {
    const cerca = this.areas.map(a => (this.enParcelas(a) || this.suaves.lista(a.geometria) ? 0 : 1));
    const clave = `${this.version}|${cerca.join('')}`;
    if (clave === this.relleno) return;
    this.relleno = clave;
    this.map.getSource('areas-bioma').setData({ type: 'FeatureCollection', features: this.areas.map((a, orden) => ({
      type: 'Feature', geometry: a.geometria,
      properties: { orden, color: a.color, cerca: cerca[orden], d: a.desde, pd: a.pleno_desde, ph: a.pleno_hasta, h: a.hasta },
    })) });
  }

  direccion() { return `${PROTOCOLO}://${this.version}/{z}/{x}/{y}`; }

  /** El año del deslizador: enciende las parcelas a las que ya han llegado los cultivos y apaga las demás. */
  actualizar(t) {
    this.anio = t;
    this.suaves.actualizar(t);
    if (t === undefined || !this.map.getSource('parcelas')) return;
    const ahora = new Set();
    this.deParcelas().forEach((area, k) => {
      for (let paso = 0; paso < (area.cambia ? PASOS : 1); paso++) if (area.seVe(paso, t)) for (let tono = 0; tono < TONOS; tono++) ahora.add(idDe(k, paso, tono));
    });
    const poner = (id, ve) => this.map.setFeatureState({ source: 'parcelas', sourceLayer: 'parcelas', id }, { ve });
    for (const id of ahora) if (!this.encendidas.has(id)) poner(id, true);
    for (const id of this.encendidas) if (!ahora.has(id)) poner(id, false);
    this.encendidas = ahora;
  }

  deParcelas() { return this.areas.filter(a => a.parcelas); }

  /** Las áreas (y lo que tapa sus signos) cuya caja está a menos de `m` de un punto, en Mercator. */
  cerca(x, y, m) { return [...this.areas, ...this.tapan].filter(a => a.cerca(x, y, m)); }

  /**
   * El área que se ve en un punto (x, y, en Mercator; `punto`, en píxeles) en
   * el año del deslizador: la de más arriba que haya llegado a él. Donde se ven
   * las parcelas, cuenta la que hay ahí: los cultivos llegan a cada una entera,
   * también a la que se sale un poco de su área.
   */
  visibleEn(x, y, punto) {
    const t = this.anio;
    let vistas = null;
    if (this.conParcelas && this.map.getLayer('parcelas') && this.map.getZoom() >= HASTA) {
      const lista = this.deParcelas();
      vistas = new Set(this.map.queryRenderedFeatures([punto.x, punto.y], { layers: ['parcelas'] }).map(f => deId(f.id)).filter(({ area, paso }) => lista[area]?.seVe(paso, t)).map(({ area }) => lista[area]));
    }
    return this.areas.findLast(area => {
      if (vistas && area.parcelas) return vistas.has(area);
      const [desde, hasta] = area.anios(avanceEn(x, y));
      return desde <= t && t < hasta && area.contiene(x, y);
    }) || null;
  }

  // ── Las teselas de las parcelas ──

  /** El hilo que las calcula, con las áreas de ahora (si el navegador no puede, se calculan en este). */
  prepararHilo() {
    this.paraTeselas = this.deParcelas().map(({ poligonos, caja, cambia, color }) => {
      const colores = COLORES.map(([c, a]) => mezclar(c, color, a));
      return { poligonos, caja, cambia, colores, bordes: colores.map(c => mezclar(BORDE[0], c, BORDE[1])) };
    });
    if (this.hilo === undefined) {
      try {
        this.hilo = new Worker(new URL('./parcelas-hilo.js', import.meta.url), { type: 'module' });
        this.hilo.onmessage = ({ data }) => this.teselaHecha(data);
        this.hilo.onerror = error => {
          console.warn('Parcelas: el otro hilo falló; se calculan en el principal', error);
          this.hilo = null;
          const pedida = this.enMarcha;
          this.enMarcha = null;
          if (pedida) this.cola.unshift(pedida);
          this.siguienteTesela();
        };
      } catch (error) {
        console.warn('Parcelas: sin otro hilo', error);
        this.hilo = null;
      }
    }
    this.hilo?.postMessage({ areas: this.paraTeselas });
  }

  /** Pide la siguiente tesela que aún haga falta: de una en una, para que las que MapLibre ya no quiere no se hagan. */
  siguienteTesela() {
    while (!this.enMarcha && this.cola.length) {
      const pedida = this.cola.shift();
      if (pedida.control?.signal?.aborted || pedida.version !== this.version || !this.paraTeselas) { pedida.reject(new DOMException('ya no hace falta', 'AbortError')); continue; }
      this.enMarcha = pedida;
      const { z, x, y } = pedida;
      if (this.hilo) { this.hilo.postMessage({ z, x, y }); return; }
      try {
        this.teselaHecha({ tesela: teselaDeParcelas(this.paraTeselas, z, x, y).buffer });
      } catch (error) {
        this.teselaHecha({ error: String(error?.message || error) });
      }
    }
  }

  teselaHecha({ tesela, error }) {
    const pedida = this.enMarcha;
    this.enMarcha = null;
    if (error) pedida?.reject(new Error(error));
    else pedida?.resolve({ data: tesela });
    this.siguienteTesela();
  }
}
