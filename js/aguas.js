/**
 * Las cuentas del mar, la costa, los lagos y los ríos que se ven, en otro hilo
 * (aguas-hilo.js). Las piden zonas-geografia.js, que pone en el mapa los de la
 * capa base, y rios.js, que pone los ríos de los datos y las desembocaduras.
 *
 * Cada mensaje es un trabajo (`hacer`, ver hilo.js) y su respuesta lleva un
 * `blob` con el GeoJSON para MapLibre, que así no pasa por el hilo principal
 * (menos `preparar`, que solo va leyendo los archivos):
 * - capa: una capa de la capa base sin lo que cae dentro de unas zonas de
 *   geografía (zonas.js). Con el mar del mundo, que tiene unos 60 000 vértices,
 *   son de 0,1 a 0,5 s;
 * - rios: los ríos de la capa base, también sin lo de dentro de las zonas, en
 *   curva (curvas.js) y más finos hacia su fuente (remates.js);
 * - propios: los ríos y los uadis de los datos, igual, y en `nombres` las líneas
 *   de sus nombres (los datos llegan antes, en un mensaje sin respuesta,
 *   {propios});
 * - nombres: las líneas de los nombres de los ríos y los lagos de la capa base;
 * - bocas: las desembocaduras de todos ellos en un año, y entre qué años valen;
 * - curso: el camino por los ríos y los canales entre dos puntos, para dibujar
 *   una ruta que los sigue (dibujo.js; su respuesta son los puntos, sin blob).
 *
 * Una capa se pide siempre con todo lo que hace falta para rehacerla, {clave,
 * datos, zonas}: la dirección de su GeoJSON (los de base/, o los blobs del mar de
 * cada época que arma costas.js), las geometrías de las zonas que la cortan, y
 * una clave distinta para cada caso. Lo último que se ha leído y calculado se
 * guarda, porque al mover el deslizador se pide una y otra vez.
 */

import { lineasEnCurva } from './curvas.js';
import { Hilo } from './hilo.js';
import { cajaDe, cajasSeTocan, poligonosDe } from './recorte.js';
import { Agua, Orilla, afinar, bocas, loQueQueda, porTierra } from './remates.js';
import { Plano, caminoPorLineas } from './trazos.js';
import { prepararZonas, restarColeccion } from './zonas.js';

const LEIDAS = 6, CAPAS = 8, RIOS = 2; // cuántas cosas de cada clase se guardan
const LEJOS_DEL_AGUA = 4;  // km: un río que empieza más cerca del mar o de un lago no nace ahí: es un final que no llega
const EN_EL_BORDE = 0.1;   // km: a menos de esto del borde de una zona, un río de la capa base está cortado
const JUNTO_AL_BORDE = 2;  // km: lo mismo para los de los datos, que no siempre empiezan justo en él
const JUNTO_A_OTRO = 1.5;  // km: un río de los datos que acaba más cerca de uno de la capa base es su afluente, o él mismo

/** Lo último que se ha leído o calculado: como mucho, `cuantas` cosas, y se olvida la usada hace más. */
class Memoria {
  constructor(cuantas) {
    this.cuantas = cuantas;
    this.cosas = new Map();
  }

  async de(clave, hacer) {
    const cosa = this.cosas.has(clave) ? this.cosas.get(clave) : await hacer();
    this.cosas.delete(clave);
    this.cosas.set(clave, cosa);
    if (this.cosas.size > this.cuantas) this.cosas.delete(this.cosas.keys().next().value);
    return cosa;
  }
}

const base = ruta => new URL(`../base/${ruta}`, import.meta.url).href;
const coleccion = features => ({ type: 'FeatureCollection', features });
const comoBlob = geojson => new Blob([JSON.stringify(geojson)], { type: 'application/json' });
const seVe = anio => ({ properties: { desde, hasta } }) => (desde ?? -Infinity) <= anio && anio < (hasta ?? Infinity);
const deTipo = tipo => f => f.properties.tipo === tipo;
const fechasDe = rasgos => [...new Set(rasgos.flatMap(({ properties: { desde, hasta } }) => [desde, hasta]).filter(Number.isFinite))];
const lineasDe = ({ type, coordinates }) => (type === 'LineString' ? [coordinates] : coordinates);

