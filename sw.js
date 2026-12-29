/**
 * Service worker: hace que la app funcione sin conexión y que cada versión
 * nueva descargue solo lo que ha cambiado.
 *
 * La lista de los archivos de la app (sw-archivos.js, que hace
 * herramientas/archivos_sw.py) dice la huella de cada uno, un resumen de su
 * contenido. Se guardan todos en una sola caché, con su ruta y su huella
 * («js/app.js?h=1f0c…»):
 *
 * - Los esenciales, lo que la app necesita para abrir, al instalarse esta
 *   versión. Los que ya estaban con la misma huella no se descargan otra vez, y
 *   si la instalación se corta, sigue por donde iba.
 * - Los demás (las costas de la prehistoria, el relieve y los biomas), la
 *   primera vez que se piden, o todos con el botón de los ajustes
 *   (js/descargas.js), que lo pide con mensajes: 'falta' y 'bajar'.
 * - Una vez guardado, un archivo se sirve siempre de la caché: la app abre al
 *   instante y sin red. Al activarse, esta versión borra lo que ya no usa.
 *
 * Lo que no está en la lista (los datos de una prueba, por ejemplo) se pide a la
 * red y, sin conexión, se sirve lo último que se guardó. Las peticiones a otros
 * dominios (la API de GitHub) no pasan por aquí: los datos sincronizados se
 * guardan aparte, en IndexedDB (js/almacen.js).
 *
 * Cada versión de la app cambia VERSION, que es lo que mira el navegador para
 * saber que hay una nueva; la app avisa y ofrece recargar.
 */

const VERSION = '0.22.0';
importScripts(`sw-archivos.js?${VERSION}`); // define self.ARCHIVOS

const PREFIJO = 'mapa-historico-';
const CACHE = `${PREFIJO}archivos`;
const A_LA_VEZ = 8; // descargas al instalarse
const { esenciales, aparte } = self.ARCHIVOS;
const ARCHIVOS = new Map(Object.entries({ ...esenciales, ...aparte })); // ruta → [huella, bytes, bytes que viajan]
const CARPETAS = new Set([...ARCHIVOS.keys()].filter(ruta => ruta.includes('/')).map(ruta => ruta.split('/')[0]));

const direccion = ruta => new URL(ruta, self.registration.scope).href;
/** Con qué dirección se guarda un archivo de la lista. */
const claveDe = ruta => direccion(`${ruta}?h=${ARCHIVOS.get(ruta)[0]}`);
/** La huella de un contenido: el principio de su SHA-256, como en la lista. */
const huellaDe = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].slice(0, 6).map(b => b.toString(16).padStart(2, '0')).join('');

/** Hace algo con cada elemento de una lista, unos cuantos a la vez. */
async function enTandas(lista, cuantos, hacer) {
  const cola = [...lista];
  await Promise.all(Array.from({ length: cuantos }, async () => { while (cola.length) await hacer(cola.shift()); }));
}

// ── Instalar y activar ────────────────────────────────────────────────────

self.addEventListener('install', evento => evento.waitUntil(instalar()));
self.addEventListener('activate', evento => evento.waitUntil(limpiar().then(() => self.clients.claim())));

async function instalar() {
  const hay = await guardadas();
  await aprovechar(hay);
  const primera = !self.registration.active;
  await enTandas(Object.keys(esenciales).filter(ruta => !hay.has(claveDe(ruta))), A_LA_VEZ, ruta => descargar(ruta, primera));
  await self.skipWaiting();
}

/** Las direcciones de todo lo que hay guardado. */
const guardadas = async () => new Set((await (await caches.open(CACHE)).keys()).map(({ url }) => url));

/**
 * Hasta la 0.21, cada versión tenía su caché, con las rutas sin huella: lo que
 * hay en ellas y no ha cambiado se pasa a la de ahora.
 */
async function aprovechar(hay) {
  const viejas = await Promise.all((await caches.keys()).filter(nombre => nombre.startsWith(PREFIJO) && nombre !== CACHE).map(nombre => caches.open(nombre)));
  if (!viejas.length) return;
  await enTandas([...ARCHIVOS.keys()].filter(ruta => !hay.has(claveDe(ruta))), 4, async ruta => {
    for (const cache of viejas) {
      const respuesta = await cache.match(direccion(ruta), { ignoreSearch: true });
      if (!respuesta?.ok) continue;
      const bytes = await respuesta.arrayBuffer();
      if (await huellaDe(bytes) !== ARCHIVOS.get(ruta)[0]) continue;
      await guardar(ruta, bytes, respuesta.headers.get('Content-Type'));
      hay.add(claveDe(ruta));
      return;
    }
  });
}

/** Borra lo que esta versión no usa: los archivos que han cambiado o ya no están, y las cachés de las versiones de antes de la 0.22. */
async function limpiar() {
  for (const nombre of await caches.keys()) if (nombre.startsWith(PREFIJO) && nombre !== CACHE) await caches.delete(nombre);
  const cache = await caches.open(CACHE), valen = new Set([...ARCHIVOS.keys()].map(claveDe));
  for (const peticion of await cache.keys()) if (!valen.has(peticion.url)) await cache.delete(peticion);
}

// ── Descargar y guardar ───────────────────────────────────────────────────

/** Una respuesta con esos bytes, sin dirección propia: vale para la petición a la que conteste. */
const respuestaCon = (bytes, tipo) => new Response(bytes, { headers: tipo ? { 'Content-Type': tipo } : {} });

/** Lo que hay guardado con una dirección. Si el navegador no puede leerlo (le falta sitio, se ha estropeado), como si no estuviera: se descarga. */
const buscar = clave => caches.open(CACHE).then(cache => cache.match(clave)).catch(() => undefined);

