/**
 * «Medir rendimiento» (en los ajustes): lo fluido que va el mapa en este
 * dispositivo, con los datos que tiene y en la vista en la que se está. Mueve
 * el mapa y el tiempo unos segundos y mide lo que cuesta cada cosa; sale un
 * texto para copiar y pasárselo a Claude, que no puede saberlo de otra manera.
 * No se envía nada a ningún sitio.
 *
 * El texto va siempre en español: es para quien programa la app, no parte de
 * ella. Cómo se lee, en docs/arquitectura.md («Medir el rendimiento»).
 */

import { mascarasAplazadas } from './mascaras.js';

const GESTO_MS = 3000;
const PASOS = 7; // los que ve el usuario en la barra
const MENOS = 0.7; // la resolución reducida con la que se repite el primer gesto

/** Lo que se quita, de uno en uno, para saber cuánto pesa en cada fotograma. */
const GRUPOS = [
  ['relieve', c => /^relieve/.test(c.id)],
  ['biomas', c => /^(paisaje|bioma-|areas-bioma|parcelas|(oasis|pantano)($|-suave))/.test(c.id)],
  ['árboles y juncos', c => /^(texturas|(oasis|pantano)-signos)/.test(c.id)],
  ['fronteras', c => /^fronteras-(?!nombre)/.test(c.id)],
  ['manchas, áreas y rutas', c => /^(mancha-|geo-(?!etiqueta)|rutas)/.test(c.id)],
  ['mar, costa, ríos y hielo', c => /^(oceano|costa|mar-|tierra|lagos|rios|remates|geografia-(?!nombre)|hielo|reticula)/.test(c.id)],
  ['rótulos y símbolos', c => c.type === 'symbol'],
];

const ahora = () => performance.now();
const espera = ms => new Promise(r => setTimeout(r, ms));
const cifra = x => (x >= 100 ? String(Math.round(x)) : x.toFixed(1));
const enOrden = lista => [...lista].sort((a, b) => a - b);
const centil = (lista, p) => (lista.length ? enOrden(lista)[Math.min(lista.length - 1, Math.floor(lista.length * p))] : 0);
/** La media sin la quinta parte más lenta: ni un tropiezo suelto la cambia ni depende de lo fino que sea el reloj. */
const media = lista => { const l = enOrden(lista).slice(0, Math.max(1, Math.round(lista.length * 0.8))); return l.reduce((a, b) => a + b, 0) / l.length; };

/** Espera a que esté en el mapa todo lo de la vista y el año de ahora (como mucho `tope` ms); devuelve cuánto tardó. */
async function asentar(mapa, tope = 8000) {
  const inicio = ahora();
  let ultimo = inicio; // la última vez que faltaba algo
  for (let seguidos = 0; seguidos < 5 && ahora() - inicio < tope;) {
    if (mapa.alDia() && mapa.map.loaded() && !mapa.map.isMoving()) seguidos++; else { seguidos = 0; ultimo = ahora(); }
    await new Promise(requestAnimationFrame);
  }
  return ultimo - inicio;
}

/** Los bloqueos del hilo principal mientras se mide, con quién los causa si el navegador lo dice (hoy, solo los de la familia de Chrome). */
function vigilarBloqueos() {
  const tipo = ['long-animation-frame', 'longtask'].find(t => window.PerformanceObserver?.supportedEntryTypes?.includes(t));
  const lista = [];
  const observador = tipo ? new PerformanceObserver(r => lista.push(...r.getEntries())) : null;
  observador?.observe({ type: tipo });
  return {
    hay: Boolean(tipo), lista,
    entre: (a, b) => { lista.push(...(observador?.takeRecords() ?? [])); return lista.filter(x => x.startTime + x.duration > a && x.startTime < b); },
    parar: () => observador?.disconnect(),
  };
}

/**
 * Hace un gesto y apunta, de cada fotograma, los ms que pasan hasta el
 * siguiente y los que tarda MapLibre en prepararlo. Si lo segundo es mucho
 * menos que lo primero, lo que va lento es la tarjeta gráfica. También, para el
 * del tiempo, cuántas tandas se acaban (tandas.js) y cuánto hace, en cada
 * fotograma, del año del que es lo que se ve (`atraso`).
 */
