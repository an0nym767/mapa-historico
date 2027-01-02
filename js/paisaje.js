/**
 * Paisaje: los biomas de Beyer, Krapp y Manica (2020) como fondo del mapa
 * (ver base/biomas/FUENTES.md). Es la vegetación natural que permitía el
 * clima de cada época según un modelo, en 72 mapas de celdas de 0,5° (cada
 * 2000 años hasta hace 22 000 años y cada 1000 desde entonces).
 *
 * Los datos (base/biomas/biomas.bin.gz, ~1 MB) solo se descargan al encender
 * la capa. Cada mapa se pinta en un canvas en la proyección de Mercator (la de
 * las imágenes de MapLibre), con los colores de los grupos de biomas y los
 * bordes suavizados (paisaje-celdas.js; se pinta en otro hilo:
 * paisaje-pintor.js), y se pone como una imagen georreferenciada debajo de las
 * fronteras. Para que los cambios no sean a saltos, hay dos imágenes, la del
 * mapa anterior al año y la del siguiente, y la de encima se ve más o menos según
 * lo cerca que esté el año del suyo. Los mapas pares van siempre debajo y los
 * impares encima: al pasar de dos mapas a los siguientes solo cambia una imagen,
 * y justo la que en ese momento no se ve. Mientras se mueve el deslizador se
 * pintan con la mitad de detalle, que cuesta cuatro veces menos.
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
import { canalesDe, mezclar } from './colores.js';
import { OPACIDAD_HIELO } from './hielo.js';
import { mercX, mercY } from './rejilla.js';
import { empezar, terminar } from './ocupado.js';

const ANCHO = 2880;              // píxeles de la imagen para 360° (cuatro por celda)
const ANCHO_DEPRISA = 1440;      // y mientras se mueve el deslizador
const FUERZA = 0.85;             // lo que pesa el color de un bioma; el resto, el papel del mapa
const NORTE = 85.0511;           // la proyección de Mercator llega hasta aquí
const ARTICULO = 'https://doi.org/10.1038/s41597-020-0552-1'; // de donde salen los biomas, para los créditos
const FUENTES = ['paisaje-a', 'paisaje-b'], CAPAS = [...FUENTES, 'paisaje-atribucion'];

const comoImagen = (pixeles, ancho) => new ImageData(new Uint8ClampedArray(pixeles.buffer), ancho);

/** Una imagen transparente de 1 píxel, para las fuentes antes de tener la de verdad. */
const pixelTransparente = () => new ImageData(1, 1);

export class Paisaje {
  /**
   * @param maplibregl  la biblioteca (para el protocolo de las parcelas, areas-bioma.js)
   * @param map  el mapa de MapLibre
   * @param {string} base  URL de la app (donde está base/biomas/)
   * @param {string} antesDe  capa debajo de la que van las imágenes
   * @param {{tierra: string, hielo: string}} colores  los del mapa: el del papel, para mezclar los de los biomas, y el del hielo (hielo.js)
   * @param signos  los signos del mapa (signos-capa.js), para las texturas
   * @param relojes  los del mapa (relojes.js), para las áreas de bioma
   * @param {() => string} credito  el texto de los créditos, en el idioma de la app
   */
  constructor(maplibregl, map, base, antesDe, colores, signos, relojes, credito) {
    this.map = map;
    this.credito = credito;
    this.signos = signos;
    this.base = base;
    this.antesDe = antesDe;
    this.colores = colores;
    this.activo = false;
    this.conTexturas = true;   // las texturas de cerca (texturas.js), si se quieren
    this.par = null;           // [paso anterior al año, paso siguiente], los que tocan
    this.deprisa = false;      // si basta con pintarlos deprisa
    this.puestas = [];         // los pasos cuyas imágenes hay en el mapa: [el par, el impar]
    this.imagenes = [];        // y esas imágenes
    this.anio = null;          // el último año pedido (también mientras se descargan los datos)
    this.grupos = [];          // los biomas: los del modelo y, detrás, los de config/biomas.csv ({id, color, nombre, textura})
    this.areas = new AreasBioma(maplibregl, map, antesDe, relojes);
    this.deLosDatos = { areas: [], biomas: [] };
    this.imagenesUltimo = new Ultimo(() => this.ponerImagenes(), 'biomas'); // pinta y pone el último par pedido
  }

  /** «Biomas: » y los autores, que enlazan a su artículo. */
  htmlCredito() {
    const [, que = '', autores] = /^([^:]*: )?(.*)$/.exec(this.credito());
    return `${que}<a href="${ARTICULO}" target="_blank" rel="noopener">${autores}</a>`;
  }

  /** El idioma de la app ha cambiado: los créditos, en el de ahora (los enseña mapa.js). */
  ponerCredito() {
    const fuente = this.map.getSource('paisaje-atribucion');
    if (fuente) fuente.attribution = this.htmlCredito();
  }

  /** Descarga los datos y prepara el otro hilo, una vez (aunque se pida otra mientras se descargan). */
  cargar() {
    return (this.cargados ??= this.descargar().catch(error => { this.cargados = null; throw error; }));
  }