export class Aguas {
  constructor() {
    this.leidas = new Memoria(LEIDAS);
    this.capas = new Memoria(CAPAS);
    this.rasgosDeRios = new Memoria(RIOS);
    this.orillas = new WeakMap(); // rasgo → Orilla
    this.misDatos = null;         // {rios, canales, aguas, zonas}: los de los datos
    this.misRios = null;          // y ya calculados
  }

  atender({ propios, hacer, ...datos }) {
    if (propios) { this.misDatos = propios; this.misRios = null; return undefined; }
    return this[hacer](datos);
  }

  leer(direccion) {
    return this.leidas.de(direccion, async () => {
      const r = await fetch(direccion);
      if (!r.ok) throw new Error(`${direccion}: ${r.status}`);
      return r.json();
    });
  }

  /** Una capa de la capa base sin lo de dentro de las zonas (su GeoJSON). */
  resto({ clave, datos, zonas }) {
    return zonas.length ? this.capas.de(clave, async () => restarColeccion(await this.leer(datos), prepararZonas(zonas))) : this.leer(datos);
  }

  /** Los polígonos de unos rasgos, para las cuentas de remates.js. */
  orillasDe(rasgos, tierra = false) {
    return rasgos.map(f => {
      if (!this.orillas.has(f)) this.orillas.set(f, new Orilla(poligonosDe(f.geometry).flat()));
      return { orilla: this.orillas.get(f), tierra };
    });
  }

  /** Toda el agua de la capa base, la de cualquier año: un río no nace junto a ella. */
  async deSiempre() {
    this.siempre ??= new Agua([...(await this.leer(base('fisica/oceano.geojson'))).features,
      ...(await this.leer(base('aguas/costas.geojson'))).features.filter(deTipo('mar')),
      ...(await this.leer(base('aguas/lagos.geojson'))).features].flatMap(f => this.orillasDe([f])));
    return this.siempre;
  }

  // ── Los trabajos ──

  /** Lee lo que hace falta siempre. */
  async preparar() {
    await Promise.all([this.deSiempre(), this.leer(base('aguas/rios.geojson'))]);
    return {};
  }

  async capa(capa) { return { blob: comoBlob(await this.resto(capa)) }; }

  async rios(capa) { return { blob: comoBlob((await this.riosBase(capa)).dibujo) }; }

  async propios() {
    const { lineas, dibujo } = await this.riosPropios(), conNombre = f => Object.entries(f.properties).some(([k, v]) => v && k.startsWith('nombre_'));
    const nombres = await this.enTierra([...juntarTramos(lineas).filter(conNombre), ...(this.misDatos?.canales || []).filter(conNombre)]);
    return { blob: comoBlob(dibujo), nombres: comoBlob(coleccion(nombres)), fechas: fechasDe(nombres) };
  }

