/**
 * Vista previa de un paquete de actualización (.zip): lo aplica en memoria
 * sobre los datos que se están viendo, sin guardar nada, para ver cómo queda
 * en el mapa antes de subirlo al repositorio de datos.
 *
 * Sigue las mismas reglas que herramientas/aplicar_paquete.py del repositorio
 * de datos: cada tabla del paquete trae una columna «accion» (alta, cambio o
 * baja); un «cambio» solo toca las celdas que trae rellenas y un «-» vacía la
 * celda; la baja de un elemento se lleva sus paneles, textos, geometrías,
 * fuentes, relaciones e imágenes. Lo que no cuadra se anota como problema y la
 * vista previa sigue con el resto; la comprobación completa la hace el script
 * al aplicar el paquete.
 *
 * El mismo motor (Aplicacion) pone por encima de los datos los paquetes que se
 * han añadido a este dispositivo (js/mis-paquetes.js) y los cambios hechos en él
 * (js/cambios.js): así se ven tal como quedarán al subirlos.
 */

import { csvToObjects, filasACsv, parseCsv } from './csv.js';
import { tipoPorExtension } from './datos.js';
import { Aviso, Fallo } from './fallos.js';
import { leerZip, sinCarpetaRaiz } from './zip.js';

/**
 * Cada tabla, con las columnas que identifican una fila y, en `comunes`, las de los textos que pueden ser uno para todos
 * los idiomas (`nota`) o ir en cada uno (`nota_es`, `nota_en`…, desde el esquema 14).
 */
export const TABLAS = {
  elementos: { ruta: 'contenido/elementos.csv', clave: ['id'] },
  paneles: { ruta: 'contenido/paneles.csv', clave: ['elemento_id', 'panel_id'] },
  relaciones: { ruta: 'contenido/relaciones.csv', clave: ['origen', 'destino', 'tipo'] },
  fuentes: { ruta: 'contenido/fuentes.csv', clave: ['elemento_id', 'orden'], comunes: ['referencia', 'nota'] },
  imagenes: { ruta: 'contenido/imagenes.csv', clave: ['archivo'], comunes: ['autor', 'licencia'] },
  lugares: { ruta: 'base/propio/lugares.csv', clave: ['id'] },
  nombres: { ruta: 'base/propio/nombres.csv', clave: ['objeto_id', 'desde'] },
  relieve: { ruta: 'base/propio/relieve.csv', clave: ['id'] },
};
const GEOJSON = { geometrias: 'contenido/geometrias.geojson', fronteras: 'base/propio/fronteras.geojson', geografia: 'base/propio/geografia.geojson' };
const ACCIONES = ['alta', 'cambio', 'baja'];
const VACIAR = '-';
const claveDe = (columnas, fila) => columnas.map(c => fila[c] || '').join(' / ');

/** Los datos de siempre, con los archivos del paquete por encima. */
export class FuenteSuperpuesta {
  constructor(base, archivos, borrados) {
    this.base = base;
    this.archivos = archivos; // ruta → texto o Uint8Array
    this.borrados = borrados; // rutas (o carpetas acabadas en /) que el paquete borra
  }

  borrado(ruta) {
    // «carpeta/» borra todo lo que hay dentro; «panel.» borra los textos del panel en todos los idiomas.
    return [...this.borrados].some(b => ruta === b || ((b.endsWith('/') || b.endsWith('.')) && ruta.startsWith(b)));
  }

  async text(ruta) {
    if (this.archivos.has(ruta)) {
      const valor = this.archivos.get(ruta);
      return typeof valor === 'string' ? valor : new TextDecoder().decode(valor);
    }
    return this.borrado(ruta) ? null : this.base.text(ruta);
  }

  async blob(ruta) {
    if (this.archivos.has(ruta)) return new Blob([this.archivos.get(ruta)], { type: tipoPorExtension(ruta) });
    return this.borrado(ruta) ? null : this.base.blob(ruta);
  }
}

const enTexto = datos => (typeof datos === 'string' ? datos : new TextDecoder().decode(datos)).replace(/^\ufeff/, '');

/**
 * Lee un paquete (.zip), sin aplicarlo.
 * @param {File|Blob} archivo
 * @returns {Promise<{nombre, archivos: Map, cabecera: object, altas: [string, string][]}>}
 *   `archivos`: su contenido, por su ruta dentro de él; `cabecera`: lo que dice paquete.csv (la descripción, en
 *   `descripcion` y, desde la 0.19.3, también en cada idioma); `altas`: lo que añade, de qué tabla y con qué clave
 */
