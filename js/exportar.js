/**
 * «Exportar para Claude»: uno o varios elementos tal como se ven, en un .zip
 * para dárselo a Claude con el skill del mapa histórico, que con él prepara el
 * paquete que los cambia, les añade páginas o los traduce.
 *
 * Lleva sus filas en las tablas de siempre (sin la columna «accion»), sus
 * textos y geometrías, sus relaciones con los títulos de los otros elementos,
 * las categorías y un LEEME.md que explica a Claude qué es. No es un paquete:
 * no tiene paquete.csv, así que si se sube por error a paquetes/entrada/ se
 * rechaza sin tocar nada. Las imágenes no van (solo sus filas), para que pese
 * poco. El formato está en docs/esquema.md del repositorio de datos («Editar en
 * la app, elementos exportados y el índice»).
 *
 * Aquí está también el índice de todos los datos (exportarIndice), para que
 * Claude sepa qué existe sin tener el repositorio, y una zona del mapa
 * (exportarZona): lo que la capa base tiene ahí, con la costa, los ríos y una
 * franja alrededor, para que Claude la redibuje con más detalle.
 */

import { filasACsv, parseCsv } from './csv.js';
import { escribirZip } from './zip.js';
import { instantanea } from './cambios.js';
import { Aplicacion } from './paquete.js';
import { idiomasDe, idiomasDeFila, porTraducirDe } from './editor-datos.js';
import { cajasSeTocan, geometriaEnCaja } from './recorte.js';
import { historico } from './fechas.js';
import { SIEMPRE_ANTES, SIEMPRE_DESPUES } from './tiempo.js';

const sinFila = ({ _fila, ...resto }) => resto;

/**
 * @param elementos  los del modelo
 * @param {object} contexto
 * @param contexto.sinSubir  el paquete con sus cambios sin subir (empaquetar, en cambios.js), o null
 * @param contexto.datos     los datos tal como están en el repositorio, sin esos cambios
 * @param {string[]} contexto.paquetes  los paquetes de este dispositivo que traen alguno (mis-paquetes.js): `datos` los
 *   lleva, aunque aún no estén en el repositorio
 * @returns {Promise<{nombre: string, blob: Blob}>}
 */
