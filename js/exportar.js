/**
 * «Exportar para Claude»: un elemento tal como está, en un .zip para dárselo
 * a Claude con el skill del mapa histórico, que con él prepara el paquete que
 * lo cambia, le añade paneles o lo traduce.
 *
 * Lleva las filas del elemento en las tablas de siempre (sin la columna
 * «accion»), sus textos y geometrías, sus relaciones con los títulos de los
 * otros elementos, las categorías y un LEEME.md que explica a Claude qué es.
 * No es un paquete: no tiene paquete.csv, así que si se sube por error a
 * paquetes/entrada/ se rechaza sin tocar nada. Las imágenes no van (solo sus
 * filas), para que pese poco. El formato está en docs/esquema.md del
 * repositorio de datos («Elementos a mano y elementos exportados»).
 *
 * Aquí está también el índice de todos los datos (exportarIndice), para que
 * Claude sepa qué existe sin tener el repositorio.
 */

import { filasACsv, parseCsv } from './csv.js';
import { escribirZip } from './zip.js';
import { idiomasDe } from './a-mano.js';

const sinFila = ({ _fila, ...resto }) => resto;

/**
 * @param elemento  el elemento del modelo
 * @param {object} contexto {modelo, fuente, cfg, version}
 * @returns {Promise<{nombre: string, blob: Blob}>}
 */
export async function exportarElemento(elemento, { modelo, fuente, cfg, version }) {
  const id = elemento.id;
  const archivos = new Map();

  // Cada tabla con la cabecera que tiene en los datos (para que las columnas salgan en su orden).
  const ponerTabla = async (nombre, ruta, filas) => {
    if (!filas.length) return;
    const texto = await fuente.text(ruta).catch(() => null);
    const cabecera = texto ? parseCsv(texto)[0].map(c => c.trim()) : Object.keys(sinFila(filas[0]));
    archivos.set(`${nombre}.csv`, filasACsv(cabecera, filas.map(sinFila)));
  };
  await ponerTabla('elementos', 'contenido/elementos.csv', [elemento.fila]);
  await ponerTabla('paneles', 'contenido/paneles.csv', elemento.paneles.map(p => p.fila));
  // Cada relación está en los dos elementos; aquí, una vez.
  await ponerTabla('relaciones', 'contenido/relaciones.csv', [...new Set(elemento.relaciones.map(r => r.fila))]);
  await ponerTabla('fuentes', 'contenido/fuentes.csv', elemento.fuentes);
  await ponerTabla('imagenes', 'contenido/imagenes.csv', [...modelo.imagenes.values()].filter(f => f.elemento_id === id));
  if (elemento.geometrias.length) {
    archivos.set('geometrias.geojson', `${JSON.stringify({ type: 'FeatureCollection', features: elemento.geometrias.map(g => g.feature) }, null, 1)}\n`);
  }
  for (const panel of elemento.paneles) {
    for (const { codigo } of cfg.idiomas) {
      const texto = await fuente.text(`contenido/textos/${id}/${panel.id}.${codigo}.md`).catch(() => null);
      if (texto) archivos.set(`textos/${id}/${panel.id}.${codigo}.md`, texto);
    }
  }

  // Los elementos con los que se relaciona, para que Claude sepa qué son sin tener los datos.
  const otros = [...new Set(elemento.relaciones.map(r => r.otro))].map(o => modelo.elementos.get(o)).filter(Boolean);
  if (otros.length) {
    const cabecera = ['id', ...cfg.idiomas.map(i => `titulo_${i.codigo}`), 'inicio', 'fin'];
    archivos.set('relacionados.csv', filasACsv(cabecera, otros.map(o => Object.fromEntries(cabecera.map(c => [c, o.fila[c] || ''])))));
  }
  const categorias = [...cfg.categorias.values()].map(sinFila);
  if (categorias.length) archivos.set('config/categorias.csv', filasACsv(Object.keys(categorias[0]), categorias));

  const idiomas = idiomasDe(elemento, cfg);
  const fecha = new Date().toISOString().slice(0, 10);
  archivos.set('exportado.csv', filasACsv(['clave', 'valor'], [
    { clave: 'elemento', valor: id }, { clave: 'fecha', valor: fecha }, { clave: 'version_app', valor: version },
    { clave: 'esquema', valor: cfg.ajuste('esquema.version', '') }, { clave: 'idiomas', valor: idiomas.join('|') },
  ]));
  archivos.set('LEEME.md', leeme(elemento, idiomas, fecha, cfg));
  return { nombre: `exportado_${id}.zip`, blob: await escribirZip(archivos) };
}