export async function leerPaquete(archivo, nombre = archivo.name || '') {
  const archivos = sinCarpetaRaiz(await leerZip(await archivo.arrayBuffer()));
  if (!archivos.has('paquete.csv')) throw new Fallo('paquete.sin_cabecera');
  const cabecera = Object.fromEntries(csvToObjects(enTexto(archivos.get('paquete.csv'))).map(f => [f.clave, f.valor]));
  const altas = [];
  for (const [tabla, { clave }] of Object.entries(TABLAS)) {
    if (archivos.has(`${tabla}.csv`)) altas.push(...csvToObjects(enTexto(archivos.get(`${tabla}.csv`))).filter(f => f.accion === 'alta').map(f => [tabla, claveDe(clave, f)]));
  }
  for (const [archivo, capa] of [...Object.keys(GEOJSON).map(c => [c, c]), ['agua', 'geografia']]) {
    let rasgos = [];
    try { rasgos = archivos.has(`${archivo}.geojson`) ? JSON.parse(enTexto(archivos.get(`${archivo}.geojson`))).features || [] : []; } catch { /* lo dice aplicarPaquete */ }
    altas.push(...rasgos.filter(f => f.properties?.accion === 'alta').map(f => [capa, f.properties.id]));
  }
  return { nombre, archivos, cabecera, altas };
}

/**
 * Aplica un paquete (leerPaquete) sobre `fuenteBase`, sin guardar nada.
 * @returns {Promise<{fuente, cabecera, cuenta: {alta, cambio, baja}, problemas: (Aviso|string)[], tocados: {elemento, panel}[], cambiaAlgo: () => Promise<boolean>}>}
 *   `tocados`: elementos (y paneles) que el paquete añade o cambia, en orden, para enseñarlos; `cambiaAlgo`: si los
 *   datos con él son distintos de los de antes.
 */
export async function aplicarPaquete({ archivos, cabecera }, fuenteBase) {
  const texto = ruta => (archivos.has(ruta) ? enTexto(archivos.get(ruta)) : null);
  const aplicacion = new Aplicacion(fuenteBase);
  for (const nombre of Object.keys(TABLAS)) {
    const t = texto(`${nombre}.csv`);
    if (t !== null) await aplicacion.tabla(nombre, t);
  }
  for (const nombre of Object.keys(GEOJSON)) {
    const t = texto(`${nombre}.geojson`);
    if (t !== null) await aplicacion.geojson(nombre, t);
  }
  // agua.geojson (paquetes de antes del esquema 6): es la geografía de detalle.
  if (texto('agua.geojson') !== null) await aplicacion.geojson('geografia', texto('agua.geojson'));
  for (const [ruta, contenido] of archivos) {
    if (ruta.startsWith('relieve/')) aplicacion.archivos.set(`base/propio/${ruta}`, contenido); // las teselas de una región
    if (ruta.startsWith('textos/') || ruta.startsWith('imagenes/')) {
      aplicacion.archivos.set(`contenido/${ruta}`, contenido);
      aplicacion.borrados.delete(`contenido/${ruta}`);
      const texto = ruta.match(/^textos\/([^/]+)\/([^/.]+)\./); // textos/<elemento>/<panel>.<idioma>.md
      if (texto) aplicacion.tocar(texto[1], texto[2]);
    }
  }
  return {
    fuente: new FuenteSuperpuesta(fuenteBase, aplicacion.resultado(), aplicacion.borrados),
    cabecera,
    cuenta: aplicacion.cuenta,
    problemas: aplicacion.problemas,
    tocados: aplicacion.tocados,
    cambiaAlgo: async () => {
      if (aplicacion.distinto) return true;
      for (const [ruta, contenido] of aplicacion.archivos) if (!await esIgual(contenido, await fuenteBase.blob(ruta))) return true;
      return false;
    },
  };
}

/** Si un archivo de un paquete (su texto o sus bytes) es el que hay en los datos (un Blob, o null). */
async function esIgual(contenido, blob) {
  if (!blob) return false;
  const nuevo = typeof contenido === 'string' ? new TextEncoder().encode(contenido) : contenido;
  if (blob.size !== nuevo.length) return false;
  const viejo = new Uint8Array(await blob.arrayBuffer());
  return nuevo.every((x, i) => x === viejo[i]);
}