export async function exportarElementos(elementos, { modelo, fuente, datos, cfg, version, sinSubir = null, paquetes = [] }) {
  const archivos = new Map();
  const idiomas = cfg.idiomas.map(i => i.codigo);
  const ids = elementos.map(el => el.id);

  // Unos elementos en las tablas de siempre, cada una con la cabecera que tiene en los datos (para que las columnas
  // salgan en su orden), sus textos y sus formas.
  const ponerElementos = async (de, cuales, carpeta = '') => {
    const aplicacion = new Aplicacion(de);
    const vistas = (await Promise.all(cuales.map(id => instantanea(aplicacion, id, idiomas)))).filter(Boolean);
    const con = (id, filas) => filas.map(f => ({ elemento_id: id, ...f }));
    const relaciones = new Map(vistas.flatMap(v => v.relaciones).map(r => [`${r.origen}|${r.destino}|${r.tipo}`, r])); // cada una, una vez
    const tablas = {
      elementos: vistas.map(v => v.fila), paneles: vistas.flatMap(v => con(v.fila.id, v.paneles)), relaciones: [...relaciones.values()],
      fuentes: vistas.flatMap(v => con(v.fila.id, v.fuentes)), imagenes: vistas.flatMap(v => con(v.fila.id, v.imagenes)),
    };
    for (const [nombre, filas] of Object.entries(tablas)) {
      if (!filas.length) continue;
      const { cabecera } = await aplicacion.cargarTabla(nombre);
      archivos.set(`${carpeta}${nombre}.csv`, filasACsv([...new Set([...cabecera, ...filas.flatMap(f => Object.keys(f))])], filas));
    }
    for (const v of vistas) for (const [clave, texto] of Object.entries(v.textos)) archivos.set(`${carpeta}textos/${v.fila.id}/${clave}.md`, `${texto}\n`);
    const features = (await aplicacion.cargarFeatures('geometrias')).filter(f => cuales.includes(f.properties?.elemento_id));
    // Como estaban en el repositorio, aunque no hubiera ninguna: así se sabe que las que hay ahora son nuevas.
    if (features.length || carpeta) archivos.set(`${carpeta}geometrias.geojson`, `${JSON.stringify({ type: 'FeatureCollection', features }, null, 1)}\n`);
  };
  await ponerElementos(fuente, ids);
  if (sinSubir) {
    // Lo que el usuario ha cambiado en la app y aún no está en su repositorio: como paquete, y los elementos sin ello.
    for (const [ruta, contenido] of sinSubir.archivos) archivos.set(`sin_subir/${ruta}`, contenido);
    await ponerElementos(datos, sinSubir.ids, 'en_el_repositorio/');
  }

  // Los elementos con los que se relacionan o que enlazan sus textos, para que Claude sepa qué son sin tener los datos.
  const enlazados = [...archivos].filter(([ruta]) => ruta.startsWith('textos/')).flatMap(([, texto]) => [...texto.matchAll(/\]\(elemento:([^)\s]+)\)/g)].map(m => m[1]));
  const otros = [...new Set([...elementos.flatMap(el => el.relaciones.map(r => r.otro)), ...enlazados])].filter(id => !ids.includes(id)).map(o => modelo.elementos.get(o)).filter(Boolean);
  if (otros.length) {
    const cabecera = ['id', ...idiomas.map(i => `titulo_${i}`), 'inicio', 'fin'];
    archivos.set('relacionados.csv', filasACsv(cabecera, otros.map(o => Object.fromEntries(cabecera.map(c => [c, o.fila[c] || ''])))));
  }
  const pendiente = elementos.flatMap(el => porTraducir(el, idiomas));
  if (pendiente.length) archivos.set('por_traducir.csv', filasACsv(['elemento_id', 'panel_id', 'por_traducir', 'al_dia', 'motivo'], pendiente));
  const categorias = [...cfg.categorias.values()].map(sinFila);
  if (categorias.length) archivos.set('config/categorias.csv', filasACsv(Object.keys(categorias[0]), categorias));

  const suyos = idiomas.filter(i => elementos.some(el => idiomasDe(el, cfg).includes(i)));
  const fecha = new Date().toISOString().slice(0, 10);
  const nombre = elementos.length === 1 ? `exportado_${ids[0]}.zip` : `exportado_por-traducir_${fecha}.zip`;
  archivos.set('exportado.csv', filasACsv(['clave', 'valor'], [
    { clave: 'elemento', valor: ids.join('|') }, { clave: 'fecha', valor: fecha }, { clave: 'version_app', valor: version },
    { clave: 'esquema', valor: cfg.ajuste('esquema.version', '') }, { clave: 'idiomas', valor: suyos.join('|') },
  ]));
  archivos.set('LEEME.md', leeme({ elementos, idiomas: suyos, todos: idiomas, fecha, nombre, pendiente: pendiente.length, sinSubir: Boolean(sinSubir), paquetes, version }));
  return { nombre, blob: await escribirZip(archivos) };
}

/** Lo que falta por traducir de un elemento, fila a fila (las marcas de la app y los idiomas en que no está). */
function porTraducir(elemento, idiomas) {
  const suyos = idiomasDeFila(elemento.fila, idiomas);
  const faltan = idiomas.filter(i => !suyos.includes(i));
  const fila = (panel, marcas, motivo) => ({ elemento_id: elemento.id, panel_id: panel, por_traducir: marcas.join('|'), al_dia: suyos.filter(i => !marcas.includes(i)).join('|'), motivo });
  return [
    ...(faltan.length ? [{ ...fila('', faltan, 'no está en ese idioma: el elemento entero, con todas sus páginas'), al_dia: suyos.join('|') }] : []),
    ...['', ...elemento.paneles.map(p => p.id)].flatMap(panel => {
      const marcas = porTraducirDe(panel ? elemento.paneles.find(p => p.id === panel).fila : elemento.fila);
      return marcas.length ? [fila(panel, marcas, panel ? 'su título o su texto cambió en otro idioma, o falta en ese' : 'su título, su resumen, la nota de una relación o de una fuente, o el pie de una imagen cambió en otro idioma, o falta en ese')] : [];
    }),
  ];
}

/** Desde qué app se ha exportado: con su dirección, el skill la abre con el paquete puesto y mira cómo queda. */
const deLaApp = version => `- **La app**: \`${new URL('./', location.href).href}\`, versión ${version}. Con esa dirección, \`scripts/ver.py\` del skill abre ahí tu paquete y te enseña cómo se ve, antes de entregarlo.
`;

