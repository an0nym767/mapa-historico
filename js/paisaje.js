/**
 * Paisaje: los biomas de Beyer, Krapp y Manica (2020) como fondo del mapa
 * (ver base/biomas/FUENTES.md). Es la vegetación natural que permitía el
 * clima de cada época según un modelo, en 72 mapas de celdas de 0,5° (cada
 * 2000 años hasta hace 22 000 años y cada 1000 desde entonces).
 *
 * Los datos (base/biomas/biomas.bin.gz, ~1 MB) solo se descargan al encender
 * la capa. Cada mapa se pinta en un canvas en la proyección de Mercator (la de
 * las imágenes de MapLibre), con los colores de los grupos de biomas y los
 * bordes suavizados (paisaje-celdas.js; se pinta, y se hace el PNG, en otro
 * hilo: paisaje-pintor.js), y se pone como una imagen georreferenciada debajo de las
 * fronteras. Para que los cambios no sean a saltos, hay dos imágenes, la del
 * mapa anterior al año y la del siguiente, y la de encima se va haciendo opaca
 * entre los dos.
 *
 * La costa la pone el mar de la capa base, que va encima: antes de pintar, las
 * celdas de mar junto a la tierra toman el bioma de su vecina, para que los
 * biomas lleguen siempre hasta la costa del mapa (las celdas son de unos
 * 55 km). El hielo no se pinta aquí: lo pone la capa de hielo (hielo.js).
 *
 * Encima van las áreas de bioma de los datos (areas-bioma.js), con los biomas
 * del modelo o con los de config/biomas.csv, que no salen de él.
 */

import { SIN_GRUPO, desenfocar, mercator, pintarMapa, posicionesMercator, prepararCeldas } from './paisaje-celdas.js';
import { Ultimo } from './ultimo.js';
import { Texturas } from './texturas.js';
import { AreasBioma } from './areas-bioma.js';
import { mercX, mercY } from './rejilla.js';
import { empezar, terminar } from './ocupado.js';

const ANCHO = 2880;              // píxeles de la imagen para 360° (cuatro por celda)
const NORTE = 85.0511;           // la proyección de Mercator llega hasta aquí
const MAX_IMAGENES = 8;          // imágenes ya pintadas que se guardan
const ATRIBUCION = '<a href="https://doi.org/10.1038/s41597-020-0552-1" target="_blank" rel="noopener">Biomas: Beyer, Krapp &amp; Manica (2020)</a>';
const CAPAS = ['paisaje-a', 'paisaje-b', 'paisaje-atribucion'];

/** Mezcla de dos colores #rrggbb (`a` del primero y el resto del segundo), como [r, g, b]. */
function mezclarColor(color, fondo, a) {
  const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  const [x, y] = [rgb(color), rgb(fondo)];
  return x.map((v, i) => Math.round(v * a + y[i] * (1 - a)));
}

/** Una imagen transparente de 1 píxel, para las fuentes antes de tener la de verdad. */
function pixelTransparente() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  return canvas.toDataURL('image/png');
}

export class Paisaje {
  /**
   * @param maplibregl  la biblioteca (para el protocolo de las parcelas, areas-bioma.js)
   * @param map  el mapa de MapLibre
   * @param {string} base  URL de la app (donde está base/biomas/)
   * @param {string} antesDe  capa debajo de la que van las imágenes
   * @param {string} colorTierra  color de la tierra del mapa, para mezclar los de los biomas
   */
  constructor(maplibregl, map, base, antesDe, colorTierra) {
    this.map = map;
    this.base = base;
    this.antesDe = antesDe;
    this.colorTierra = colorTierra;
    this.activo = false;
    this.conTexturas = true;   // las texturas de cerca (texturas.js), si se quieren
    this.imagenes = new Map(); // paso → URL de la imagen pintada
    this.par = null;           // [paso de abajo, paso de encima] que se ven
    this.anio = null;          // el último año pedido (también mientras se descargan los datos)
    this.grupos = [];          // los biomas: los del modelo y, detrás, los de config/biomas.csv ({id, color, nombre, textura})
    this.areas = new AreasBioma(maplibregl, map, antesDe);
    this.deLosDatos = { areas: [], biomas: [] };
    this.imagenesUltimo = new Ultimo(() => this.ponerImagenes(), 'biomas'); // pinta y pone el último par pedido
  }