/** Las tablas y los GeoJSON de una fuente, en memoria, con las altas, los cambios y las bajas que se les van aplicando. */
export class Aplicacion {
  constructor(base) {
    this.base = base;
    this.tablas = new Map(); // nombre → {cabecera, filas}
    this.features = new Map(); // nombre → lista de features
    this.archivos = new Map();
    this.borrados = new Set();
    this.cuenta = { alta: 0, cambio: 0, baja: 0 };
    this.problemas = [];
    this.tocados = [];
    this.distinto = false; // si algo ha cambiado de verdad (un «cambio» puede dejarlo todo como estaba)
  }

  /** Cuántas de unas altas ([tabla o capa, clave]) están ya en los datos. */
  async cuantasEstan(altas) {
    const hay = new Map();
    for (const donde of new Set(altas.map(([d]) => d))) {
      hay.set(donde, new Set(donde in GEOJSON ? (await this.cargarFeatures(donde)).map(f => f.properties?.id)
        : (await this.cargarTabla(donde)).filas.map(f => claveDe(TABLAS[donde].clave, f))));
    }
    return altas.filter(([donde, clave]) => hay.get(donde).has(clave)).length;
  }

  /** Anota un elemento (y panel) que el paquete añade o cambia. */
  tocar(elemento, panel = '') {
    if (!elemento || this.tocados.some(t => t.elemento === elemento && t.panel === panel)) return;
    this.tocados.push({ elemento, panel });
  }

  async cargarTabla(nombre) {
    if (!this.tablas.has(nombre)) {
      const texto = await this.base.text(TABLAS[nombre].ruta);
      const [cabecera = []] = texto ? parseCsv(texto) : [];
      this.tablas.set(nombre, { cabecera: cabecera.map(c => c.trim()), filas: texto ? csvToObjects(texto) : [] });
    }
    return this.tablas.get(nombre);
  }

  async cargarFeatures(nombre) {
    if (!this.features.has(nombre)) {
      const texto = await this.base.text(GEOJSON[nombre]);
      this.features.set(nombre, texto ? JSON.parse(texto).features || [] : []);
    }
    return this.features.get(nombre);
  }

  /** El texto de un archivo tal como está ahora: el ya cambiado, nada si se borró o el de la fuente. */
  async leer(ruta) {
    return new FuenteSuperpuesta(this.base, this.archivos, this.borrados).text(ruta);
  }

  /** Aplica una tabla de un paquete (el texto del .csv, con su columna «accion»). */
  async tabla(nombre, texto) {
    const [cabecera = []] = parseCsv(texto);
    return this.filas(nombre, cabecera.map(c => c.trim()).filter(c => c !== 'accion'), csvToObjects(texto));
  }

  /** Aplica unas filas, cada una con su «accion». `columnas`: las que traen, por si alguna es nueva en la tabla. */
  async filas(nombre, columnas, filas) {
    const { clave } = TABLAS[nombre];
    const actual = await this.cargarTabla(nombre);
    for (const columna of columnas) if (!actual.cabecera.includes(columna)) actual.cabecera.push(columna);
    for (const fila of filas) {
      const id = claveDe(clave, fila);
      const mal = (que, datos) => this.problemas.push(new Aviso('dato.fila_id', { archivo: `${nombre}.csv`, fila: fila._fila ?? '?', id, que: new Fallo(que, datos) }));
      const accion = fila.accion;
      if (!ACCIONES.includes(accion)) { mal('paquete.accion', { accion }); continue; }
      const existente = actual.filas.find(f => clave.every(c => (f[c] || '') === (fila[c] || '')));
      if (accion === 'alta') {
        if (existente) { mal('paquete.ya_existe'); continue; }
        const nueva = {};
        for (const c of actual.cabecera) nueva[c] = fila[c] || '';
        actual.filas.push(nueva);
        this.distinto = true;
      } else if (accion === 'cambio') {
        if (!existente) { mal('paquete.no_existe'); continue; }
        for (const [c, valor] of Object.entries(fila)) {
          if (c === 'accion' || c === '_fila' || clave.includes(c) || !valor) continue;
          const nuevo = valor === VACIAR ? '' : valor;
          if ((existente[c] || '') !== nuevo) this.distinto = true;
          existente[c] = nuevo;
        }
      } else {
        if (!existente) { mal('paquete.no_existe'); continue; }
        actual.filas.splice(actual.filas.indexOf(existente), 1);
        this.distinto = true;
        await this.cascada(nombre, existente);
      }
      if (accion !== 'baja') {
        if (nombre === 'elementos') this.tocar(fila.id);
        else if (nombre === 'paneles') this.tocar(fila.elemento_id, fila.panel_id);
        else if (nombre === 'relaciones') this.tocar(fila.origen);
        else if (nombre === 'fuentes' || nombre === 'imagenes') this.tocar(fila.elemento_id);
      }
      this.cuenta[accion]++;
    }
  }