async function durante({ map, tandas }, gesto) {
  const entre = [], preparar = [], atraso = [], original = map._render, hechas = tandas.hechas;
  const inicio = ahora();
  let antes = null, seguir = true;
  const cuadro = t => { if (antes !== null) entre.push(t - antes); antes = t; atraso.push(ahora() - Math.max(inicio, tandas.ultima)); if (seguir) requestAnimationFrame(cuadro); };
  requestAnimationFrame(cuadro);
  if (typeof original === 'function') {
    map._render = function (...datos) { const t = ahora(); try { return original.apply(this, datos); } finally { preparar.push(ahora() - t); } };
  }
  try { await gesto(); } finally { seguir = false; delete map._render; }
  return { entre, preparar, atraso, tandas: tandas.hechas - hechas, inicio, fin: ahora() };
}

/** Mueve el mapa a velocidad constante y espera a que llegue (al cancelar, el mapa se para y esto lanza el motivo). */
async function ir(map, senal, movimiento) {
  await new Promise(r => { map.once('moveend', r); movimiento({ essential: true, easing: x => x }); });
  senal.throwIfAborted();
}

/** Los gestos de siempre, a la velocidad de un dedo; cada uno acaba donde empezó. */
const GESTOS = {
  async mover({ map, senal }) {
    const { clientWidth: ancho, clientHeight: alto } = map.getContainer();
    for (const s of [1, -1]) await ir(map, senal, o => map.panBy([s * ancho * 0.9, s * alto * 0.5], { ...o, duration: GESTO_MS / 2 }));
  },
  async zoom({ map, senal }) {
    const z = map.getZoom();
    for (const [a, parte] of [[z + 1.5, 0.35], [z - 1, 0.45], [z, 0.2]]) await ir(map, senal, o => map.easeTo({ ...o, zoom: a, duration: GESTO_MS * parte }));
  },
  /** Los años que se ven en la regla, de punta a punta, volviendo al de partida. */
  async tiempo({ deslizador, senal }) {
    const t = deslizador.anio, k = deslizador.ventana, inicio = ahora();
    for (let x = 0; x < 1; x = (ahora() - inicio) / GESTO_MS) {
      deslizador.irA(t + k * Math.sin(2 * Math.PI * x));
      await new Promise(requestAnimationFrame);
      senal.throwIfAborted();
    }
    deslizador.irA(t);
  },
};

/**
 * Lo que cuesta un fotograma entero, en ms: preparar las órdenes (procesador) y, en total, hasta que la tarjeta gráfica
 * las acaba. Se dibujan seguidos, sin esperar a la pantalla; leer un píxel obliga a esperar a la tarjeta.
 */
function coste(map, gl) {
  const pixel = new Uint8Array(4), cpu = [], total = [];
  const dibujar = () => { const a = ahora(); map.redraw(); const b = ahora(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); return [b - a, ahora() - a]; };
  dibujar(); dibujar();
  for (const inicio = ahora(); total.length < 5 || (ahora() - inicio < 200 && total.length < 60);) {
    const [c, t] = dibujar();
    cpu.push(c); total.push(t);
  }
  return { cpu: media(cpu), total: media(total) };
}

/** Lo mismo sin dibujar las capas que diga `fuera` (sin quitarlas del estilo, que obligaría a rehacer sus teselas). */
function costeSin(map, gl, fuera) {
  const { painter } = map, original = painter.renderLayer;
  let quitadas = 0;
  painter.renderLayer = function (...datos) {
    const capa = datos.find(d => typeof d?.isHidden === 'function');
    if (capa && fuera(capa)) { quitadas++; return undefined; }
    return original.apply(this, datos);
  };
  try { return { ...coste(map, gl), quitadas }; } finally { delete painter.renderLayer; }
}