  /** Descarga los datos (una vez); mientras, el indicador de carga del deslizador lo dice. */
  async cargar() {
    if (this.datos) return;
    empezar('biomas');
    try {
      const [indice, comprimido] = await Promise.all([
        fetch(`${this.base}base/biomas/indice.json`).then(r => { if (!r.ok) throw new Error(`indice.json: ${r.status}`); return r.json(); }),
        fetch(`${this.base}base/biomas/biomas.bin.gz`).then(r => { if (!r.ok) throw new Error(`biomas.bin.gz: ${r.status}`); return r.arrayBuffer(); }),
      ]);
      // Si el servidor ya lo ha descomprimido por el camino (Content-Encoding), no empieza por la firma de gzip.
      const bytes = new Uint8Array(comprimido);
      const esGzip = bytes[0] === 0x1f && bytes[1] === 0x8b;
      const crudo = esGzip
        ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
        : comprimido;
      this.indice = indice;
      this.datos = new Uint8Array(crudo);
      const { filas, columnas, sur } = indice.rejilla;
      if (this.datos.length !== indice.anios.length * filas * columnas) throw new Error('biomas.bin.gz no tiene el tamaño esperado');
      // Grupo de cada clase y color de cada grupo (mezclado con el papel del mapa), como enteros RGBA para el canvas.
      this.grupoDe = new Uint8Array(256).fill(SIN_GRUPO);
      indice.clases.forEach((clase, codigo) => { if (clase.grupo !== null) this.grupoDe[codigo] = clase.grupo; });
      // Celdas rellenadas al importar (hielo del modelo y tierra que estaba al aire): relleno + grupo, sin clase exacta.
      if (indice.relleno !== undefined) indice.grupos.forEach((_, g) => { this.grupoDe[indice.relleno + g] = g; });
      this.colorDe = new Uint32Array(indice.grupos.length);
      indice.grupos.forEach((grupo, i) => {
        const [r, g, b] = mezclarColor(grupo.color, this.colorTierra, 0.85);
        this.colorDe[i] = (255 << 24) | (b << 16) | (g << 8) | r; // en memoria: R, G, B, A
      });
      this.grupoHielo = indice.grupos.findIndex(g => g.id === 'hielo');
      this.prepararAreas();
      this.sur = Math.max(sur, -NORTE);
      this.alto = Math.round(ANCHO * (mercator(NORTE) - mercator(this.sur)) / (2 * Math.PI));
      this.pintor = this.crearPintor();
    } finally {
      terminar('biomas');
    }
  }

  /** El hilo que pinta los mapas (si el navegador no puede, se pintan en este). */
  crearPintor() {
    try {
      const pintor = new Worker(new URL('./paisaje-pintor.js', import.meta.url), { type: 'module' });
      pintor.postMessage({ tipo: 'datos', rejilla: this.indice.rejilla, datos: this.datos, grupoDe: this.grupoDe, grupoHielo: this.grupoHielo,
                           colorDe: this.colorDe, ancho: ANCHO, alto: this.alto, norte: NORTE, sur: this.sur });
      this.esperando = new Map(); // paso → [resolve, reject]
      pintor.onmessage = ({ data }) => {
        const promesa = this.esperando.get(data.paso);
        this.esperando.delete(data.paso);
        promesa?.[0](data.png || data.pixeles); // el PNG ya hecho o, si allí no se puede, los píxeles
      };
      pintor.onerror = error => {
        console.warn('Biomas: el hilo de pintar falló; se pinta en el principal', error);
        for (const [, [, reject]] of this.esperando) reject(error);
        this.esperando.clear();
        this.pintor = null;
      };
      return pintor;
    } catch (error) {
      console.warn('Biomas: sin hilo para pintar', error);
      return null;
    }
  }