  /**
   * Los nombres de los ríos y los lagos de la capa base, cada uno en los años en que existe. `otros`: los que traen los
   * datos, por la id de su río o su lago ([id, [{desde, hasta, textos}]]), que sustituyen a los de la capa base.
   * También las fechas de cada fuente, para sus relojes, y las ids que hay, para avisar de una mal escrita.
   */
  async nombres({ rios, lagos, otros }) {
    const { lineas } = await this.riosBase(rios), deLosDatos = new Map(otros), features = [];
    const dePieza = clase => f => ({ ...f, properties: { ...f.properties, clase } });
    for (const f of [...juntarTramos(lineas).map(dePieza('rio')), ...(await this.resto(lagos)).features.map(dePieza('lago'))]) {
      if (!f.properties.id || !f.properties.nombre_en) continue; // los tramos de la prehistoria no llevan nombre
      const { desde = -Infinity, hasta = Infinity } = f.properties;
      for (const nombre of deLosDatos.get(f.properties.id) || [{ desde, hasta, textos: {} }]) {
        const [d, h] = [Math.max(desde, nombre.desde), Math.min(hasta, nombre.hasta)];
        if (d < h) features.push({ ...f, properties: { ...f.properties, ...nombre.textos, desde: d, hasta: h } });
      }
    }
    const nombres = await this.enTierra(features), todos = await Promise.all(['rios', 'lagos'].map(n => this.leer(base(`aguas/${n}.geojson`))));
    return {
      blob: comoBlob(coleccion(nombres)), ids: [...new Set(todos.flatMap(c => c.features.map(f => f.properties.id)))],
      fechas: { aguas: fechasDe(nombres), rios: fechasDe(todos[0].features), lagos: fechasDe(todos[1].features) },
    };
  }

  /** Las líneas de unos nombres sin lo que queda bajo el mar de cada época (el de las costas locales y el de los datos): ahí no se escriben. */
  async enTierra(rasgos) {
    const mares = [...(await this.leer(base('aguas/costas.geojson'))).features, ...(this.misDatos?.aguas || [])].filter(deTipo('mar'))
      .map(f => ({ desde: f.properties.desde ?? -Infinity, hasta: f.properties.hasta ?? Infinity, ...this.orillasDe([f])[0] }));
    return rasgos.flatMap(f => {
      if (!f.geometry.type.endsWith('LineString')) return [f];
      const lineas = lineasDe(f.geometry), caja = cajaDe(lineas), desde = f.properties.desde ?? -Infinity, hasta = f.properties.hasta ?? Infinity;
      const entra = agua => lineas.some(linea => { const [trozo, otro] = porTierra(linea, agua); return !trozo || otro || trozo.moja.some(Boolean); });
      const suyos = mares.filter(m => m.desde < hasta && desde < m.hasta && m.orilla.toca(caja) && entra(new Agua([m])));
      if (!suyos.length) return [f];
      // De fecha en fecha: lo que queda de la línea con los mares de entonces.
      const fechas = [...new Set([desde, hasta, ...suyos.flatMap(m => [m.desde, m.hasta]).filter(t => desde < t && t < hasta)])].sort((a, b) => a - b);
      return fechas.slice(1).flatMap((h, i) => {
        const d = fechas[i], agua = new Agua(suyos.filter(m => m.desde <= d && h <= m.hasta));
        const coordinates = lineas.flatMap(linea => porTierra(linea, agua).map(t => t.puntos));
        return coordinates.length ? [{ type: 'Feature', properties: { ...f.properties, desde: d, hasta: h }, geometry: { type: 'MultiLineString', coordinates } }] : [];
      });
    });
  }

  /** Los ríos de la capa base: {lineas (de curvas.js), dibujo (el GeoJSON para el mapa)}. */
  riosBase(capa) {
    return this.rasgosDeRios.de(capa.clave, async () => {
      const agua = await this.deSiempre(), bordes = this.bordesDe(capa.zonas);
      // Para el dibujo sobran los nombres, que van aparte.
      const props = ({ id, rango, ancho, k, desde, hasta }) => ({ id, rango, ancho, k, desde, hasta });
      return dibujar(await this.resto(capa), props, p => !bordes.cerca(p, EN_EL_BORDE) && !agua.junto(p, LEJOS_DEL_AGUA));
    });
  }