/** Cuántas órdenes de dibujo y cuántos triángulos lleva un fotograma. */
function contarOrdenes(map, gl) {
  let ordenes = 0, triangulos = 0;
  const cuenta = { drawElements: a => a[1], drawArrays: a => a[2], drawArraysInstanced: a => (a[2] - 2) * 3 * a[3] };
  for (const [nombre, indices] of Object.entries(cuenta)) {
    gl[nombre] = function (...a) { ordenes++; triangulos += indices(a) / 3; return Object.getPrototypeOf(this)[nombre].apply(this, a); };
  }
  try { map.redraw(); } finally { for (const nombre of Object.keys(cuenta)) delete gl[nombre]; }
  return { ordenes, triangulos };
}

function nombreDeLaTarjeta(gl) {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
}

/** Los trozos de código que más bloquearon: función, archivo, cuántas veces y la peor. */
function culpables(bloqueos) {
  const por = new Map();
  for (const s of bloqueos.flatMap(b => b.scripts ?? [])) {
    const nombre = `${s.sourceFunctionName || s.invoker || '?'} (${String(s.sourceURL || '').split('/').pop().split('?')[0] || '?'})`;
    const x = por.get(nombre) ?? por.set(nombre, { veces: 0, peor: 0, suma: 0 }).get(nombre);
    x.veces++; x.suma += s.duration; x.peor = Math.max(x.peor, s.duration);
  }
  return [...por].sort((a, b) => b[1].suma - a[1].suma).slice(0, 6).map(([n, x]) => `${n} ×${x.veces}, peor ${Math.round(x.peor)} ms`);
}

/**
 * Mide y devuelve el texto. Deja el mapa, el año y la resolución como estaban, también si se cancela.
 * @param {object} p
 * @param p.app       la app (mapa, deslizador, cfg, modelo)
 * @param {string} p.version
 * @param {(hechos: number, total: number) => void} p.alAvanzar
 * @param {AbortSignal} p.senal  para cancelar a medias (lanza su motivo)
 * @returns {Promise<{texto: string, sinTarjeta: boolean}>}
 */
