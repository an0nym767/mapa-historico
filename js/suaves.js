/**
 * Áreas de borde suave: un color que se va difuminando en el borde, en lugar
 * de acabar en una línea. Así se pintan las áreas de bioma de los datos
 * (areas-bioma.js), que pasan poco a poco a la vegetación de alrededor, y los
 * pantanos de la geografía de detalle (pantanos.js).
 *
 * Como las manchas difusas de los elementos (manchas.js), cada área es una
 * imagen georreferenciada: su forma, pintada en un canvas en la proyección de
 * Mercator y desenfocada. El desenfoque se hace aquí, con tres medias
 * seguidas (casi una campana de Gauss), y no con el filtro del canvas, que no
 * todos los navegadores aplican (Firefox para Android no lo hacía). Cada
 * imagen se pinta la primera vez que hace falta.
 *
 * Una forma que cruza el antimeridiano no puede ser una imagen: quien la pinta
 * la deja con su borde de siempre (ver sePuede).
 */

const RAD = Math.PI / 180;
const GRADO = 111.32;       // km de un grado de latitud
const LADO = 2048;          // lado mayor de una imagen, en píxeles
const POR_SIGMA = 2.5;      // píxeles por cada «difuminado»: de sobra para algo suave, también al ampliarlo
const KM_MINIMO = 0.3, KM_MAXIMO = 25; // entre cuánto y cuánto se difumina un borde si no se dice

const mercator = lat => Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, lat)) * RAD / 2));
const poligonosDe = ({ type, coordinates }) => (type === 'Polygon' ? [coordinates] : type === 'MultiPolygon' ? coordinates : []);

/** Lo ancha que es un área, de media (km): el doble de su superficie entre su perímetro (en una franja, su anchura). */
function anchuraMedia(geometria) {
  let superficie = 0, perimetro = 0;
  for (const poligono of poligonosDe(geometria)) {
    for (const [k, anillo] of poligono.entries()) {
      let s = 0;
      for (let i = 1; i < anillo.length; i++) {
        const [[x0, y0], [x1, y1]] = [anillo[i - 1], anillo[i]];
        const c = Math.cos((y0 + y1) / 2 * RAD);
        s += (x1 - x0) * c * (y0 + y1) / 2;
        perimetro += Math.hypot((x1 - x0) * c, y1 - y0);
      }
      superficie += (k ? -1 : 1) * Math.abs(s);
    }
  }
  return perimetro ? 2 * Math.max(0, superficie) / perimetro * GRADO : 0;
}

/**
 * Cuánto se difumina el borde de un área, en km (la desviación típica de la
 * campana; de lado a lado, la transición mide unas tres veces eso). Lo dice su
 * propiedad «difusa» («no»: nada) o, si no, sale de lo ancha que es: `parte` de
 * su anchura media, para que un valle estrecho no se quede pálido.
 */
export function kmDeBorde(geometria, difusa, parte) {
  if (String(difusa ?? '').trim() === 'no') return 0;
  const km = Number(String(difusa ?? '').replace(',', '.'));
  if (km > 0) return Math.min(km, 500);
  return Math.max(KM_MINIMO, Math.min(KM_MAXIMO, parte * anchuraMedia(geometria)));
}

/** La caja [oeste, sur, este, norte] de la imagen de un área: la suya y sitio para el difuminado. */
function cajaDe(geometria, km) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [exterior] of poligonosDe(geometria)) for (const [x, y] of exterior) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const margen = 3 * km / GRADO, k = Math.max(0.05, Math.cos((y0 + y1) / 2 * RAD));
  return [x0 - margen / k, Math.max(-85, y0 - margen), x1 + margen / k, Math.min(85, y1 + margen)];
}

/** ¿Puede ser una imagen? (Una que cruza el antimeridiano, o que da media vuelta al mundo, no.) */
export function sePuede(geometria, km) {
  const [x0, y0, x1, y1] = cajaDe(geometria, km);
  return km > 0 && x0 >= -180 && x1 <= 180 && x1 - x0 <= 180 && y1 > y0;
}