  /** Mientras, el indicador de carga del deslizador lo dice. */
  async descargar() {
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
        const [r, g, b] = canalesDe(this.pintado(grupo));
        this.colorDe[i] = (255 << 24) | (b << 16) | (g << 8) | r; // en memoria: R, G, B, A
      });
      this.grupoHielo = indice.grupos.findIndex(g => g.id === 'hielo');
      this.prepararAreas();
      this.sur = Math.max(sur, -NORTE);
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
                           colorDe: this.colorDe, norte: NORTE, sur: this.sur });
      this.esperando = new Map(); // clave de una imagen (su paso y su ancho) → [resolve, reject, promesa]
      pintor.onmessage = ({ data }) => {
        const promesa = this.esperando.get(data.clave);
        this.esperando.delete(data.clave);
        if (data.error) promesa?.[1](new Error(data.error));
        else promesa?.[0](data.imagen || comoImagen(data.pixeles, Number(data.clave.split('|')[1]))); // si allí no se puede hacer la imagen, los píxeles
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

  /** Un mapa pintado en el otro hilo (o en este, si no hay), en Mercator y ya desenfocado: una imagen para MapLibre. */
  pintar(paso, ancho) {
    const alto = Math.round(ancho * (mercator(NORTE) - mercator(this.sur)) / (2 * Math.PI)), clave = `${paso}|${ancho}`;
    if (!this.pintor) {
      const { filas, columnas } = this.indice.rejilla;
      const celdas = prepararCeldas(this.datos.subarray(paso * filas * columnas, (paso + 1) * filas * columnas), this.indice.rejilla, this.grupoDe, this.grupoHielo);
      const pixeles = pintarMapa(celdas, this.indice.rejilla, posicionesMercator(this.indice.rejilla, ancho, alto, NORTE, this.sur), this.colorDe);
      return Promise.resolve(comoImagen(desenfocar(pixeles, ancho, alto), ancho));
    }
    if (!this.esperando.has(clave)) {
      const promesa = new Promise((resolve, reject) => this.esperando.set(clave, [resolve, reject]));
      this.esperando.get(clave).push(promesa);
      this.pintor.postMessage({ tipo: 'pintar', clave, paso, ancho, alto });
    }
    return this.esperando.get(clave)[2];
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
    await this.map.vuelta; // si ahora no hay mapa (ver Mapa.prepararVuelta)
    if (!this.activo) return; // se apagó mientras se descargaba
    const coordenadas = [[-180, NORTE], [180, NORTE], [180, this.sur], [-180, this.sur]];
    if (!this.map.getSource('paisaje-a')) {
      for (const capa of FUENTES) {
        // Transparente hasta que esté pintada la de verdad. Sin `url`: la imagen de una dirección, por pequeña que sea, puede llegar después y taparla.
        this.map.addSource(capa, { type: 'image', coordinates: coordenadas });
        this.map.getSource(capa).updateImage({ image: pixelTransparente() });
        this.map.addLayer({ id: capa, type: 'raster', source: capa, paint: { 'raster-opacity': capa === 'paisaje-a' ? 1 : 0, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, this.antesDe);
      }
      // Las fuentes de imagen no llevan atribución: va en una fuente vacía con una capa invisible, que se ve con los biomas.
      this.map.addSource('paisaje-atribucion', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: this.htmlCredito() });
      this.map.addLayer({ id: 'paisaje-atribucion', type: 'fill', source: 'paisaje-atribucion', paint: { 'fill-opacity': 0 } }, this.antesDe);
    }
    for (const capa of CAPAS) this.map.setLayoutProperty(capa, 'visibility', 'visible');
    // Las áreas de bioma de los datos y las texturas de cerca (texturas.js), encima de los colores.
    this.areas.setParcelas(this.conTexturas);
    this.areas.poner(true);
    this.texturas ??= new Texturas(this.signos, this, this.antesDe);
    this.texturas.poner(this.conTexturas);
    this.par = null;
    this.actualizar(this.anio); // el de ahora: puede haber cambiado mientras se descargaban
    this.fundir(this.anio);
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
    this.texturas?.ponerDatos();
  }

  prepararAreas() {
    const { areas, biomas } = this.deLosDatos;
    this.grupos = [...this.indice.grupos.map(g => ({ ...g, textura: g.id })), ...biomas];
    this.areas.setAreas(areas, this.grupos, grupo => this.pintado(grupo));
  }

  /** El color con el que se ve un bioma en el mapa: el suyo, mezclado con el papel. El hielo lo pinta hielo.js, casi siempre sobre la tundra. */
  pintado({ id, color }) {
    const { tierra, hielo } = this.colores;
    if (id !== 'hielo') return mezclar(color, tierra, FUERZA);
    return mezclar(hielo, this.pintado(this.grupos.find(g => g.id === 'tundra') || { color: tierra }), OPACIDAD_HIELO);
  }

  /** El año del deslizador: cuánto se ve la imagen de encima de las dos que hay en el mapa, y las áreas de los datos. */
  fundir(t) {
    this.anio = t;
    if (!this.activo || !this.datos) return;
    this.areas.actualizar(t);
    const [abajo, encima] = this.puestas;
    if (abajo === undefined) return;
    const [a, b] = [this.indice.anios[abajo], this.indice.anios[encima]], opacidad = Math.round(Math.max(0, Math.min(1, (t - a) / (b - a))) * 200) / 200;
    if (opacidad === this.opacidad) return;
    this.opacidad = opacidad;
    this.map.setPaintProperty('paisaje-b', 'raster-opacity', opacidad);
  }

  /** Los mapas que tocan en el año t; `deprisa`, si luego se van a pedir otra vez con todo su detalle (ver tandas.js). */
  actualizar(t, deprisa = false) {
    this.anio = t;
    if (!this.activo || !this.datos) return;
    const { anios } = this.indice, k = Math.max(0, Math.min(anios.length - 2, anios.findLastIndex(a => a <= t)));
    if (this.par?.[0] === k && (deprisa || !this.deprisa)) return;
    this.deprisa = deprisa;
    this.par = [k, k + 1];
    this.texturas?.actualizar(this.par);
    this.imagenesUltimo.pedir();
  }

  /**
   * Pinta y pone las imágenes del par de mapas que toca (las que no estén ya).
   * Manda lo último (ver ultimo.js): si al mover el deslizador se pasa por
   * varios pares mientras se pinta uno, los de en medio no se pintan.
   */
  async ponerImagenes() {
    if (!this.par || !this.activo) return;
    const suyos = [...this.par].sort((a, b) => a % 2 - b % 2), ancho = this.deprisa ? ANCHO_DEPRISA : ANCHO; // el par, debajo; el impar, encima
    const faltan = [0, 1].filter(i => suyos[i] !== this.puestas[i] || this.imagenes[i].width < ancho);
    try {
      const nuevas = await Promise.all(faltan.map(i => this.pintar(suyos[i], ancho)));
      await this.map.vuelta;
      // Las dos a la vez, y con ellas su opacidad: en el mismo fotograma.
      faltan.forEach((i, k) => {
        this.map.getSource(FUENTES[i]).updateImage({ image: nuevas[k] });
        this.imagenes[i]?.close?.(); // la de antes ya no hace falta, y son unos 24 MB
        this.imagenes[i] = nuevas[k];
      });
      this.puestas = suyos;
      this.fundir(this.anio);
    } catch (error) {
      console.warn('Biomas: no se pudo pintar el mapa', error);
    }
  }

  /** Otra vez las imágenes: MapLibre ha rehecho el mapa sin ellas (ver Mapa.reponer). */
  reponer() {
    this.areas.reponer();
    FUENTES.forEach((capa, i) => this.map.getSource(capa)?.updateImage({ image: this.imagenes[i] || pixelTransparente() }));
  }

  /** Los códigos del mapa número `paso` (una copia), para las texturas. */
  codigosDe(paso) {
    const { filas, columnas } = this.indice.rejilla;
    return this.datos.slice(paso * filas * columnas, (paso + 1) * filas * columnas);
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
    return { grupo: grupo.nombre[idioma] || grupo.nombre.en, clase: nombreClase, color: this.pintado(grupo), anio: anios[cerca] };
  }

  /** El grupo del hielo, para el aviso de un punto con hielo (lo pinta hielo.js): {grupo, color}. */
  hielo(idioma) {
    const grupo = this.indice?.grupos[this.grupoHielo];
    return grupo ? { grupo: grupo.nombre[idioma] || grupo.nombre.en, color: this.pintado(grupo) } : null;
  }

  /**
   * El área de bioma de los datos que se ve en un punto del mapa (`punto`, el
   * mismo en píxeles) en el año del deslizador, si hay alguna: {grupo, color,
   * datos (sus propiedades) y fase: 'extiende', 'retira' o null}.
   */
  areaEn({ lng, lat }, punto, idioma) {
    const area = this.datos && this.areas.visibleEn(mercX(lng), mercY(lat), punto);
    if (!area) return null;
    const grupo = this.grupos[area.grupo], { nombre, id } = grupo;
    const fase = this.anio < area.pleno_desde ? 'extiende' : this.anio >= area.pleno_hasta ? 'retira' : null;
    return { grupo: nombre[idioma] || nombre.en || id, color: this.pintado(grupo), datos: area.feature?.properties || {}, fase };
  }

  /** Los biomas, para la leyenda (leyenda.js), en el idioma pedido. Los que no salen del modelo, solo si hay áreas suyas en los datos. */
  leyenda(idioma) {
    const { length } = this.indice?.grupos || [];
    return this.grupos.filter((g, i) => i < length || this.areas.areas.some(a => a.grupo === i))
      .map(g => ({ nombre: g.nombre[idioma] || g.nombre.en || g.id, color: this.pintado(g), propio: g.color, textura: g.textura }));
  }
}