export async function medir({ app, version, alAvanzar, senal }) {
  const { mapa, deslizador, cfg } = app, { map } = mapa;
  const lienzo = map.getCanvas(), gl = lienzo.getContext('webgl2');
  const vista = { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() }, anio = deslizador.anio;
  const bloqueos = vigilarBloqueos();
  let hechos = 0, oculta = document.hidden;
  const alOcultar = () => { oculta ||= document.hidden; };
  document.addEventListener('visibilitychange', alOcultar);
  const paso = async () => { senal.throwIfAborted(); alAvanzar(hechos++, PASOS); await espera(60); };
  const parar = () => map.stop();
  senal.addEventListener('abort', parar);
  const gestos = [];
  const gesto = async (nombre, hacer) => {
    await paso();
    const g = await durante(mapa, () => hacer({ map, deslizador, senal }));
    gestos.push([nombre, g, await asentar(mapa)]);
    senal.throwIfAborted();
  };

  try {
    await paso();
    await asentar(mapa);
    const reposo = (await durante(mapa, () => espera(500))).entre;
    const { ordenes, triangulos } = contarOrdenes(map, gl);
    const capas = map.getLayersOrder().map(id => map.getLayer(id)), encendidas = capas.filter(c => !c.isHidden(map.getZoom())).length;
    const lineas = [
      `Mapa histórico ${version} · rendimiento · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
      `Navegador: ${navigator.userAgent}`,
      `Tarjeta gráfica: ${nombreDeLaTarjeta(gl)}`,
      `Procesador: ${navigator.hardwareConcurrency ?? '?'} núcleos; memoria: ${navigator.deviceMemory ? `${navigator.deviceMemory} GB o más` : '?'}${performance.memory ? `, la app usa ${Math.round(performance.memory.usedJSHeapSize / 1e6)} MB` : ''}`,
      `Pantalla: ${screen.width}×${screen.height} a ${cifra(window.devicePixelRatio)}×, ${Math.round(1000 / centil(reposo, 0.5))} Hz; mapa de ${lienzo.width}×${lienzo.height} píxeles (${cifra(map.getPixelRatio())}×)`,
      `Vista: ${vista.center.lat.toFixed(2)}, ${vista.center.lng.toFixed(2)}, zoom ${vista.zoom.toFixed(1)}, año ${Math.round(anio)} ±${Math.round(deslizador.ventana)}`,
      `Opciones: fronteras ${mapa.estiloFronteras}; paisaje ${mapa.modoPaisaje}${mapa.modoPaisaje === 'biomas' && !mapa.texturas ? ' sin texturas' : ''}; relieve ${mapa.relieve ? 'sí' : 'no'}; menos resolución ${mapa.ahorro ? 'sí' : 'no'}; plano desde el zoom ${cfg.ajuste('mapa.zoom_plano', '6')}`,
      `Datos: ${app.modo}${app.vistaPrevia ? ' con la vista previa de un paquete' : ''}, ${app.modelo.elementos.size} elementos, ${app.modelo.formas?.size ?? '?'} formas`,
      `Un fotograma: ${ordenes} órdenes de dibujo, ${Math.round(triangulos / 1000)} mil triángulos; ${encendidas} capas encendidas de ${capas.length}; máscaras aplazadas: ${mascarasAplazadas() ? 'sí' : 'no'}`,
    ];

    await gesto('mover, la primera vez', GESTOS.mover);
    await gesto('mover, otra vez', GESTOS.mover);
    const densidad = map.getPixelRatio();
    map.setPixelRatio(densidad * MENOS);
    await gesto(`mover, al ${MENOS * 100} % de resolución`, GESTOS.mover);
    map.setPixelRatio(densidad);
    await gesto('zoom', GESTOS.zoom);
    await gesto('tiempo', GESTOS.tiempo);

    await paso();
    // El paso del deslizador entero, sin dibujar: lo que hace la app en el hilo principal cada vez que cambia el año.
    const pasos = [];
    for (let i = 0; i < 40; i++) {
      const t = ahora();
      deslizador.onCambio(anio + deslizador.ventana * Math.sin(i / 6), deslizador.aniosPorPixel);
      pasos.push(ahora() - t);
      if (i % 10 === 9) await espera(20);
    }
    deslizador.irA(anio);
    await asentar(mapa);

    const costes = [];
    for (const parte of [1, MENOS, 0.5]) {
      senal.throwIfAborted();
      map.setPixelRatio(densidad * parte);
      costes.push([parte, coste(map, gl)]);
      await espera(30);
    }
    map.setPixelRatio(densidad);
    await asentar(mapa);
    const todo = coste(map, gl), sin = [];
    for (const [nombre, fuera] of typeof map.painter?.renderLayer === 'function' ? GRUPOS : []) {
      senal.throwIfAborted();
      const c = costeSin(map, gl, fuera);
      if (c.quitadas) sin.push([nombre, todo.total - c.total]);
      await espera(30);
    }
    alAvanzar(PASOS, PASOS);

    lineas.push('', 'Gestos de 3 s: fotogramas por segundo; ms entre fotogramas (mediana · 95 % · el peor); ms que tarda en preparar cada uno (mediana · 95 %); bloqueos de más de 50 ms; lo que tarda en asentarse');
    for (const [nombre, { entre, preparar, atraso, tandas, inicio, fin }, asentado] of gestos) {
      const b = bloqueos.entre(inicio, fin);
      lineas.push(`  ${nombre}: ${Math.round(1000 * entre.length / entre.reduce((x, y) => x + y, 1e-6))}/s; ${cifra(centil(entre, 0.5))} · ${cifra(centil(entre, 0.95))} · ${cifra(Math.max(...entre, 0))}; ${cifra(centil(preparar, 0.5))} · ${cifra(centil(preparar, 0.95))}; `
        + `${bloqueos.hay ? `${b.length}${b.length ? ` (el peor, ${Math.round(Math.max(...b.map(x => x.duration)))} ms)` : ''}` : 'bloqueos: ?'}; ${Math.round(asentado)} ms`);
      if (nombre === 'tiempo') lineas.push(`    el mapa se pone al día ${cifra(1000 * tandas / (fin - inicio))} veces por segundo; va ${Math.round(centil(atraso, 0.5))} ms por detrás (95 %: ${Math.round(centil(atraso, 0.95))})`);
    }
    lineas.push('', 'Coste de dibujar un fotograma: ms en total (de ellos, preparar las órdenes)');
    for (const [parte, c] of costes) lineas.push(`  al ${Math.round(parte * 100)} % de resolución: ${cifra(c.total)} (${cifra(c.cpu)})`);
    if (sin.length) lineas.push(`  lo que pesa cada cosa: ${sin.sort((a, b) => b[1] - a[1]).map(([n, ms]) => `${n} ${cifra(Math.max(0, ms))}`).join('; ')}`);
    lineas.push(`Cambiar el año (sin dibujar): ${pasos.length ? `${media(pasos).toFixed(2)} ms cada paso, el peor ${cifra(Math.max(...pasos))}` : '?'}`);
    const causas = culpables(gestos.flatMap(([, g]) => bloqueos.entre(g.inicio, g.fin)));
    if (causas.length) lineas.push(`Lo que más bloqueó: ${causas.join('; ')}`);
    if (oculta) lineas.push('(!) La app no estuvo a la vista todo el rato: los números no valen, hay que repetirlo.');
    return { texto: lineas.join('\n'), sinTarjeta: /swiftshader|llvmpipe|softpipe|software|basic render/i.test(nombreDeLaTarjeta(gl)) };
  } finally {
    bloqueos.parar();
    document.removeEventListener('visibilitychange', alOcultar);
    senal.removeEventListener('abort', parar);
    mapa.setAhorro(mapa.ahorro); // la resolución de antes, siguiendo a la de la pantalla
    map.jumpTo(vista);
    deslizador.irA(anio);
  }
}

const escapar = texto => String(texto).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** El diálogo: mientras mide, un cartel arriba que deja ver el mapa (y que no se toque); al acabar, el texto para copiar. */
export async function medirRendimiento({ app, version }) {
  const t = clave => escapar(app.cfg.t(clave));
  const control = new AbortController();
  const dialogo = document.createElement('dialog');
  dialogo.className = 'pregunta medir midiendo';
  dialogo.innerHTML = `
    <form method="dialog">
      <h2>${t('ajustes.medir_boton')}</h2>
      <p class="pregunta-texto" role="status">${t('medir.midiendo')}</p>
      <progress max="${PASOS}" value="0"></progress>
      <div class="pregunta-pie"><button type="submit" class="pregunta-cancelar">${t('editor.cancelar')}</button></div>
    </form>`;
  dialogo.addEventListener('close', () => { control.abort(); dialogo.remove(); });
  document.body.append(dialogo);
  dialogo.showModal();
  const barra = dialogo.querySelector('progress');
  let resultado;
  try {
    resultado = await medir({ app, version, senal: control.signal, alAvanzar: n => { barra.value = n; } });
  } catch (error) {
    if (control.signal.aborted) return; // se canceló
    dialogo.close();
    throw error;
  }
  dialogo.classList.remove('midiendo');
  dialogo.querySelector('form').innerHTML = `
    <h2>${t('ajustes.medir_boton')}</h2>
    ${resultado.sinTarjeta ? `<p class="pregunta-texto medir-aviso">${t('medir.sin_tarjeta')}</p>` : ''}
    <p class="pregunta-texto">${t('medir.listo')}</p>
    <textarea readonly rows="12" spellcheck="false" aria-label="${t('ajustes.medir_boton')}"></textarea>
    <div class="pregunta-pie">
      <button type="submit" class="pregunta-cancelar">${t('panel.cerrar')}</button>
      <button type="button" class="pregunta-cancelar principal">${t('medir.copiar')}</button>
    </div>`;
  const cuadro = dialogo.querySelector('textarea'), copiar = dialogo.querySelector('.principal');
  cuadro.value = resultado.texto;
  copiar.focus();
  copiar.addEventListener('click', async () => {
    cuadro.select();
    try { await navigator.clipboard.writeText(resultado.texto); } catch { document.execCommand('copy'); } // sin permiso, lo seleccionado
    copiar.textContent = app.cfg.t('medir.copiado');
  });
}
