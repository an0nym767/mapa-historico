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