/** La explicación para Claude (en español, como el skill). */
function leeme({ elementos, idiomas, todos, fecha, nombre, pendiente, sinSubir, paquetes, version }) {
  const nombres = { es: 'español', en: 'inglés', de: 'alemán' };
  const uno = elementos.length === 1 ? elementos[0] : null;
  const titulo = el => idiomasDeFila(el.fila, todos).map(i => el.fila[`titulo_${i}`])[0] || el.id;
  const unIdioma = uno && idiomas.length === 1 && todos.length > 1;
  return `# ${uno ? 'Elemento exportado' : 'Elementos exportados'} de la app del mapa histórico

La app ${uno ? `lo ha exportado («Exportar para Claude») el ${fecha}: es el elemento «${titulo(uno)}» (\`${uno.id}\`)`
    : `los ha exportado («Exportar lo que falta por traducir») el ${fecha}: ${elementos.map(el => `«${titulo(el)}» (\`${el.id}\`)`).join(', ')},`} tal como ${uno ? 'lo ve' : 'los ve'} el usuario. **No es un paquete**: no se sube a \`paquetes/entrada/\`.

Con el skill \`mapa-historico\`, úsalo como punto de partida del paquete que pida el usuario (cambiar algo, añadir páginas, traducir…):

- Las tablas (\`elementos.csv\`, \`paneles.csv\`, \`relaciones.csv\`, \`fuentes.csv\`, \`imagenes.csv\`) tienen las filas de ahora, sin la columna \`accion\`. En el paquete, lo que cambia va con \`cambio\` (solo las celdas que cambian), lo nuevo con \`alta\` y lo que se quita con \`baja\`, con las mismas ids.
- En \`fuentes.csv\` (\`referencia\` y \`nota\`) y en \`imagenes.csv\` (\`autor\` y \`licencia\`), una columna sin idioma es el mismo texto para todos; con él (\`nota_es\`, \`nota_en\`, \`nota_de\`), el de cada uno. Si tocas una fuente o una imagen con una frase en un solo idioma, ponla en los tres.
- \`textos/\` tiene el texto de cada página en cada idioma; \`geometrias.geojson\`, sus líneas, áreas y rutas, tal como están ahora (el usuario también las dibuja en la app: si cambias una, parte de su dibujo); \`relacionados.csv\`, los elementos con los que se relaciona${uno ? '' : 'n'} o que enlaza${uno ? '' : 'n'} sus textos (para enlazarlos, sin tener que pedir más datos); \`config/categorias.csv\`, las categorías del usuario.
${paquetes.length ? `- **${uno ? 'Viene' : 'Alguno viene'} en un paquete que el usuario tiene solo en su dispositivo** (${paquetes.map(p => `\`${p}\``).join(', ')}) y que aún no está en su repositorio. Tu paquete solo se podrá aplicar después de ese: díselo en la entrega. Si en realidad quiere otra versión de ese mismo paquete, pídeselo y rehazlo entero, con el mismo nombre: en la app sustituye al que tiene.
` : ''}${sinSubir ? `- **Hay cambios del usuario que aún no están en su repositorio.** Las tablas, los textos y las formas de aquí ya los tienen, pero tu paquete se aplicará sobre \`en_el_repositorio/\` (los mismos elementos sin ellos). \`sin_subir/\` es un paquete con esos cambios: **mételos en el tuyo tal cual**, con \`p.incluir_sin_subir('${nombre}')\` (de \`scripts/paquete.py\`) nada más crear el \`Paquete\`, y haz lo tuyo encima. Díselo al usuario en la entrega: al aplicar el paquete, esos cambios dejan de estar pendientes en su app.
` : ''}${pendiente ? `- \`por_traducir.csv\` dice qué textos faltan o no están al día, fila a fila (sin \`panel_id\`, el título y el resumen del elemento), y qué idiomas lo están (\`al_dia\`): el usuario los ha escrito o cambiado en la app en uno de esos. ${uno ? 'Si te pide la traducción, compara' : 'Compara'} cada texto por traducir con el que está al día y cambia solo lo que haga falta (lo demás ya estaba bien), sin tocar el que está al día. En la misma fila del paquete, quita la marca de los idiomas que pongas al día: \`por_traducir='-'\`, o con los que sigan pendientes.
` : ''}- ${uno ? `Idiomas del elemento: ${idiomas.map(i => nombres[i] || i).join(', ')}.` : 'Cada elemento puede estar en unos idiomas y no en otros.'}${unIdioma ? ` Lo escribió el usuario a mano en la app, solo en ${nombres[idiomas[0]] || idiomas[0]} (\`idioma_origen\`). Si lo traduces, rellena cada idioma nuevo entero: el título y el resumen del elemento, el título de cada página y el texto de cada página; su texto es suyo, así que tradúcelo con cuidado y sin cambiar lo que dice. Si no, lo que añadas va solo en ${nombres[idiomas[0]] || idiomas[0]} (\`Paquete(..., idiomas=['${idiomas[0]}'])\`).` : ''}
- Una página con \`origen\` = \`usuario\` la escribió el usuario, y una con \`retocado\`, tú (Claude), pero la cambió él: no deshagas lo que cambió.
- Las imágenes no van, solo sus filas en \`imagenes.csv\`${sinSubir ? ' (las que acaba de añadir, sí: en `sin_subir/imagenes/`)' : ''}: si hace falta una, pídesela al usuario.
- Para comprobar el paquete: \`python3 scripts/paquete.py comprobar PAQUETE.zip --datos ${nombre}\` (lo que el paquete enlace de otros elementos sale como aviso, porque no están aquí).
${deLaApp(version)}`;
}

