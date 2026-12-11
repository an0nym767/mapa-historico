/**
 * Paisaje: los biomas de Beyer, Krapp y Manica (2020) como fondo del mapa
 * (ver base/biomas/FUENTES.md). Es la vegetación natural que permitía el
 * clima de cada época según un modelo, en 72 mapas de celdas de 0,5° (cada
 * 2000 años hasta hace 22 000 años y cada 1000 desde entonces).
 *
 * Los datos (base/biomas/biomas.bin.gz, ~1 MB) solo se descargan al encender
 * la capa. Cada mapa se pinta en un canvas en la proyección de Mercator (la de
 * las imágenes de MapLibre), con los colores de los grupos de biomas, y se
 * pone como una imagen georreferenciada debajo de las fronteras. Para que los
 * cambios no sean a saltos, hay dos imágenes, la del mapa anterior al año y la
 * del siguiente, y la de encima se va haciendo opaca entre los dos.
 *
 * La costa la pone el mar de la capa base, que va encima: antes de pintar, las
 * celdas de mar junto a la tierra toman el bioma de su vecina, para que los
 * biomas lleguen siempre hasta la costa actual (las celdas son de unos 55 km).
 */

const ANCHO = 1440;              // píxeles de la imagen para 360° (dos por celda)
const NORTE = 85.0511;           // la proyección de Mercator llega hasta aquí
const DILATAR = 3;               // celdas que se extiende la tierra sobre el mar antes de pintar
const MAX_IMAGENES = 8;          // imágenes ya pintadas que se guardan
const ATRIBUCION = '<a href="https://doi.org/10.1038/s41597-020-0552-1" target="_blank" rel="noopener">Biomas: Beyer, Krapp &amp; Manica (2020)</a>';
const CAPAS = ['paisaje-a', 'paisaje-b', 'paisaje-atribucion'];