/** Desenfoca una capa de valores (un Uint16Array, que puede quedar cambiado) con tres medias seguidas en cada dirección. */
export function desenfocarCapa(valores, ancho, alto, sigma) {
  // Los radios de las tres medias que juntas hacen una campana de esa desviación típica.
  const w = Math.sqrt(4 * sigma * sigma + 1);
  const bajo = Math.max(1, Math.floor(w) - (Math.floor(w) % 2 ? 0 : 1));
  const m = Math.round((12 * sigma * sigma - 3 * bajo * bajo - 12 * bajo - 9) / (-4 * bajo - 4));
  const radios = [0, 1, 2].map(k => ((k < m ? bajo : bajo + 2) - 1) / 2);
  let a = valores, b = new Uint16Array(ancho * alto);
  const columnas = new Float64Array(ancho);
  for (const r of radios) {
    if (r < 1) continue;
    const n = 2 * r + 1;
    // De lado a lado; fuera de la imagen no hay nada (tiene margen).
    for (let y = 0; y < alto; y++) {
      const fila = y * ancho;
      let suma = 0;
      for (let x = 0; x < Math.min(r, ancho); x++) suma += a[fila + x];
      for (let x = 0; x < ancho; x++) {
        if (x + r < ancho) suma += a[fila + x + r];
        if (x - r - 1 >= 0) suma -= a[fila + x - r - 1];
        b[fila + x] = suma / n;
      }
    }
    [a, b] = [b, a];
    // De arriba abajo, con todas las columnas a la vez (por filas, como está la memoria).
    columnas.fill(0);
    for (let y = 0; y < Math.min(r, alto); y++) for (let x = 0; x < ancho; x++) columnas[x] += a[y * ancho + x];
    for (let y = 0; y < alto; y++) {
      const entra = (y + r) * ancho, sale = (y - r - 1) * ancho, fila = y * ancho;
      const [hayEntra, haySale] = [y + r < alto, y - r - 1 >= 0];
      for (let x = 0; x < ancho; x++) {
        if (hayEntra) columnas[x] += a[entra + x];
        if (haySale) columnas[x] -= a[sale + x];
        b[fila + x] = columnas[x] / n;
      }
    }
    [a, b] = [b, a];
  }
  return a;
}

/**
 * La imagen de un área: {url, coordenadas} para una fuente «image» de
 * MapLibre. El color es siempre el mismo; lo que se difumina es su opacidad.
 */
export async function imagenSuave(geometria, color, km) {
  const [x0, y0, x1, y1] = cajaDe(geometria, km);
  const [arriba, abajo] = [mercator(y1), mercator(y0)];
  const c = Math.cos((y0 + y1) / 2 * RAD);
  const [anchoKm, altoKm] = [(x1 - x0) * GRADO * c, (arriba - abajo) / RAD * GRADO * c];
  const escala = Math.min(POR_SIGMA / km, LADO / Math.max(anchoKm, altoKm)); // píxeles por km
  const [w, h] = [anchoKm, altoKm].map(l => Math.max(8, Math.round(l * escala)));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.beginPath();
  for (const poligono of poligonosDe(geometria)) {
    for (const anillo of poligono) {
      anillo.forEach(([lon, lat], i) => ctx[i ? 'lineTo' : 'moveTo']((lon - x0) / (x1 - x0) * w, (arriba - mercator(lat)) / (arriba - abajo) * h));
      ctx.closePath();
    }
  }
  ctx.fill('evenodd');
  const imagen = ctx.getImageData(0, 0, w, h);
  const alfa = new Uint16Array(w * h);
  for (let i = 0; i < alfa.length; i++) alfa[i] = imagen.data[4 * i + 3] * 256;
  const suave = desenfocarCapa(alfa, w, h, km * escala);
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  for (let i = 0; i < suave.length; i++) {
    imagen.data[4 * i] = r; imagen.data[4 * i + 1] = g; imagen.data[4 * i + 2] = b;
    imagen.data[4 * i + 3] = Math.round(suave[i] / 256);
  }
  ctx.putImageData(imagen, 0, 0);
  const blob = await new Promise((resolve, reject) => canvas.toBlob(x => (x ? resolve(x) : reject(new Error('toBlob'))), 'image/png'));
  return { url: URL.createObjectURL(blob), coordenadas: [[x0, y1], [x1, y1], [x1, y0], [x0, y0]] };
}