  /** Un mapa pintado en el otro hilo (o en este, si no hay): el PNG (un Blob) o sus píxeles (un Uint32Array). */
  pixeles(paso) {
    if (!this.pintor) {
      const { filas, columnas } = this.indice.rejilla;
      const celdas = prepararCeldas(this.datos.subarray(paso * filas * columnas, (paso + 1) * filas * columnas), this.indice.rejilla, this.grupoDe, this.grupoHielo);
      const pixeles = pintarMapa(celdas, this.indice.rejilla, posicionesMercator(this.indice.rejilla, ANCHO, this.alto, NORTE, this.sur), this.colorDe);
      return Promise.resolve(desenfocar(pixeles, ANCHO, this.alto));
    }
    if (!this.esperando.has(paso)) {
      const promesa = new Promise((resolve, reject) => this.esperando.set(paso, [resolve, reject]));
      this.esperando.get(paso).push(promesa);
      this.pintor.postMessage({ tipo: 'pintar', paso });
    }
    return this.esperando.get(paso)[2];
  }

  /** Enciende o apaga la capa. */
  async poner(activo, t) {
    this.activo = activo;
    this.anio = t;
    if (!activo) {
      for (const capa of CAPAS) if (this.map.getLayer(capa)) this.map.setLayoutProperty(capa, 'visibility', 'none');
      this.areas.poner(false);
      this.texturas?.poner(false);
      return;
    }
    await this.cargar();
    if (!this.activo) return; // se apagó mientras se descargaba
    const coordenadas = [[-180, NORTE], [180, NORTE], [180, this.sur], [-180, this.sur]];
    if (!this.map.getSource('paisaje-a')) {
      for (const capa of ['paisaje-a', 'paisaje-b']) {
        // Una imagen transparente de 1 píxel hasta que esté pintada la de verdad.
        this.map.addSource(capa, { type: 'image', url: pixelTransparente(), coordinates: coordenadas });
        this.map.addLayer({ id: capa, type: 'raster', source: capa, paint: { 'raster-opacity': capa === 'paisaje-a' ? 1 : 0, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, this.antesDe);
      }
      // Las fuentes de imagen no llevan atribución: va en una fuente vacía con una capa invisible, que se ve con los biomas.
      this.map.addSource('paisaje-atribucion', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: ATRIBUCION });
      this.map.addLayer({ id: 'paisaje-atribucion', type: 'fill', source: 'paisaje-atribucion', paint: { 'fill-opacity': 0 } }, this.antesDe);
    }
    for (const capa of CAPAS) this.map.setLayoutProperty(capa, 'visibility', 'visible');
    // Las áreas de bioma de los datos y las texturas de cerca (texturas.js), encima de los colores.
    this.areas.setParcelas(this.conTexturas);
    this.areas.poner(true);
    this.texturas ??= new Texturas(this.map, this, this.antesDe);
    this.texturas.poner(this.conTexturas);
    this.par = null;
    this.actualizar(this.anio); // el de ahora: puede haber cambiado mientras se descargaban
  }

  /** Enciende o apaga las texturas de cerca (solo se ven con los biomas). */
  setTexturas(encendidas) {
    this.conTexturas = encendidas;
    this.areas.setParcelas(encendidas);
    if (this.activo && this.texturas) this.texturas.poner(encendidas);
  }

  /**
   * Las áreas de bioma de los datos (modelo.biomas) y los biomas de la
   * configuración (cfg.biomas): se guardan y, si los del modelo ya están
   * descargados, se ponen.
   */
  setAreas(areas, biomas) {
    if (this.deLosDatos.areas === areas && this.deLosDatos.biomas === biomas) return; // los mismos datos (al ocultar un elemento)
    this.deLosDatos = { areas, biomas };
    if (!this.datos) return;
    this.prepararAreas();
    if (this.texturas) { this.texturas.ponerImagenes(); this.texturas.puntos.pedir(); }
  }

  /** Las áreas donde los biomas no ponen sus signos, porque llevan otros (los pantanos, Area de area.js). */
  tapar(areas) {
    if (!areas.length && !this.areas.tapan.length) return;
    this.areas.tapan = areas;
    if (this.activo) this.texturas?.puntos.pedir();
  }

  prepararAreas() {
    const { areas, biomas } = this.deLosDatos;
    this.grupos = [...this.indice.grupos.map(g => ({ ...g, textura: g.id })), ...biomas];
    const hex = rgb => `#${rgb.map(v => v.toString(16).padStart(2, '0')).join('')}`;
    this.areas.setAreas(areas, this.grupos, color => hex(mezclarColor(color, this.colorTierra, 0.85)));
  }

  /** Los mapas que tocan en el año t y cuánto se ve el de encima. */
  actualizar(t) {
    this.anio = t;
    if (!this.activo || !this.datos) return;
    const anios = this.indice.anios;
    let k = anios.findLastIndex(a => a <= t);
    let f = 0;
    if (k < 0) k = 0;
    else if (k < anios.length - 1) f = (t - anios[k]) / (anios[k + 1] - anios[k]);
    const siguiente = Math.min(k + 1, anios.length - 1);
    this.map.setPaintProperty('paisaje-b', 'raster-opacity', siguiente === k ? 0 : Math.max(0, Math.min(1, f)));
    this.areas.actualizar(t);
    this.texturas?.actualizar([k, siguiente]);
    if (this.par && this.par[0] === k && this.par[1] === siguiente) return;
    this.par = [k, siguiente];
    this.imagenesUltimo.pedir();
  }

  /**
   * Pinta (si hace falta) y pone las imágenes del par de mapas que toca. Manda
   * lo último (ver ultimo.js): si al mover el deslizador se pasa por varios
   * pares mientras se pinta uno, los de en medio no se pintan.
   */
  async ponerImagenes() {
    const par = this.par;
    if (!par || !this.activo) return;
    try {
      const [a, b] = await Promise.all([this.imagen(par[0]), this.imagen(par[1])]);
      if (this.par !== par || !this.activo) return; // ya toca otro par: lo pone la vuelta siguiente
      this.map.getSource('paisaje-a')?.updateImage({ url: a });
      this.map.getSource('paisaje-b')?.updateImage({ url: b });
    } catch (error) {
      console.warn('Biomas: no se pudo pintar el mapa', error);
    }
  }

  /** URL de la imagen del mapa número `paso` (se pinta la primera vez). */
  async imagen(paso) {
    if (this.imagenes.has(paso)) {
      const url = this.imagenes.get(paso);
      this.imagenes.delete(paso);
      this.imagenes.set(paso, url); // la más reciente, al final
      return url;
    }
    const url = URL.createObjectURL(await this.pintar(paso));
    this.imagenes.set(paso, url);
    while (this.imagenes.size > MAX_IMAGENES) {
      const [viejo, urlVieja] = this.imagenes.entries().next().value;
      if (this.par?.includes(viejo)) break;
      URL.revokeObjectURL(urlVieja);
      this.imagenes.delete(viejo);
    }
    return url;
  }

  /** Un mapa pintado en Mercator (ya desenfocado, ver desenfocar()) como PNG. */
  async pintar(paso) {
    const pintado = await this.pixeles(paso);
    if (pintado instanceof Blob) return pintado; // el otro hilo ya ha hecho el PNG
    const canvas = document.createElement('canvas');
    canvas.width = ANCHO;
    canvas.height = this.alto;
    canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pintado.buffer), ANCHO, this.alto), 0, 0);
    return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/png'));
  }

  /** Las celdas preparadas (prepararCeldas) del mapa número `paso`, para las texturas. */
  celdasDe(paso) {
    const { filas, columnas } = this.indice.rejilla;
    return prepararCeldas(this.datos.subarray(paso * filas * columnas, (paso + 1) * filas * columnas), this.indice.rejilla, this.grupoDe, this.grupoHielo);
  }

  /** Nombre del bioma en un punto y el año t (o null si ahí no hay datos), en el idioma pedido. */
  biomaEn(lon, lat, t, idioma) {
    if (!this.datos) return null;
    const { filas, columnas, norte, oeste, paso } = this.indice.rejilla;
    const anios = this.indice.anios;
    const k = Math.max(0, anios.findLastIndex(a => a <= t));
    const siguiente = Math.min(k + 1, anios.length - 1);
    const cerca = siguiente !== k && t - anios[k] > (anios[siguiente] - anios[k]) / 2 ? siguiente : k;
    const fila = Math.floor((norte - lat) / paso), columna = Math.floor((lon - oeste) / paso);
    if (fila < 0 || fila >= filas || columna < 0 || columna >= columnas) return null;
    const codigo = this.datos[cerca * filas * columnas + fila * columnas + columna];
    const clase = this.indice.clases[codigo];
    let g = clase ? clase.grupo : null, nombreClase = null;
    if (g === null || g === this.grupoHielo) {
      // Mar, hielo o celda rellenada al importar: lo que se ha pintado ahí (el bioma vecino), sin la clase exacta.
      if (this.celdasCerca?.[0] !== cerca) {
        this.celdasCerca = [cerca, prepararCeldas(this.datos.subarray(cerca * filas * columnas, (cerca + 1) * filas * columnas), this.indice.rejilla, this.grupoDe, this.grupoHielo)];
      }
      g = this.celdasCerca[1][fila * columnas + columna];
      if (g === SIN_GRUPO) return null;
    } else {
      nombreClase = clase.nombre[idioma] || clase.nombre.en;
    }
    const grupo = this.indice.grupos[g];
    return { grupo: grupo.nombre[idioma] || grupo.nombre.en, clase: nombreClase, color: grupo.color, anio: anios[cerca] };
  }

  /** El grupo del hielo, para el aviso de un punto con hielo (lo pinta hielo.js): {grupo, color}. */
  hielo(idioma) {
    const grupo = this.indice?.grupos[this.grupoHielo];
    return grupo ? { grupo: grupo.nombre[idioma] || grupo.nombre.en, color: grupo.color } : null;
  }

  /**
   * El área de bioma de los datos que se ve en un punto del mapa (`punto`, el
   * mismo en píxeles) en el año del deslizador, si hay alguna: {grupo, color,
   * datos (sus propiedades) y fase: 'extiende', 'retira' o null}.
   */
  areaEn({ lng, lat }, punto, idioma) {
    const area = this.datos && this.areas.visibleEn(mercX(lng), mercY(lat), punto);
    if (!area) return null;
    const { nombre, color, id } = this.grupos[area.grupo];
    const fase = this.anio < area.pleno_desde ? 'extiende' : this.anio >= area.pleno_hasta ? 'retira' : null;
    return { grupo: nombre[idioma] || nombre.en || id, color, datos: area.feature?.properties || {}, fase };
  }

  /** Los biomas, para la leyenda: [{nombre, color}] en el idioma pedido. Los que no salen del modelo, solo si hay áreas suyas en los datos. */
  leyenda(idioma) {
    const { length } = this.indice?.grupos || [];
    return this.grupos.filter((g, i) => i < length || this.areas.areas.some(a => a.grupo === i))
      .map(g => ({ nombre: g.nombre[idioma] || g.nombre.en || g.id, color: g.color }));
  }
}