  /** Los ríos y los uadis de los datos: {lineas, dibujo}. */
  async riosPropios() {
    if (this.misRios) return this.misRios;
    const datos = this.misDatos || { rios: [], canales: [], aguas: [], zonas: [] }, { rios } = datos;
    if (!rios.length) return (this.misRios = { lineas: [], dibujo: coleccion([]) });
    const agua = await this.deSiempre(), suya = new Agua(this.orillasDe(datos.aguas)), bordes = this.bordesDe(datos.zonas);
    // Los de la capa base que se ven junto a ellos en algún momento: sin los de dentro de las zonas, que los sustituyen.
    const deLaBase = await this.leer(base('aguas/rios.geojson')), quedan = datos.zonas.length ? restarColeccion(deLaBase, prepararZonas(datos.zonas)) : deLaBase;
    const vecinos = new Orilla(quedan.features.flatMap(f => lineasDe(f.geometry)));
    const props = ({ id, tipo, zmin, ancho, k, desde, hasta }) => ({ id, tipo, zmin, ancho, k, desde, hasta });
    const hechos = dibujar(coleccion(rios), props,
      p => !bordes.cerca(p, JUNTO_AL_BORDE) && !vecinos.cerca(p, JUNTO_A_OTRO) && !suya.junto(p, LEJOS_DEL_AGUA) && !agua.junto(p, LEJOS_DEL_AGUA));
    if (this.misDatos === datos || !this.misDatos) this.misRios = hechos; // si entre tanto han llegado otros, estos ya no valen
    return hechos;
  }

  bordesDe(zonas) { return new Orilla(zonas.flatMap(z => poligonosDe(z).flat())); }

  /**
   * Las desembocaduras en un año, con el mar y los ríos que se ven entonces:
   * `oceano`, `locales` (las costas locales) y `rios`, las capas de la capa base.
   */
  async bocas({ anio, oceano, locales, rios }) {
    const visibles = seVe(anio), { lineas } = await this.riosBase(rios), propios = await this.riosPropios();
    const costas = (await this.resto(locales)).features, mares = (this.misDatos?.aguas || []).filter(deTipo('mar'));
    // En el orden en que se pintan (mapa.js).
    const agua = new Agua([...this.orillasDe((await this.resto(oceano)).features), ...this.orillasDe(costas.filter(deTipo('mar')).filter(visibles)),
      ...this.orillasDe(mares.filter(visibles)), ...this.orillasDe(costas.filter(deTipo('tierra')).filter(visibles), true)]);
    const todas = [...lineas, ...propios.lineas].filter(({ rasgo: { properties: p }, trazo }) => trazo.length > 1 && p.tipo !== 'uadi');
    const ahora = todas.filter(l => visibles(l.rasgo)).map(({ rasgo: { properties: p }, trazo, atado }) => ({
      puntos: trazo, atado: [Boolean(atado.antes), Boolean(atado.despues)], id: p.id, ancho: p.ancho || 0, k: p.k || 1 / Math.cos(trazo[0][1] * Math.PI / 180),
      clase: p.tipo ? 3 : p.rango <= 4 ? 1 : 2, zmin: p.zmin || 0,
    }));
    const bordes = [[this.bordesDe(rios.zonas), EN_EL_BORDE], [this.bordesDe(this.misDatos?.zonas || []), JUNTO_AL_BORDE]];
    const rasgos = bocas(ahora, agua, p => bordes.some(([borde, km]) => borde.cerca(p, km)));
    // Hasta que otro río u otra costa empiece o acabe, son estas.
    const fechas = fechasDe([...todas.map(l => l.rasgo), ...costas, ...mares]);
    return { blob: comoBlob(coleccion(rasgos)), desde: Math.max(-Infinity, ...fechas.filter(f => f <= anio)), hasta: Math.min(Infinity, ...fechas.filter(f => f > anio)) };
  }