export class Suaves {
  /**
   * @param map  el mapa de MapLibre
   * @param {string} prefijo  de las ids de sus fuentes y capas
   * @param {string} antesDe  capa debajo de la que van
   * @param {() => void} [alCambiar]  cuando hay imágenes nuevas en el mapa
   */
  constructor(map, prefijo, antesDe, alCambiar) {
    Object.assign(this, { map, prefijo, antesDe, alCambiar });
    this.areas = [];
    this.siguiente = 0;
  }

  /**
   * Las áreas que hay que pintar, de abajo arriba: {geometria, color, km, zmin
   * (desde qué zoom) y presencia: t => su opacidad en el año t (de 0 a 1)}.
   * Las que ya estaban (la misma geometría, color y difuminado) no se rehacen.
   */
  poner(areas) {
    const antes = this.areas;
    this.areas = areas.map(({ geometria, color, km, zmin = 0, presencia }) => {
      const k = antes.findIndex(a => a.geometria === geometria && a.color === color && a.km === km && a.zmin === zmin);
      const area = k < 0 ? { geometria, color, km, zmin, capa: null, url: null, opacidad: null } : antes.splice(k, 1)[0];
      return Object.assign(area, { presencia });
    });
    antes.forEach(a => this.quitar(a));
    // El orden de las capas es el de la lista.
    for (const area of this.areas) if (area.capa) this.map.moveLayer(area.capa, this.antesDe);
    this.actualizar(this.anio);
  }

  quitar(area) {
    if (area.capa) { this.map.removeLayer(area.capa); this.map.removeSource(area.capa); }
    if (area.url) URL.revokeObjectURL(area.url);
    area.capa = area.url = null;
  }

  /** ¿Está ya en el mapa la imagen de esta geometría? */
  lista(geometria) { return this.areas.some(a => a.geometria === geometria && a.capa); }

  /** El año del deslizador: la opacidad de cada una; las que se ven por primera vez se pintan. */
  actualizar(t) {
    this.anio = t;
    if (t === undefined) return;
    for (const area of this.areas) {
      const opacidad = Math.round(area.presencia(t) * 1000) / 1000;
      if (opacidad > 0 && !area.capa) area.falta = true;
      if (!area.capa || opacidad === area.opacidad) continue;
      area.opacidad = opacidad;
      this.map.setPaintProperty(area.capa, 'raster-opacity', opacidad);
      this.map.setLayoutProperty(area.capa, 'visibility', opacidad > 0 ? 'visible' : 'none');
    }
    this.pintar();
  }

  /** Pinta las que faltan, de una en una, para no parar el mapa. */
  async pintar() {
    if (this.pintando) return;
    this.pintando = true;
    let nuevas = 0;
    try {
      for (let area; (area = this.areas.find(a => a.falta && !a.capa));) {
        area.falta = false;
        await new Promise(resolve => setTimeout(resolve, 0));
        const { url, coordenadas } = await imagenSuave(area.geometria, area.color, area.km);
        const k = this.areas.indexOf(area);
        if (k < 0) { URL.revokeObjectURL(url); continue; } // entre tanto han cambiado los datos
        area.url = url;
        area.capa = `${this.prefijo}-${this.siguiente++}`;
        area.opacidad = Math.round(area.presencia(this.anio) * 1000) / 1000;
        this.map.addSource(area.capa, { type: 'image', url, coordinates: coordenadas });
        const encima = this.areas.slice(k + 1).find(a => a.capa)?.capa || this.antesDe;
        this.map.addLayer({ id: area.capa, type: 'raster', source: area.capa, minzoom: area.zmin, layout: { visibility: area.opacidad > 0 ? 'visible' : 'none' },
                            paint: { 'raster-opacity': area.opacidad, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, encima);
        nuevas++;
      }
    } catch (error) {
      console.warn('Áreas de borde suave: no se pudo pintar una', error);
    } finally {
      this.pintando = false;
    }
    if (nuevas) this.alCambiar?.();
  }
}