/** La explicación para Claude (en español, como el skill). */
function leeme(elemento, idiomas, fecha, cfg) {
  const titulo = elemento.fila[`titulo_${idiomas[0]}`] || elemento.id;
  const nombres = { es: 'español', en: 'inglés', de: 'alemán' };
  const unIdioma = idiomas.length === 1 && cfg.idiomas.length > 1;
  return `# Elemento exportado de la app del mapa histórico

La app lo ha exportado («Exportar para Claude») el ${fecha}: es el elemento «${titulo}» (\`${elemento.id}\`) tal como está en el repositorio de datos del usuario. **No es un paquete**: no se sube a \`paquetes/entrada/\`.

Con el skill \`mapa-historico\`, úsalo como punto de partida del paquete que pida el usuario (cambiar el elemento, añadirle paneles, traducirlo…):

- Las tablas (\`elementos.csv\`, \`paneles.csv\`, \`relaciones.csv\`, \`fuentes.csv\`, \`imagenes.csv\`) tienen las filas de ahora, sin la columna \`accion\`. En el paquete, lo que cambia va con \`cambio\` (solo las celdas que cambian), lo nuevo con \`alta\` y lo que se quita con \`baja\`, con las mismas ids.
- \`textos/\` tiene el texto de cada panel en cada idioma; \`geometrias.geojson\`, sus líneas, áreas y rutas; \`relacionados.csv\`, los elementos con los que se relaciona (para enlazarlos, sin tener que pedir más datos); \`config/categorias.csv\`, las categorías del usuario.
- Idiomas del elemento: ${idiomas.map(i => nombres[i] || i).join(', ')}.${unIdioma ? ` Lo escribió el usuario a mano en la app, solo en ${nombres[idiomas[0]] || idiomas[0]} (\`idioma_origen\`). Si lo traduces, rellena cada idioma nuevo entero: el título y el resumen del elemento, el título de cada panel y el texto de cada panel (un idioma está entero o no está); su texto es suyo, así que tradúcelo con cuidado y sin cambiar lo que dice. Si no, lo que añadas va solo en ${nombres[idiomas[0]] || idiomas[0]} (\`Paquete(..., idiomas=['${idiomas[0]}'])\`).` : ''}
- Las imágenes no van, solo sus filas en \`imagenes.csv\`: si hace falta una, pídesela al usuario.
- Para comprobar el paquete contra este elemento: \`python3 scripts/paquete.py comprobar PAQUETE.zip --datos ${`exportado_${elemento.id}.zip`}\` (lo que el paquete enlace de otros elementos sale como aviso, porque no están aquí).
`;
}

/**
 * «Exportar el índice para Claude» (en los ajustes): la lista de todo lo que
 * hay en los datos, sin textos ni formas, para que el skill sepa qué existe:
 * enlazar con «(véase …)» elementos que ya están, añadirles relaciones,
 * cambiarlos o borrarlos (paquetes de baja). Pesa poco aunque haya muchos
 * elementos. Tampoco es un paquete (no tiene paquete.csv).
 *
 * @param {object} contexto {modelo, fuente, cfg, version}
 * @returns {Promise<{nombre: string, blob: Blob}>}
 */