const RAD = Math.PI / 180;
const mercator = lat => Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2));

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
   * @param map  el mapa de MapLibre
   * @param {string} base  URL de la app (donde está base/biomas/)
   * @param {string} antesDe  capa debajo de la que van las imágenes
   * @param {string} colorTierra  color de la tierra del mapa, para mezclar los de los biomas
   */
  constructor(map, base, antesDe, colorTierra) {
    this.map = map;
    this.base = base;
    this.antesDe = antesDe;
    this.colorTierra = colorTierra;
    this.activo = false;
    this.imagenes = new Map(); // paso → URL de la imagen pintada
    this.par = null;           // [paso de abajo, paso de encima] que se ven
    this.turno = 0;            // para descartar imágenes que llegan tarde
  }

  /** Descarga los datos (una vez). */
  async cargar() {
    if (this.datos) return;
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
    const { filas, columnas } = indice.rejilla;
    if (this.datos.length !== indice.anios.length * filas * columnas) throw new Error('biomas.bin.gz no tiene el tamaño esperado');
    // Color de cada clase (el de su grupo, mezclado con el papel del mapa), como enteros RGBA para el canvas.
    this.colores = new Uint32Array(256);
    indice.clases.forEach((clase, codigo) => {
      if (clase.grupo === null) return;
      const [r, g, b] = mezclarColor(indice.grupos[clase.grupo].color, this.colorTierra, 0.85);
      this.colores[codigo] = (255 << 24) | (b << 16) | (g << 8) | r; // en memoria: R, G, B, A
    });
    // Qué fila y columna de la rejilla corresponde a cada fila y columna de la imagen.
    const { norte, sur, oeste, este, paso } = indice.rejilla;
    this.alto = Math.round(ANCHO * (mercator(NORTE) - mercator(Math.max(sur, -NORTE))) / (2 * Math.PI));
    this.sur = Math.max(sur, -NORTE);
    this.filaDe = new Int32Array(this.alto);
    for (let y = 0; y < this.alto; y++) {
      const m = mercator(NORTE) - (y + 0.5) / this.alto * (mercator(NORTE) - mercator(this.sur));
      const lat = Math.atan(Math.sinh(m)) / RAD;
      const fila = Math.floor((norte - lat) / paso);
      this.filaDe[y] = fila >= 0 && fila < filas ? fila : -1;
    }
    this.columnaDe = new Int32Array(ANCHO);
    for (let x = 0; x < ANCHO; x++) {
      const lon = oeste + (x + 0.5) / ANCHO * (este - oeste);
      this.columnaDe[x] = Math.min(columnas - 1, Math.max(0, Math.floor((lon - oeste) / paso)));
    }
  }

  /** Enciende o apaga la capa. */
  async poner(activo, t) {
    this.activo = activo;
    if (!activo) {
      for (const capa of CAPAS) if (this.map.getLayer(capa)) this.map.setLayoutProperty(capa, 'visibility', 'none');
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
    this.par = null;
    this.actualizar(t);
  }

  /** Los mapas que tocan en el año t y cuánto se ve el de encima. */
  actualizar(t) {
    if (!this.activo || !this.datos) return;
    const anios = this.indice.anios;
    let k = anios.findLastIndex(a => a <= t);
    let f = 0;
    if (k < 0) k = 0;
    else if (k < anios.length - 1) f = (t - anios[k]) / (anios[k + 1] - anios[k]);
    const siguiente = Math.min(k + 1, anios.length - 1);
    this.map.setPaintProperty('paisaje-b', 'raster-opacity', siguiente === k ? 0 : Math.max(0, Math.min(1, f)));
    if (this.par && this.par[0] === k && this.par[1] === siguiente) return;
    this.par = [k, siguiente];
    const turno = ++this.turno;
    Promise.all([this.imagen(k), this.imagen(siguiente)]).then(([a, b]) => {
      if (turno !== this.turno || !this.activo) return;
      this.map.getSource('paisaje-a')?.updateImage({ url: a });
      this.map.getSource('paisaje-b')?.updateImage({ url: b });
    }).catch(error => console.warn('Biomas: no se pudo pintar el mapa', error));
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

  /** Pinta un mapa en un canvas de Mercator y lo devuelve como PNG. */
  pintar(paso) {
    const { filas, columnas } = this.indice.rejilla;
    const celdas = dilatar(this.datos.subarray(paso * filas * columnas, (paso + 1) * filas * columnas), filas, columnas, this.indice.sinDato, DILATAR);
    const imagen = new ImageData(ANCHO, this.alto);
    const pixeles = new Uint32Array(imagen.data.buffer);
    for (let y = 0; y < this.alto; y++) {
      const fila = this.filaDe[y];
      if (fila < 0) continue;
      const base = fila * columnas;
      for (let x = 0; x < ANCHO; x++) pixeles[y * ANCHO + x] = this.colores[celdas[base + this.columnaDe[x]]];
    }
    const crudo = document.createElement('canvas');
    crudo.width = ANCHO;
    crudo.height = this.alto;
    crudo.getContext('2d').putImageData(imagen, 0, 0);
    // Un poco desenfocado: las celdas no se ven como cuadros y los biomas pasan de uno a otro con suavidad.
    const canvas = document.createElement('canvas');
    canvas.width = ANCHO;
    canvas.height = this.alto;
    const ctx = canvas.getContext('2d');
    ctx.filter = 'blur(1.2px)';
    ctx.drawImage(crudo, 0, 0);
    return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/png'));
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
    if (!clase || clase.grupo === null) return null;
    const grupo = this.indice.grupos[clase.grupo];
    return { grupo: grupo.nombre[idioma] || grupo.nombre.en, clase: clase.nombre[idioma] || clase.nombre.en, color: grupo.color, anio: anios[cerca] };
  }

  /** Los grupos de biomas, para la leyenda: [{nombre, color}] en el idioma pedido. */
  leyenda(idioma) {
    return (this.indice?.grupos || []).map(g => ({ nombre: g.nombre[idioma] || g.nombre.en, color: g.color }));
  }
}

/**
 * Las celdas sin dato (mar, lagos) junto a la tierra toman el valor de una
 * vecina, `veces` veces: así los biomas llegan hasta la costa del mapa, que
 * no es la de esta rejilla de celdas grandes. La rejilla da la vuelta al mundo.
 */
function dilatar(capa, filas, columnas, sinDato, veces) {
  let actual = capa.slice();
  for (let v = 0; v < veces; v++) {
    const siguiente = actual.slice();
    for (let f = 0; f < filas; f++) {
      for (let c = 0; c < columnas; c++) {
        const i = f * columnas + c;
        if (actual[i] !== sinDato) continue;
        const vecinas = [
          f > 0 ? actual[i - columnas] : sinDato,
          f < filas - 1 ? actual[i + columnas] : sinDato,
          actual[f * columnas + (c + columnas - 1) % columnas],
          actual[f * columnas + (c + 1) % columnas],
        ];
        for (const valor of vecinas) {
          if (valor !== sinDato) { siguiente[i] = valor; break; }
        }
      }
    }
    actual = siguiente;
  }
  return actual;
}
