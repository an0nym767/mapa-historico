/**
 * Configuración e idiomas.
 *
 * La app trae una configuración por defecto en su carpeta config/. La del
 * repositorio de datos manda sobre ella: los textos de la interfaz y los
 * ajustes se combinan clave a clave (así un texto nuevo de una versión
 * reciente de la app aparece aunque tu configuración no lo tenga todavía), y
 * los idiomas, las categorías y los calendarios se toman enteros de tus datos
 * si existen. Los biomas que no salen del modelo (biomas.csv) se combinan por
 * su id: los de la app y los que añadas.
 */

import { csvToObjects } from './csv.js';

const ARCHIVOS = ['idiomas', 'interfaz', 'categorias', 'calendarios', 'ajustes', 'biomas'];

async function leerTabla(fuente, ruta) {
  try {
    const texto = await fuente.text(ruta);
    return texto == null ? null : csvToObjects(texto);
  } catch {
    return null;
  }
}

/**
 * Carga la configuración combinando la de la app y la de los datos.
 * @param fuenteDatos fuente del repositorio de datos (o de los ejemplos)
 * @param fuenteApp   fuente de la propia app, para la configuración por defecto
 */
export async function cargarConfiguracion(fuenteDatos, fuenteApp) {
  const [porDefecto, propia] = await Promise.all([fuenteApp, fuenteDatos].map(fuente =>
    Promise.all(ARCHIVOS.map(nombre => leerTabla(fuente, `config/${nombre}.csv`)))));
  const tabla = i => ({ app: porDefecto[i] || [], datos: propia[i] });

  const idiomas = (tabla(0).datos || tabla(0).app)
    .map(f => ({ codigo: f.codigo, nombre: f.nombre, orden: Number(f.orden) || 99 }))
    .sort((a, b) => a.orden - b.orden);

  const textos = new Map();
  for (const fila of [...tabla(1).app, ...(tabla(1).datos || [])]) {
    const { clave, _fila, ...porIdioma } = fila;
    textos.set(clave, { ...(textos.get(clave) || {}), ...Object.fromEntries(Object.entries(porIdioma).filter(([, v]) => v !== '')) });
  }

  const categorias = new Map((tabla(2).datos || tabla(2).app).map(f => [f.id, f]));
  const calendarios = new Map((tabla(3).datos || tabla(3).app).map(f => [f.id, f]));

  const ajustes = new Map();
  for (const fila of [...tabla(4).app, ...(tabla(4).datos || [])]) ajustes.set(fila.clave, fila.valor);

  const biomas = new Map();
  for (const { id, color, textura, ...fila } of [...tabla(5).app, ...(tabla(5).datos || [])]) {
    if (!id || !/^#[0-9a-f]{6}$/i.test(color)) continue;
    biomas.set(id, { id, color, textura, nombre: Object.fromEntries(idiomas.map(i => [i.codigo, fila[`nombre_${i.codigo}`] || ''])) });
  }

  return new Configuracion({ idiomas, textos, categorias, calendarios, ajustes, biomas: [...biomas.values()], fuenteDatos, fuenteApp });
}

export class Configuracion {
  constructor({ idiomas, textos, categorias, calendarios, ajustes, biomas = [], fuenteDatos, fuenteApp }) {
    this.idiomas = idiomas;
    this.textos = textos;
    this.categorias = categorias;
    this.calendarios = calendarios;
    this.ajustes = ajustes;
    this.biomas = biomas; // los que no salen del modelo del clima: [{id, color, textura, nombre: {es, en, de}}]
    this.fuenteDatos = fuenteDatos;
    this.fuenteApp = fuenteApp;
    this.idioma = idiomas[0]?.codigo || 'es';
  }

  setIdioma(codigo) {
    if (this.idiomas.some(i => i.codigo === codigo)) this.idioma = codigo;
  }

  /** Idiomas en el orden en que se buscan: el actual y luego los de respaldo. */
  get ordenIdiomas() {
    return [this.idioma, ...this.idiomas.map(i => i.codigo).filter(c => c !== this.idioma)];
  }

  /**
   * El nombre de un idioma en el idioma de la app («español», «Spanish»,
   * «Spanisch»): el de interfaz.csv (idioma.<código>) o, si no está, el de
   * idiomas.csv, que es el nombre en el propio idioma.
   */
  nombreIdioma(codigo) {
    if (this.textos.has(`idioma.${codigo}`)) return this.t(`idioma.${codigo}`);
    return this.idiomas.find(i => i.codigo === codigo)?.nombre || codigo;
  }

  /** Elige de un objeto {es, en, de} el valor del idioma actual o del primer respaldo que exista. */
  elegir(porIdioma) {
    if (!porIdioma) return '';
    for (const codigo of this.ordenIdiomas) if (porIdioma[codigo]) return porIdioma[codigo];
    return '';
  }

  /** Igual que elegir(), para columnas con sufijo de idioma: campo(fila, 'titulo') lee titulo_es, titulo_en… */
  campo(fila, prefijo) {
    for (const codigo of this.ordenIdiomas) {
      const valor = fila[`${prefijo}_${codigo}`];
      if (valor) return valor;
    }
    return '';
  }

  /**
   * Un texto que puede ser el mismo en todos los idiomas o ir en cada uno (desde el esquema 14): la referencia y la
   * nota de una fuente, el autor y la licencia de una imagen, de dónde sale una forma. El del idioma de la app, el de
   * todos o, si no, el que haya.
   */
  comun(fila, columna) {
    return fila[`${columna}_${this.idioma}`] || fila[columna] || this.campo(fila, columna);
  }

  /**
   * Texto de la interfaz con sus variables sustituidas: t('deslizador.ventana', {v: '±5 años'}).
   * Si la clave no existe en ningún idioma, devuelve la propia clave para que se note. `idioma`: en otro que no es el
   * de la app.
   */
  t(clave, variables = {}, idioma = this.idioma) {
    const textos = this.textos.get(clave), plantilla = textos?.[idioma] || this.elegir(textos) || clave;
    return plantilla.replace(/\{(\w+)\}/g, (todo, nombre) => (nombre in variables ? String(variables[nombre]) : todo));
  }

  /** Un título entre las comillas de cada idioma: «así», “like this”, „so“. */
  comillas(texto) {
    return this.t('comillas', { texto });
  }

  ajuste(clave, porDefecto = '') {
    return this.ajustes.has(clave) ? this.ajustes.get(clave) : porDefecto;
  }

  ajusteNumero(clave, porDefecto) {
    const valor = Number(this.ajuste(clave, ''));
    return Number.isFinite(valor) && this.ajuste(clave, '') !== '' ? valor : porDefecto;
  }

  ajusteSiNo(clave, porDefecto = false) {
    const valor = this.ajuste(clave, '');
    return valor === '' ? porDefecto : valor === 'si';
  }

  /** Texto de un icono SVG de config/iconos/: primero el de los datos y, si no está, el de la app. */
  async icono(archivo) {
    for (const fuente of [this.fuenteDatos, this.fuenteApp]) {
      try {
        const svg = await fuente.text(`config/iconos/${archivo}`);
        if (svg) return svg;
      } catch { /* se prueba la siguiente fuente */ }
    }
    return null;
  }
}