export async function exportarIndice({ modelo, fuente, cfg, version }) {
  const archivos = new Map();
  const idiomas = cfg.idiomas.map(i => i.codigo);
  const deIdiomas = prefijo => idiomas.map(i => `${prefijo}_${i}`);
  const elementos = [...modelo.elementos.values()];

  const cabElementos = ['id', 'tipo', 'categoria', ...deIdiomas('titulo'), 'inicio', 'fin', 'lat', 'lon', 'impacto', 'idioma_origen', 'paneles', 'formas'];
  archivos.set('elementos.csv', filasACsv(cabElementos, elementos.map(el => ({
    ...Object.fromEntries(cabElementos.map(c => [c, el.fila[c] || ''])),
    paneles: el.paneles.map(p => p.id).join('|'),
    formas: el.geometrias.map(g => g.id).join('|'),
  }))));

  const cabFormas = ['id', 'elemento_id', 'forma', ...deIdiomas('etiqueta'), 'desde', 'hasta', 'sustituye'];
  archivos.set('geometrias.csv', filasACsv(cabFormas, elementos.flatMap(el => el.geometrias.map(g => {
    const p = g.feature.properties || {};
    return {
      ...Object.fromEntries(cabFormas.map(c => [c, typeof p[c] === 'string' ? p[c] : ''])),
      elemento_id: el.id, forma: g.forma, sustituye: (g.sustituye || []).join('|'),
    };
  }))));

  // Las relaciones, tal cual (cada una está en los dos elementos: aquí, una vez).
  const relaciones = [...new Set(elementos.flatMap(el => el.relaciones.map(r => r.fila)))].map(sinFila);
  if (relaciones.length) archivos.set('relaciones.csv', filasACsv(Object.keys(relaciones[0]), relaciones));

  // La capa base propia: las correcciones de fronteras (sin su forma), los lugares, los nombres y la geografía.
  const cabFronteras = ['id', 'ocultar', 'desde', 'hasta', 'precision', 'color', ...deIdiomas('nombre'), 'con_forma'];
  if (modelo.fronteras.length) {
    archivos.set('fronteras.csv', filasACsv(cabFronteras, modelo.fronteras.map(f => ({
      ...Object.fromEntries(cabFronteras.map(c => [c, String(f.properties?.[c] ?? '')])), con_forma: f.geometry ? 'si' : 'no',
    }))));
  }
  for (const [nombre, ruta] of [['lugares', 'base/propio/lugares.csv'], ['nombres', 'base/propio/nombres.csv']]) {
    const texto = await fuente.text(ruta).catch(() => null);
    if (texto && texto.trim().split('\n').length > 1) archivos.set(`${nombre}.csv`, texto);
  }
  const cabGeografia = ['id', 'tipo', ...deIdiomas('nombre'), 'desde', 'hasta', 'zoom_min', 'lon', 'lat', 'caja', 'elemento'];
  if (modelo.geografia?.length) {
    archivos.set('geografia.csv', filasACsv(cabGeografia, modelo.geografia.map(g => {
      const p = g.feature.properties || {};
      const [oeste, sur, este, norte] = caja(g.feature.geometry);
      return {
        ...Object.fromEntries(cabGeografia.map(c => [c, String(p[c] ?? '')])),
        tipo: g.tipo, lon: ((oeste + este) / 2).toFixed(3), lat: ((sur + norte) / 2).toFixed(3),
        caja: [oeste, sur, este, norte].map(v => v.toFixed(3)).join(' '),
      };
    })));
  }
  const categorias = [...cfg.categorias.values()].map(sinFila);
  if (categorias.length) archivos.set('config/categorias.csv', filasACsv(Object.keys(categorias[0]), categorias));

  const fecha = new Date().toISOString().slice(0, 10);
  archivos.set('indice.csv', filasACsv(['clave', 'valor'], [
    { clave: 'indice', valor: 'si' }, { clave: 'fecha', valor: fecha }, { clave: 'version_app', valor: version },
    { clave: 'esquema', valor: cfg.ajuste('esquema.version', '') }, { clave: 'idiomas', valor: idiomas.join('|') },
    { clave: 'elementos', valor: String(elementos.length) }, { clave: 'geografia', valor: String(modelo.geografia?.length || 0) },
  ]));
  archivos.set('LEEME.md', leemeIndice(fecha, elementos.length));
  return { nombre: `indice_${fecha}.zip`, blob: await escribirZip(archivos) };
}