  /**
   * El camino más corto entre `a` y `b` ([lon, lat]) por los ríos, los uadis y los canales que se ven en un año. Los dos
   * tienen que caer a menos de `radio` píxeles de alguno, en el zoom que se da; con `solo`, basta con el sitio del río
   * más cercano a `a`.
   * @returns {{puntos: number[][]|null}}
   */
  async curso({ anio, rios, a, b, zoom, radio, solo = false }) {
    const visibles = seVe(anio), propios = await this.riosPropios();
    // Un río puede dar un buen rodeo entre dos puntos: se mira en una caja bastante mayor que la suya.
    const lejos = solo ? 1 : Math.max(3, Math.hypot(a[0] - b[0], a[1] - b[1])), caja = cajaDe([[a, b]]).map((x, i) => x + (i < 2 ? -lejos : lejos));
    const canales = (this.misDatos?.canales || []).flatMap(f => lineasDe(f.geometry).map(trazo => ({ rasgo: f, trazo })));
    const lineas = [...(await this.riosBase(rios)).lineas, ...propios.lineas, ...canales]
      .filter(({ rasgo, trazo }) => trazo.length > 1 && visibles(rasgo) && cajasSeTocan(cajaDe([trazo]), caja)).map(l => l.trazo);
    // Los puntos, con más detalle del que se ve en este zoom: también se mirará más de cerca.
    const detalle = Math.max(zoom + 2, 7), plano = new Plano(a, detalle), k = 2 ** (detalle - zoom);
    return { puntos: caminoPorLineas(lineas, a, solo ? a : b, plano, radio * k, 2 * k) };
  }
}

/**
 * Unos ríos listos para el mapa: en curva y más finos hacia su fuente.
 * @param {object} rios  una colección de líneas
 * @param {(propiedades: object) => object} props  las que necesita el mapa
 * @param {(p: number[]) => boolean} esFuente  (ver afinar, en remates.js)
 */
function dibujar(rios, props, esFuente) {
  const partes = lineasEnCurva(rios), lineas = partes.flat().filter(Boolean);
  const afinado = afinar(lineas.filter(l => l.rasgo.properties.tipo !== 'uadi'), esFuente);
  const features = [];
  rios.features.forEach(({ properties }, i) => {
    const coordinates = (partes[i] || []).map(loQueQueda).filter(puntos => puntos?.length > 1);
    if (coordinates.length) features.push({ type: 'Feature', properties: props(properties), geometry: { type: 'MultiLineString', coordinates } });
  });
  for (const { linea, props: suyas, type, coordinates } of afinado) {
    features.push({ type: 'Feature', properties: { ...props(linea.rasgo.properties), ...suyas }, geometry: { type, coordinates } });
  }
  return { lineas, dibujo: coleccion(features) };
}

/**
 * Los ríos de rios.geojson vienen partidos en tramos, uno por cada anchura
 * (herramientas/anchura_rios.py), y con un nombre en cada uno se repetirían:
 * para escribirlos se juntan otra vez, en curva, los tramos seguidos que solo se
 * distinguen en ella.
 */
function juntarTramos(lineas) {
  const grupos = new Map();
  for (const { rasgo, trazo } of lineas) {
    const { ancho, k, ...props } = rasgo.properties; // eslint-disable-line no-unused-vars
    const clave = JSON.stringify(props);
    if (!grupos.has(clave)) grupos.set(clave, { type: 'Feature', properties: props, geometry: { type: 'MultiLineString', coordinates: [] } });
    const { coordinates } = grupos.get(clave).geometry, ultima = coordinates[coordinates.length - 1], fin = ultima?.[ultima.length - 1];
    if (fin && fin[0] === trazo[0][0] && fin[1] === trazo[0][1]) for (const p of trazo.slice(1)) ultima.push(p);
    else coordinates.push([...trazo]);
  }
  return [...grupos.values()];
}

const aguas = new Aguas();
/** Lo que hace el hilo con cada mensaje (también el principal, si no hay otro; ver hilo.js). */
export const atender = mensaje => aguas.atender(mensaje);

let hilo = null;
/** El hilo del agua, para quien le pida algo (uno para todos: comparten lo que guarda). */
export const hiloDeAguas = () => (hilo ??= new Hilo(new URL('./aguas-hilo.js', import.meta.url), atender, 'Ríos y costas'));