  async cascada(nombre, fila) {
    const quitar = async (tabla, condicion) => {
      const t = await this.cargarTabla(tabla);
      const quitadas = t.filas.filter(condicion);
      t.filas = t.filas.filter(f => !condicion(f));
      return quitadas;
    };
    if (nombre === 'elementos') {
      const id = fila.id;
      await quitar('paneles', f => f.elemento_id === id);
      await quitar('fuentes', f => f.elemento_id === id);
      await quitar('relaciones', f => f.origen === id || f.destino === id);
      for (const imagen of await quitar('imagenes', f => f.elemento_id === id)) this.borrados.add(`contenido/${imagen.archivo}`);
      const features = await this.cargarFeatures('geometrias');
      this.features.set('geometrias', features.filter(x => x.properties?.elemento_id !== id));
      this.borrados.add(`contenido/textos/${id}/`);
    } else if (nombre === 'paneles') {
      this.borrados.add(`contenido/textos/${fila.elemento_id}/${fila.panel_id}.`);
    } else if (nombre === 'imagenes') {
      this.borrados.add(`contenido/${fila.archivo}`);
    } else if (nombre === 'lugares') {
      await quitar('nombres', f => f.objeto_id === fila.id);
    } else if (nombre === 'relieve') {
      this.borrados.add(`base/propio/relieve/${fila.id}.zip`);
    }
  }

  /** Aplica un GeoJSON de un paquete (su texto), con la «accion» de cada rasgo entre sus propiedades. */
  async geojson(nombre, texto) {
    let nuevas;
    try {
      nuevas = JSON.parse(texto).features || [];
    } catch (error) {
      this.problemas.push(new Aviso('dato.archivo', { archivo: `${nombre}.geojson`, que: new Fallo('dato.geojson', { detalle: error.message }) }));
      return;
    }
    await this.rasgos(nombre, nuevas);
  }

  async rasgos(nombre, nuevas) {
    if (!nuevas.length) return;
    const features = await this.cargarFeatures(nombre);
    for (const feature of nuevas) {
      const props = { ...(feature.properties || {}) };
      const accion = props.accion;
      delete props.accion;
      const mal = (que, datos) => this.problemas.push(new Aviso('dato.forma', { archivo: `${nombre}.geojson`, id: props.id, que: new Fallo(que, datos) }));
      const existente = features.find(x => x.properties?.id === props.id);
      if (accion === 'alta') {
        if (existente) { mal('paquete.ya_existe'); continue; }
        features.push({ ...feature, properties: props });
        this.distinto = true;
        if (nombre === 'geometrias') this.tocar(props.elemento_id);
      } else if (accion === 'cambio') {
        if (!existente) { mal('paquete.no_existe'); continue; }
        const antes = JSON.stringify([existente.properties, existente.geometry]);
        existente.properties = { ...(existente.properties || {}) };
        for (const [c, valor] of Object.entries(props)) {
          if (valor === VACIAR) delete existente.properties[c];
          else if (valor !== '' && valor != null) existente.properties[c] = valor;
        }
        if (feature.geometry) existente.geometry = feature.geometry;
        if (JSON.stringify([existente.properties, existente.geometry]) !== antes) this.distinto = true;
        if (nombre === 'geometrias') this.tocar(existente.properties.elemento_id);
      } else if (accion === 'baja') {
        if (!existente) { mal('paquete.no_existe'); continue; }
        features.splice(features.indexOf(existente), 1);
        this.distinto = true;
      } else {
        mal('paquete.accion', { accion });
        continue;
      }
      this.cuenta[accion]++;
    }
  }

  /** Las tablas y los GeoJSON cambiados, ya escritos, más los textos e imágenes del paquete. */
  resultado() {
    const salida = new Map(this.archivos);
    for (const [nombre, { cabecera, filas }] of this.tablas) salida.set(TABLAS[nombre].ruta, filasACsv(cabecera, filas));
    for (const [nombre, features] of this.features) salida.set(GEOJSON[nombre], JSON.stringify({ type: 'FeatureCollection', features }));
    return salida;
  }
}