/**
 * «Exportar el índice para Claude» (en los ajustes): la lista de todo lo que
 * hay en los datos, sin textos ni formas, para que el skill sepa qué existe:
 * enlazar con «(véase …)» elementos que ya están, añadirles relaciones,
 * cambiarlos o borrarlos (paquetes de baja). Pesa poco aunque haya muchos
 * elementos. Tampoco es un paquete (no tiene paquete.csv).
 *
 * @param {object} contexto {modelo, fuente, cfg, version, sinSubir, paquetes}; `sinSubir`: los elementos cambiados en
 *   este dispositivo que aún no están en el repositorio (id → 'nuevo' o 'cambiado'); `paquetes`: los nombres de los que
 *   solo están en este dispositivo (sus elementos van en `sinSubir`)
 * @returns {Promise<{nombre: string, blob: Blob}>}
 */
export async function exportarIndice({ modelo, fuente, cfg, version, sinSubir = new Map(), paquetes = [] }) {
  const archivos = new Map();
  const idiomas = cfg.idiomas.map(i => i.codigo);
  const deIdiomas = prefijo => idiomas.map(i => `${prefijo}_${i}`);
  const elementos = [...modelo.elementos.values()];

  const cabElementos = ['id', 'tipo', 'categoria', ...deIdiomas('titulo'), 'inicio', 'fin', 'lat', 'lon', 'impacto', 'idioma_origen', 'paneles', 'formas', 'sin_subir'];
  archivos.set('elementos.csv', filasACsv(cabElementos, elementos.map(el => ({
    ...Object.fromEntries(cabElementos.map(c => [c, el.fila[c] || ''])),
    sin_subir: sinSubir.get(el.id) || '',
    paneles: el.paneles.map(p => p.id).join('|'),
    formas: el.geometrias.map(g => g.id).join('|'),
  }))));

  const cabFormas = ['id', 'elemento_id', 'forma', ...deIdiomas('etiqueta'), 'desde', 'hasta', 'sustituye', 'color'];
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
  for (const [nombre, ruta] of [['lugares', 'base/propio/lugares.csv'], ['nombres', 'base/propio/nombres.csv'], ['relieve', 'base/propio/relieve.csv']]) {
    const texto = await fuente.text(ruta).catch(() => null);
    if (texto && texto.trim().split('\n').length > 1) archivos.set(`${nombre}.csv`, texto);
  }
  const cabGeografia = ['id', 'tipo', 'bioma', ...deIdiomas('nombre'), 'desde', 'pleno_desde', 'pleno_hasta', 'hasta', 'zoom_min', 'sustituye', 'lon', 'lat', 'caja', 'elemento'];
  // Con las zonas de geografía y las áreas de bioma (que el modelo lleva aparte), para cambiarlas o borrarlas por su id.
  const geografia = [...(modelo.geografia || []), ...(modelo.zonasGeografia || []).map(z => ({
    tipo: 'zona', feature: { properties: { id: z.id, desde: z.desde_texto, hasta: z.hasta_texto, sustituye: [...z.sustituye].join('|') }, geometry: z.geometria },
  })), ...(modelo.biomas || []).map(({ feature }) => ({ tipo: 'bioma', feature }))];
  if (geografia.length) {
    archivos.set('geografia.csv', filasACsv(cabGeografia, geografia.map(g => {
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
  // Los biomas que haya añadido el usuario: para que el skill los conozca.
  const biomas = await fuente.text('config/biomas.csv').catch(() => null);
  if (biomas?.trim()) archivos.set('config/biomas.csv', biomas);

  const fecha = new Date().toISOString().slice(0, 10);
  archivos.set('indice.csv', filasACsv(['clave', 'valor'], [
    { clave: 'indice', valor: 'si' }, { clave: 'fecha', valor: fecha }, { clave: 'version_app', valor: version },
    { clave: 'esquema', valor: cfg.ajuste('esquema.version', '') }, { clave: 'idiomas', valor: idiomas.join('|') },
    { clave: 'elementos', valor: String(elementos.length) }, { clave: 'geografia', valor: String(geografia.length) },
  ]));
  archivos.set('LEEME.md', leemeIndice(fecha, elementos.length, paquetes, version));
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

function leemeIndice(fecha, n, paquetes, version) {
  return `# Índice de los datos del mapa histórico

La app lo ha exportado («Exportar el índice para Claude», en los ajustes) el ${fecha}: es la lista de lo que hay en el repositorio de datos del usuario (${n} elementos), **sin textos ni formas**. **No es un paquete**: no se sube a \`paquetes/entrada/\`.

Con el skill \`mapa-historico\`, sirve para:

- **Enlazar lo que ya existe**: en los textos nuevos, \`[título](elemento:id)\` con las ids de \`elementos.csv\` (y \`[texto](forma:id)\` con las de \`geometrias.csv\`); y relaciones nuevas en \`relaciones.csv\` con elementos de aquí.
- **No duplicar**: antes de añadir un elemento, mira si ya está (por título, fechas y lugar).
- **Cambiar o borrar**: un paquete con \`cambio\` o \`baja\` y las ids de aquí (elementos, geometrías, \`fronteras.csv\` = base/propio/fronteras.geojson, \`lugares.csv\`, \`nombres.csv\`, \`geografia.csv\` = base/propio/geografia.geojson, con las zonas de geografía y las áreas de bioma, y \`relieve.csv\`, las regiones con relieve detallado). La baja de un elemento se lleva todo lo suyo. Para cambiar un texto o una forma hace falta el elemento entero: pídele al usuario que lo exporte («Exportar para Claude», en su panel).
- **Comprobar el paquete contra el índice**: \`python3 scripts/paquete.py comprobar PAQUETE.zip --datos indice_${fecha}.zip\`.
${deLaApp(version)}${paquetes.length ? `
**Ojo:** el índice lleva también lo que traen ${paquetes.length > 1 ? 'unos paquetes' : 'un paquete'} que el usuario tiene solo en su dispositivo, sin subir: ${paquetes.map(p => `\`${p}\``).join(', ')}. Sus elementos están marcados en \`sin_subir\`; sus fronteras, lugares, nombres y geografía, no. Un paquete que cambie algo de ahí solo se podrá aplicar después: pregúntale antes si lo va a subir.
` : ''}
Columnas que no están en los datos: \`paneles\` y \`formas\` en \`elementos.csv\` (las ids de sus paneles y de sus geometrías, separadas por \`|\`) y \`sin_subir\` (\`nuevo\` o \`cambiado\`: el usuario lo ha hecho o cambiado en la app y aún no está en su repositorio; uno \`nuevo\` se puede enlazar, pero un \`cambio\` o una relación con él se rechazaría hasta que lo suba), \`forma\` en \`geometrias.csv\` (linea, area, difusa o ruta), \`con_forma\` en \`fronteras.csv\` (si la corrección trae un polígono) y \`lon\`, \`lat\` y \`caja\` (oeste sur este norte) en \`geografia.csv\`.
`;
}

/**
 * «Exportar esta zona para Claude»: lo que hay en una zona del mapa en unos
 * años, para que Claude la redibuje con más detalle (una zona en
 * base/propio/fronteras.geojson). `zona` es lo que se ve en pantalla y
 * `franja`, una caja mayor alrededor; [desde, hasta) son los años de la
 * ventana del deslizador y `margen`, los que se añaden antes y después. La
 * franja y el margen sirven para que lo redibujado empalme con lo de
 * alrededor, en el espacio y en el tiempo. Los ríos, los lagos y las costas
 * locales van de todos los años (pesan poco): el cauce de un río se redibuja
 * de una vez para toda la historia. Van también las correcciones propias de
 * ahí, con las zonas que ya se redibujaron: ahí, lo que se ve son ellas y no
 * la capa base; y las alturas del terreno (`relieve`, de relieve-propio.js),
 * con las que Claude saca la vega de un río. Años en astronómicos.
 * @returns {Promise<{nombre: string, blob: Blob}>}
 */
export async function exportarZona({ fronteras, costas, nombres, relieve, zona, franja, desde, hasta, margen, anio, fuente, cfg, version, base }) {
  const archivos = new Map();
  const json = objeto => JSON.stringify(objeto);
  const recortar = features => features.flatMap(f => {
    const geometry = geometriaEnCaja(f.geometry, franja);
    return geometry ? [{ ...f, geometry }] : [];
  });
  const leer = ruta => fetch(new URL(ruta, base)).then(r => (r.ok ? r.json() : { features: [] })).catch(() => ({ features: [] }));
  const [antes, despues] = [desde - margen, hasta + margen];

  // La capa base de la franja, recortada (las formas enteras serían imperios de miles de km), con el margen de años.
  const formas = await fronteras.zona(franja, antes, despues);
  archivos.set('capa_base.geojson', json(formas));
  // La tierra de hoy y los lagos, los ríos y las costas locales de todas las épocas, cada uno con sus años.
  const [tierra, lagos, rios, costasLocales] = await Promise.all(['base/fisica/tierra.geojson', 'base/aguas/lagos.geojson', 'base/aguas/rios.geojson', 'base/aguas/costas.geojson'].map(leer));
  // Un río o un lago que ha tenido otros nombres (nombres.csv, el importado y el propio): todos, con sus fechas.
  const conNombres = f => {
    const deEpoca = nombres?.get(f.properties?.id) || [];
    if (!deEpoca.length) return f;
    const tiempo = t => (t > SIEMPRE_ANTES && t < SIEMPRE_DESPUES ? t : null);
    const lista = deEpoca.map(n => ({ desde: tiempo(n.desde), hasta: tiempo(n.hasta), ...Object.fromEntries(cfg.idiomas.map(i => [i.codigo, n.fila[`nombre_${i.codigo}`] || ''])) }));
    return { ...f, properties: { ...f.properties, nombres: lista } };
  };
  archivos.set('tierra.geojson', json({ type: 'FeatureCollection', features: recortar(tierra.features || []) }));
  archivos.set('lagos.geojson', json({ type: 'FeatureCollection', features: recortar(lagos.features || []).map(conNombres) }));
  archivos.set('rios.geojson', json({ type: 'FeatureCollection', features: recortar(rios.features || []).map(conNombres) }));
  const locales = recortar(costasLocales.features || []);
  if (locales.length) archivos.set('costas_locales.geojson', json({ type: 'FeatureCollection', features: locales }));
  // En la prehistoria, el mar de cada época de esos años (el de la capa base, de la topografía de 2′ y el nivel del mar).
  const mares = costas ? await costas.maresEntre(antes, despues).catch(error => { console.warn('Mares de la prehistoria', error); return []; }) : [];
  const prehistoria = mares.flatMap(m => {
    const geometry = geometriaEnCaja(m.mar.features[0].geometry, franja);
    const anioTexto = t => (Number.isFinite(t) ? historico(Math.floor(t)) : null);
    return geometry ? [{ type: 'Feature', geometry, properties: {
      anio: historico(m.anio), desde: anioTexto(m.desde), hasta: anioTexto(m.hasta), desde_t: Number.isFinite(m.desde) ? m.desde : null, hasta_t: m.hasta,
      nivel: m.nivel, fuente: m.fuente,
    } }] : [];
  });
  if (prehistoria.length) archivos.set('mares_prehistoria.geojson', json({ type: 'FeatureCollection', features: prehistoria }));
  // Lo propio que toca la franja (enteros): las correcciones (también otras zonas) y la geografía de detalle.
  for (const [nombre, ruta] of [['correcciones.geojson', 'base/propio/fronteras.geojson'], ['geografia.geojson', 'base/propio/geografia.geojson']]) {
    const texto = await fuente?.text(ruta).catch(() => null);
    const features = texto ? (JSON.parse(texto).features || []).filter(f => !f.geometry || cajasSeTocan(caja(f.geometry), franja)) : [];
    if (features.length) archivos.set(nombre, json({ type: 'FeatureCollection', features }));
  }

  // Las alturas de la zona y un poco más: las del relieve detallado del usuario, si lo tiene ahí, o las de la app.
  const [mx, my] = [(zona[2] - zona[0]) * 0.1, (zona[3] - zona[1]) * 0.1];
  const alturas = await relieve?.rejilla([Math.max(-180, zona[0] - mx), Math.max(-84, zona[1] - my), Math.min(180, zona[2] + mx), Math.min(84, zona[3] + my)])
    .catch(error => { console.warn('Alturas de la zona', error); return null; });
  if (alturas) archivos.set('alturas.asc', rejillaAsc(alturas));

  const fecha = new Date().toISOString().slice(0, 10);
  const anios = [desde, hasta, antes, despues].map(t => historico(Math.floor(t)));
  archivos.set('zona.json', JSON.stringify({
    zona: zona.map(v => +v.toFixed(4)), franja: franja.map(v => +v.toFixed(4)), anio: historico(Math.floor(anio)),
    desde: anios[0], hasta: anios[1], margen_desde: anios[2], margen_hasta: anios[3], aguas: 'todos los años',
    ...(alturas ? { alturas: { paso: +alturas.paso.toFixed(6), relieve_detallado: alturas.regiones } } : {}),
    fecha, version_app: version, esquema: cfg.ajuste('esquema.version', ''),
  }, null, 1));
  archivos.set('LEEME.md', leemeZona(fecha, anios, zona, franja, formas.features.length, archivos.has('correcciones.geojson'), archivos.has('mares_prehistoria.geojson'), alturas, version));
  const [lon, lat] = [(zona[0] + zona[2]) / 2, (zona[1] + zona[3]) / 2];
  const h = historico(Math.floor(anio));
  const nombre = `zona_${h < 0 ? `${-h}ac` : h}_${Math.abs(lat).toFixed(1)}${lat < 0 ? 'S' : 'N'}_${Math.abs(lon).toFixed(1)}${lon < 0 ? 'W' : 'E'}.zip`;
  return { nombre, blob: await escribirZip(archivos) };
}

/** Una rejilla de alturas como archivo Esri ASCII, el que leen los programas de mapas y el skill. */
function rejillaAsc({ columnas, filas, paso, oeste, sur, alturas }) {
  const lineas = [`ncols ${columnas}`, `nrows ${filas}`, `xllcorner ${oeste.toFixed(6)}`, `yllcorner ${sur.toFixed(6)}`, `cellsize ${paso.toFixed(8)}`, 'nodata_value -9999'];
  for (let f = 0; f < filas; f++) lineas.push(alturas.subarray(f * columnas, (f + 1) * columnas).join(' '));
  return `${lineas.join('\n')}\n`;
}

function leemeZona(fecha, [desde, hasta, antes, despues], zona, franja, n, conCorrecciones, conMares, alturas, version) {
  const cajaTexto = c => `${c[0].toFixed(2)}–${c[2].toFixed(2)}° E, ${c[1].toFixed(2)}–${c[3].toFixed(2)}° N`;
  return `# Zona del mapa histórico para redibujar

La app la ha exportado («Exportar esta zona para Claude», en el menú del mapa) el ${fecha}. **No es un paquete**: no se sube a \`paquetes/entrada/\`. Con el skill \`mapa-historico\`, sirve para redibujar con más detalle esta zona (ver «Redibujar una región» en SKILL.md):

- **Las fronteras**: el resultado es una zona en \`base/propio/fronteras.geojson\`, dentro de la cual la app dibuja las formas del usuario en lugar de las de la capa base.
- **La geografía** (la costa, los ríos y los lagos): el resultado es una zona de geografía en \`base/propio/geografia.geojson\` (\`tipo\` = zona), dentro de la cual, en sus años, la app no dibuja la costa, los ríos ni los lagos de la capa base, sino los de la geografía de detalle del usuario.
- **La vegetación**: áreas de bioma en \`base/propio/geografia.geojson\` (\`tipo\` = bioma), como la vega de un río y sus cultivos (\`scripts/biomas.py\`).

- **Zona** (lo que el usuario tenía en pantalla): ${cajaTexto(zona)}. **Franja** alrededor (para empalmar con la capa base): ${cajaTexto(franja)}.
- **Años**: de ${desde} a ${hasta} (años históricos: el negativo, antes de Cristo), la ventana del deslizador; con un **margen** de ${antes} a ${despues}, para que lo redibujado empalme también en el tiempo con lo de antes y lo de después. Son los de la capa base de las fronteras y los de los mares de la prehistoria; los ríos, los lagos y las costas locales van de todos los años.
- \`capa_base.geojson\`: las ${n} formas de la capa base que tocan la franja en algún momento de esos años (con el margen), recortadas a la franja. Propiedades: \`id\`; \`fuente\` (cliopatria, openhistoricalmap, historical-basemaps, pueblos: los de la Antigüedad, con un territorio aproximado alrededor de donde vivían, o relleno: lo que historical-basemaps pone donde las demás no tienen nada); \`desde\` y \`hasta\` (primer y último año, históricos) y \`desde_t\`, \`hasta_t\` (años astronómicos decimales, [desde, hasta)); \`nombre_es\`, \`nombre_en\`, \`nombre_de\`; \`clase\`, qué era (estado, confederacion, influencia, pueblo, cultura o ciudades: solo los estados llevan línea y color; lo demás, una trama que se apaga hacia el borde): ponla igual en lo que redibujes; \`color\` (0–7, el de la app: úsalo para el mismo estado dentro de la zona) y \`precision\` (1 aproximada, 3 fijada); \`sin_estado\` = si, tierra sin estado; \`corregida\` = si, si el usuario ya la cambia u oculta en sus correcciones.
- \`tierra.geojson\`: la tierra de hoy (Natural Earth, escala 1:50 millones), recortada a la franja: la costa que dibuja la app. \`lagos.geojson\`, \`rios.geojson\` y, si las hay, \`costas_locales.geojson\`: los de todas las épocas, cada uno con sus años (\`desde\`, \`hasta\`, astronómicos; sin ellos, siempre); cada tramo de río lleva su anchura estimada (\`ancho\`, en metros). \`nombres\`, si está, son los de cada época (\`desde\`, \`hasta\`, astronómicos; vacío, sin límite): la app escribe esos y no \`nombre_es\`…
- \`mares_prehistoria.geojson\`${conMares ? '' : ' (aquí no hay: son años después de la prehistoria)'}: en la prehistoria, el mar de cada época de esos años en la capa base (de la topografía de GEBCO en celdas de 2′ y el nivel del mar de entonces), con su año (\`anio\`), los años en que se ve (\`desde\`, \`hasta\`; astronómicos en \`desde_t\`, \`hasta_t\`) y su \`nivel\` respecto al de hoy (m; vacío en las épocas de ICE-6G, que dan la topografía de cada sitio).
- \`correcciones.geojson\`${conCorrecciones ? '' : ' (aquí no hay)'}: las correcciones del usuario que tocan la franja, enteras, de cualquier año. Entre ellas, las **zonas que ya redibujó** (\`zona\` = si) y sus formas: en sus años, lo que dibuja la app ahí son ellas, no la capa base, y con ellas hay que empalmar. \`scripts/region.py\` lo tiene en cuenta. \`geografia.geojson\` (si hay): su geografía de detalle de ahí, con las **zonas de geografía** que ya tiene (\`tipo\` = zona): en sus años, la costa, los ríos y los lagos que dibuja la app ahí son los suyos. \`scripts/geografia.py\` lo tiene en cuenta. También las **áreas de bioma** (\`tipo\` = bioma).
- \`alturas.asc\`${alturas ? '' : ' (esta vez no se ha podido)'}: la altura del terreno (m) en la zona y un poco más, en una rejilla de grados (Esri ASCII)${alturas ? `: ${alturas.regiones.length ? `del relieve detallado que el usuario tiene ahí (${alturas.regiones.join(', ')}) y, fuera de él, del de la app` : 'del relieve de la app (GEBCO, con unos 4 km de detalle)'}` : ''}. Un recorte de GEBCO a 15″ que dé el usuario es mejor.
- \`zona.json\`: lo mismo en números (cajas en oeste, sur, este, norte; años históricos; \`anio\` es el del deslizador).
${deLaApp(version)}`;
}

/**
 * Comparte el archivo, en un móvil cuyo navegador lo permita (Chrome solo deja
 * compartir algunos tipos de archivo, y Firefox ninguno), o lo descarga.
 * Devuelve 'compartido', 'descargado' o 'cancelado'.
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