/** [oeste, sur, este, norte] de una geometría. */
function caja(geometria) {
  let oeste = 180, sur = 90, este = -180, norte = -90;
  const recorrer = c => {
    if (typeof c[0] === 'number') { oeste = Math.min(oeste, c[0]); este = Math.max(este, c[0]); sur = Math.min(sur, c[1]); norte = Math.max(norte, c[1]); } else c.forEach(recorrer);
  };
  recorrer(geometria?.coordinates || [0, 0]);
  return [oeste, sur, este, norte];
}

function leemeIndice(fecha, n) {
  return `# Índice de los datos del mapa histórico

La app lo ha exportado («Exportar el índice para Claude», en los ajustes) el ${fecha}: es la lista de lo que hay en el repositorio de datos del usuario (${n} elementos), **sin textos ni formas**. **No es un paquete**: no se sube a \`paquetes/entrada/\`.

Con el skill \`mapa-historico\`, sirve para:

- **Enlazar lo que ya existe**: en los textos nuevos, \`[título](elemento:id)\` con las ids de \`elementos.csv\` (y \`[texto](forma:id)\` con las de \`geometrias.csv\`); y relaciones nuevas en \`relaciones.csv\` con elementos de aquí.
- **No duplicar**: antes de añadir un elemento, mira si ya está (por título, fechas y lugar).
- **Cambiar o borrar**: un paquete con \`cambio\` o \`baja\` y las ids de aquí (elementos, geometrías, \`fronteras.csv\` = base/propio/fronteras.geojson, \`lugares.csv\`, \`nombres.csv\`, \`geografia.csv\` = base/propio/geografia.geojson). La baja de un elemento se lleva todo lo suyo. Para cambiar un texto o una forma hace falta el elemento entero: pídele al usuario que lo exporte («Exportar para Claude», en su panel).
- **Comprobar el paquete contra el índice**: \`python3 scripts/paquete.py comprobar PAQUETE.zip --datos indice_${fecha}.zip\`.

Columnas que no están en los datos: \`paneles\` y \`formas\` en \`elementos.csv\` (las ids de sus paneles y de sus geometrías, separadas por \`|\`), \`forma\` en \`geometrias.csv\` (linea, area, difusa o ruta), \`con_forma\` en \`fronteras.csv\` (si la corrección trae un polígono) y \`lon\`, \`lat\` y \`caja\` (oeste sur este norte) en \`geografia.csv\`.
`;
}

/**
 * Comparte el archivo (en el móvil, con la hoja de compartir: así llega a la
 * app de Claude) o lo descarga. Devuelve 'compartido', 'descargado' o 'cancelado'.
 */
export async function compartirODescargar(nombre, blob, titulo) {
  const archivo = new File([blob], nombre, { type: blob.type || 'application/zip' });
  const tactil = window.matchMedia('(pointer: coarse)').matches;
  if (tactil && navigator.canShare?.({ files: [archivo] })) {
    try {
      await navigator.share({ files: [archivo], title: titulo });
      return 'compartido';
    } catch (error) {
      if (error.name === 'AbortError') return 'cancelado';
      // Si compartir falla por otra cosa, se descarga.
    }
  }
  descargar(nombre, blob);
  return 'descargado';
}

/** Descarga un archivo hecho en la app. */
export function descargar(nombre, blob) {
  const url = URL.createObjectURL(blob);
  const enlace = Object.assign(document.createElement('a'), { href: url, download: nombre });
  document.body.append(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
