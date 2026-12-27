/**
 * Service worker: hace que la app funcione sin conexión.
 *
 * - Al instalarse, guarda en la caché todo lo que la app necesita para
 *   arrancar (la lista ESENCIALES). Esos archivos se sirven siempre desde la
 *   caché, así que la app abre al instante y sin red.
 * - Cada versión de la app cambia VERSION. El navegador detecta que este
 *   archivo ha cambiado, instala la versión nueva con su propia caché y borra
 *   la anterior; la app avisa de que hay versión nueva y ofrece recargar.
 * - El resto de archivos de la app (los datos de ejemplo, los biomas, el
 *   relieve, las costas de la prehistoria) se piden primero a la red y, si no
 *   hay conexión, se sirven de la caché: los biomas (~1 MB) solo se descargan
 *   si se encienden; del relieve, las teselas que se ven; de las costas, las
 *   de las épocas que se visitan. Desde entonces funcionan sin conexión.
 * - Las peticiones a otros dominios (la API de GitHub) no pasan por aquí: los
 *   datos sincronizados se guardan aparte, en IndexedDB (ver js/almacen.js).
 *
 * Si se añade un archivo que la app necesita para arrancar, hay que añadirlo
 * a ESENCIALES y subir VERSION.
 */

const VERSION = '0.21.1';
const CACHE = `mapa-historico-${VERSION}`;
const PREFIJO = 'mapa-historico-';

const MODULOS = ['aguas', 'aguas-hilo', 'ajustes', 'almacen', 'app', 'area', 'areas-bioma', 'cambios', 'cambios-almacen', 'cercanos', 'colores', 'comparar', 'config', 'cortar-mar', 'costas', 'costas-armar', 'costas-hilo', 'csv', 'curvas', 'datos', 'deslizador', 'dibujo', 'dibujo-barra', 'dibujo-capas', 'dibujo-lienzo', 'diferencias', 'editor', 'editor-datos', 'editor-formas', 'editor-imagenes', 'editor-texto', 'encuadre', 'escala', 'etiquetas', 'exportar', 'fechas', 'formas', 'fronteras', 'fronteras-cliente', 'fronteras-cosidas', 'fronteras-hilo', 'github', 'hielo', 'hilo', 'iconos', 'leyenda', 'manchas', 'mapa', 'markdown', 'mascaras', 'medir', 'miniatura', 'mis-cambios', 'mis-paquetes', 'modelo', 'ocultos', 'ocupado', 'paisaje', 'paisaje-celdas', 'paisaje-pintor', 'paneles', 'paquete', 'parcelas', 'parcelas-hilo', 'precision', 'pregunta', 'puntero', 'recargas', 'recorte', 'rejilla', 'relieve-alturas', 'relieve-hilo', 'relieve-propio', 'relojes', 'remates', 'rios', 'signos', 'signos-capa', 'signos-hilo', 'signos-teselas', 'siluetas', 'siluetas-hilo', 'solo-seleccion', 'suaves', 'tandas', 'terreno', 'tesela-vectorial', 'texturas', 'tiempo', 'trama', 'trama-capa', 'trazos', 'trozos', 'ultimo', 'visor', 'zip', 'zonas', 'zonas-geografia'];
const RANGOS_GLIFOS = ['0-255', '256-511', '512-767', '768-1023', '1024-1279', '7680-7935', '8192-8447', '8448-8703', '8704-8959'];
const ICONOS_CATEGORIAS = ['campfire', 'coins', 'compass', 'crown', 'flask', 'palette', 'pray', 'swords', 'users-group'];

const ESENCIALES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  ...MODULOS.map(m => `js/${m}.js`),
  'js/maplibre-hilo.mjs',
  'vendor/maplibre-gl/maplibre-gl.mjs',
  'vendor/maplibre-gl/maplibre-gl-worker.mjs',
  'vendor/maplibre-gl/maplibre-gl.css',
  'vendor/marked/marked.esm.js',
  'vendor/dompurify/purify.es.mjs',
  'vendor/polygon-clipping/polygon-clipping.esm.js',
  // Mermaid solo se carga al abrir un esquema, pero se guarda ya para que los esquemas funcionen sin conexión.
  'vendor/mermaid/mermaid.min.js',
  ...['Noto Sans Regular', 'Noto Sans Italic'].flatMap(fuente => RANGOS_GLIFOS.map(r => `vendor/fuentes/${fuente}/${r}.pbf`)),
  ...['idiomas', 'interfaz', 'categorias', 'calendarios', 'ajustes', 'biomas'].map(n => `config/${n}.csv`),
  ...ICONOS_CATEGORIAS.map(n => `config/iconos/${n}.svg`),
  ...['tierra', 'oceano', 'costa'].map(n => `base/fisica/${n}.geojson`),
  // Los ríos y los lagos de cada época.
  ...['rios', 'lagos', 'costas'].map(n => `base/aguas/${n}.geojson`),
  // Las fronteras históricas: la capa base se ve siempre, así que se guardan con la app.
  'base/fronteras/fronteras.topo.json',
  'base/fronteras/rellenos.topo.json',
  'base/fronteras/indice.json',
  'base/fronteras/cosidas.json',
  'base/fronteras/ohm.topo.json',
  'base/fronteras/ohm-indice.json',
  // El hielo de cada época (cerca de 1 MB).
  'base/hielo/hielo.topo.json',
  'base/hielo/indice.json',
  'base/lugares.csv',
  'base/nombres.csv',
  'iconos/icono.svg',
  'iconos/icono-192.png',
];

self.addEventListener('install', evento => {
  evento.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // cache: 'reload' salta la caché HTTP del navegador, para no guardar archivos de la versión anterior.
    await cache.addAll(ESENCIALES.map(ruta => new Request(ruta, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', evento => {
  evento.waitUntil((async () => {
    for (const nombre of await caches.keys()) {
      if (nombre.startsWith(PREFIJO) && nombre !== CACHE) await caches.delete(nombre);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', evento => {
  const peticion = evento.request;
  const url = new URL(peticion.url);
  if (peticion.method !== 'GET' || url.origin !== self.location.origin) return;
  evento.respondWith(responder(peticion, url));
});

async function responder(peticion, url) {
  // Si una versión más nueva ya ha borrado esta caché, no se vuelve a crear: se va a la red.
  if (!(await caches.has(CACHE))) return fetch(peticion);
  const cache = await caches.open(CACHE);
  // Los esenciales, desde la caché (la ruta sin parámetros: index.html?datos=… es el mismo archivo).
  const guardada = await cache.match(peticion, { ignoreSearch: url.pathname.endsWith('/') || url.pathname.endsWith('.html') });
  if (guardada && esEsencial(url)) return guardada;
  try {
    const respuesta = await fetch(peticion);
    // También se guardan los 404: sin conexión, un archivo que no existe sigue sin existir.
    if ((respuesta.status === 200 || respuesta.status === 404) && respuesta.type === 'basic') cache.put(peticion, respuesta.clone()).catch(() => {});
    return respuesta;
  } catch (error) {
    if (guardada) return guardada;
    throw error;
  }
}

/** ¿Es uno de los archivos de ESENCIALES? */
function esEsencial(url) {
  const base = new URL('./', self.location.href).pathname;
  const ruta = decodeURIComponent(url.pathname.slice(base.length));
  return ruta === '' || ESENCIALES.includes(ruta);
}