async function guardar(ruta, bytes, tipo) {
  await (await caches.open(CACHE)).put(claveDe(ruta), respuestaCon(bytes, tipo));
}

const enCamino = new Map(); // ruta → lo que devuelve descargar: si se pide otra vez mientras tanto, no se descarga dos veces

/**
 * Descarga un archivo de la lista y lo guarda. Lanza un error sin conexión, si
 * el servidor no lo da (`estado`) o si no cabe (`sinSitio`, con los `bytes`).
 * @param {boolean} primera  la app se instala por primera vez: la página acaba de
 *   descargar casi todo, y vale lo que tenga el navegador si es lo de la lista
 * @returns {Promise<{bytes: ArrayBuffer, tipo: string}>}
 */
function descargar(ruta, primera = false) {
  if (!enCamino.has(ruta)) enCamino.set(ruta, traer(ruta, primera).finally(() => enCamino.delete(ruta)));
  return enCamino.get(ruta);
}

async function traer(ruta, primera) {
  const [huella] = ARCHIVOS.get(ruta);
  let bytes, tipo, es = false;
  // Con la huella en la dirección, ni el navegador ni el servidor pueden dar una copia de una versión anterior.
  for (const [cual, cache] of [...(primera ? [[ruta, 'default']] : []), [`${ruta}?h=${huella}`, 'no-cache']]) {
    const respuesta = await fetch(direccion(cual), { cache });
    if (!respuesta.ok) throw Object.assign(new Error(`${ruta}: ${respuesta.status}`), { estado: respuesta.status });
    [bytes, tipo] = [await respuesta.arrayBuffer(), respuesta.headers.get('Content-Type')];
    es = await huellaDe(bytes) === huella;
    if (es) break;
  }
  // Un archivo cambiado sin rehacer la lista: se usa igual, o la app no se podría instalar.
  if (!es) console.warn(`${ruta} no es como dice sw-archivos.js: falta pasar herramientas/archivos_sw.py`);
  try {
    await guardar(ruta, bytes, tipo);
  } catch (error) {
    throw Object.assign(new Error(`${ruta}: ${error.message}`), { sinSitio: true, bytes, tipo });
  }
  return { bytes, tipo };
}

// ── Responder a la app ────────────────────────────────────────────────────

self.addEventListener('fetch', evento => {
  const { request } = evento, url = new URL(request.url);
  if (request.method === 'GET' && url.origin === self.location.origin) evento.respondWith(responder(request, url));
});

async function responder(peticion, url) {
  const ruta = decodeURIComponent(url.pathname.slice(new URL(self.registration.scope).pathname.length)) || 'index.html';
  if (ARCHIVOS.has(ruta)) {
    const guardada = await buscar(claveDe(ruta));
    if (guardada) return guardada;
    try {
      const { bytes, tipo } = await descargar(ruta);
      return respuestaCon(bytes, tipo);
    } catch (error) {
      if (error.sinSitio) return respuestaCon(error.bytes, error.tipo);
      if (error.estado) return new Response(null, { status: error.estado });
      await decirQueFalta(ruta);
      throw error;
    }
  }
  try {
    const respuesta = await fetch(peticion);
    // También se guardan los 404: sin conexión, un archivo que no existe sigue sin existir.
    if ((respuesta.status === 200 || respuesta.status === 404) && respuesta.type === 'basic') {
      const copia = respuesta.clone();
      caches.open(CACHE).then(cache => cache.put(peticion, copia)).catch(() => {});
    }
    return respuesta;
  } catch (error) {
    const guardada = await buscar(peticion);
    if (guardada) return guardada;
    // De las carpetas de la app, en la lista está todo: lo que no, no existe.
    if (CARPETAS.has(ruta.split('/')[0])) return new Response(null, { status: 404 });
    throw error;
  }
}

/** Sin conexión, la app ha pedido un archivo que no está guardado: se le dice, para que avise de lo que no se ve. */
async function decirQueFalta(ruta) {
  for (const cliente of await self.clients.matchAll({ type: 'window' })) cliente.postMessage({ tipo: 'sin-red', ruta });
}

// ── Lo que pide js/descargas.js ───────────────────────────────────────────

self.addEventListener('message', evento => {
  const { tipo, ruta } = evento.data || {}, contestar = datos => evento.ports[0]?.postMessage(datos);
  if (tipo === 'falta') evento.waitUntil(loQueFalta().then(contestar, error => contestar({ error: error.message })));
  if (tipo === 'bajar') evento.waitUntil(bajar(ruta).then(contestar));
});

/** Guarda un archivo de la lista. Si no se puede, dice por qué: {error, estado (el del servidor), sinSitio}. */
async function bajar(ruta) {
  try {
    if (!ARCHIVOS.has(ruta)) throw Object.assign(new Error(`${ruta} no está en la lista`), { estado: 404 });
    await descargar(ruta);
    return {};
  } catch ({ message, estado, sinSitio }) {
    return { error: message, estado, sinSitio };
  }
}

/** Los archivos de la app que aún no están guardados, con lo que viaja de cada uno, y lo que ocupan todos: {falta: [[ruta, bytes], …], ocupa}. */
async function loQueFalta() {
  const hay = await guardadas();
  return {
    falta: [...ARCHIVOS].filter(([ruta]) => !hay.has(claveDe(ruta))).map(([ruta, [, , viajan]]) => [ruta, viajan]),
    ocupa: [...ARCHIVOS.values()].reduce((suma, [, bytes]) => suma + bytes, 0),
  };
}
