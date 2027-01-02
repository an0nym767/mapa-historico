/**
 * Los signos en el mapa (signos.js): capas propias de MapLibre («custom») que
 * los pintan con la tarjeta gráfica.
 *
 * Qué signo hay en cada sitio y en qué años se ve se calcula una vez por tesela
 * en otro hilo (signos-teselas.js) y se guarda en la tarjeta gráfica. Desde
 * ahí, mover el mapa, acercarse o cambiar de año no calcula nada: en cada
 * fotograma, el shader pone cada signo en su sitio, siempre del mismo tamaño
 * en la pantalla, y decide si se ve (en sus años) y cuánto (los que aparecen
 * con el zoom). Hasta la 0.17.3 eran una capa de símbolos de MapLibre que se
 * rehacía cuatro veces por segundo mientras se movía el mapa, y se notaba.
 *
 * Las teselas que hacen falta se miran al pintar: las de la vista y, después,
 * las de alrededor. Mientras llega una, se pinta en su sitio la de un zoom
 * anterior (o las del siguiente) que ya estuviera: llevan los mismos puntos.
 *
 * Con el mapa inclinado, lo lejano lleva menos signos y más pequeños (raleo, en
 * horizonte.js): como si se viera con menos zoom. Muy inclinado, con el horizonte
 * a la vista, sus teselas son también de menos zoom: hasta allí, del zoom del
 * centro harían falta cientos.
 */

import { Hilo } from './hilo.js';
import { RALEO_EN_SHADER, camara, raleo } from './horizonte.js';
import { mercX, mercY } from './rejilla.js';
import { CLASES, enZoom, nivelEntero } from './signos.js';
import { CAMPOS, atender } from './signos-teselas.js';

const LADO = 8192;                     // lo que mide una tesela en las coordenadas de MapLibre para las capas propias
const ZOOM_MIN = 4, ZOOM_MAX = 19;     // los de las teselas
const ALREDEDOR = 0.25;                // cuánto se prepara alrededor de la vista, en partes de su ancho y de su alto
const ASOMA = 16;                      // píxeles: un signo de fuera de la vista puede asomar a ella
const MAXIMO = 64, GUARDADAS = 160;    // teselas que se pintan (cerca de un polo se verían muchas) y que se guardan
const ABUELOS = 5;                     // cuántos zooms atrás se busca una que haga de otra

// El dibujo de los signos: una imagen con todos, cada uno en su celda (40 × 32 píxeles y un margen).
const COLUMNAS = 16, ANCHO = 40, ALTO = 32, AIRE = 2, FILAS_MINIMAS = 4;

/** El shader de vértices: `prelude` y `define` son de MapLibre y ponen la proyección (projectTile), en el globo y en el mapa plano. */
const vertices = (prelude, define) => `#version 300 es
${prelude}
${define}
layout(location = 0) in vec2 a_esquina;   // de -0,5 a 0,5, con la y hacia abajo
layout(location = 1) in vec2 a_sitio;     // en la tesela
layout(location = 2) in vec4 a_signo;     // nivel, dibujo, giro y zoom mínimo
layout(location = 3) in vec2 a_anios;     // desde y hasta
uniform float u_zoom, u_entero, u_anio, u_opacidad;
uniform float u_centro, u_coseno;         // la cámara (horizonte.js)
uniform vec4 u_recorte;                   // la parte de la tesela que se pinta
uniform vec2 u_tamano, u_pantalla, u_dibujos;
out vec2 v_dibujo;
out float v_opacidad;
void main() {
  bool dentro = a_sitio.x >= u_recorte.x && a_sitio.y >= u_recorte.y && a_sitio.x < u_recorte.z && a_sitio.y < u_recorte.w;
  bool toca = a_anios.x <= u_anio && u_anio < a_anios.y && floor(u_zoom) >= a_signo.w;
  vec4 sitio = projectTile(a_sitio);
  float lejos = sitio.w / u_centro;       // a cuántas veces la distancia del centro está
  v_opacidad = dentro && toca && lejos > 0.0 ? u_opacidad * clamp(u_zoom - ${RALEO_EN_SHADER} + u_entero - a_signo.x + 1.0, 0.0, 1.0) * (1.0 - smoothstep(3.0, 6.5, lejos)) : 0.0; // detrás de la cámara, negativo
  if (v_opacidad < 0.004) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } // fuera de la pantalla
  vec2 celda = vec2(mod(a_signo.y, ${COLUMNAS}.0), floor(a_signo.y / ${COLUMNAS}.0)) * vec2(${ANCHO + 2 * AIRE}.0, ${ALTO + 2 * AIRE}.0);
  v_dibujo = (celda + ${AIRE}.0 + (a_esquina + 0.5) * vec2(${ANCHO}.0, ${ALTO}.0)) / u_dibujos;
  float c = cos(a_signo.z), s = sin(a_signo.z);
  vec2 e = a_esquina * u_tamano * min(1.0, 0.5 + 0.5 / lejos); // lo lejano, más pequeño, como los nombres
  gl_Position = sitio;
  gl_Position.xy += vec2(e.x * c - e.y * s, e.x * s + e.y * c) * u_pantalla * gl_Position.w;
}`;
const FRAGMENTOS = `#version 300 es
precision highp float;
uniform sampler2D u_imagen;
in vec2 v_dibujo;
in float v_opacidad;
out vec4 color;
void main() { color = texture(u_imagen, v_dibujo) * v_opacidad; }`;

const claveDe = (z, x, y) => `${z}/${x}/${y}`;

export class Signos {
  /** @param map  el mapa de MapLibre */
  constructor(map) {
    this.map = map;
    this.anio = 0;
    this.capas = [];           // {id, clase, tanda, antesDe}
    this.dibujos = new Map();  // clase → {desde: posición del primero, imagenes}
    this.teselas = new Map();  // clave → {version, signos, tandas, buffer, vaos}; las usadas hace más, al principio
    this.porMandar = new Map(); // parte de los datos → la función que los da, si el hilo aún no los tiene
    this.version = 0;
    this.llegadas = 0;
    this.cola = [];
    this.vista = { clave: '', pintar: [] };
    const medir = () => { const { clientWidth: ancho, clientHeight: alto } = map.getCanvas(); this.medida = { ancho, alto }; };
    medir();
    map.on('resize', medir);
    // Si la tarjeta gráfica pierde lo que tenía (en el móvil, al volver a la app), MapLibre rehace el mapa sin las capas
    // propias: se vuelven a poner, y lo suyo se hace otra vez.
    map.on('webglcontextlost', () => { this.gpu = null; this.teselas.clear(); this.vista.clave = ''; });
    map.on('webglcontextrestored', () => map.once('style.load', () => this.capas.forEach(capa => this.anadir(capa))));
  }

  /**
   * Pone una capa de signos.
   * @param {string} clase  de CLASES (signos.js)
   * @param {string} tanda  de TANDAS (signos-teselas.js)
   * @param {string} antesDe  la capa debajo de la que va
   */
  capa(id, clase, tanda, antesDe) {
    const capa = { id, clase, tanda, antesDe };
    this.capas.push(capa);
    this.anadir(capa);
  }

  anadir(capa) {
    if (this.map.getLayer(capa.id)) return;
    this.map.addLayer({ id: capa.id, type: 'custom', render: (gl, datos) => this.pintar(gl, datos, capa) }, capa.antesDe);
  }

  /**
   * Los dibujos de una clase de signos (ImageData, de signos.js). Devuelve la
   * posición del primero: la que llevan los signos en los datos.
   */
  ponerDibujos(clase, imagenes) {
    // Los de los pantanos y los oasis, en la primera fila; los de los biomas, que son más o menos según la configuración, después.
    const desde = { pantano: 0, oasis: COLUMNAS / 2 }[clase] ?? COLUMNAS;
    this.dibujos.set(clase, { desde, imagenes });
    this.sinSubir = true;
    this.map.triggerRepaint();
    return desde;
  }

  /** Una clase de signos deja de verse. */
  quitarDibujos(clase) {
    this.dibujos.delete(clase);
    this.map.triggerRepaint();
  }

  /**
   * Datos nuevos para las teselas (ver Sembrador.poner): `parte` dice cuáles
   * (texturas, mapas, oasis o pantano) y `datos` los da. Las teselas se rehacen;
   * mientras, siguen las de antes, salvo que ya no valgan (`limpiar`). Los datos
   * no se preparan ni se mandan hasta que hagan falta: de lejos no se ven signos.
   */
  poner(parte, datos, limpiar = false) {
    this.porMandar.set(parte, datos);
    this.version++;
    if (limpiar) for (const tesela of this.teselas.values()) tesela.tandas = {};
    this.map.triggerRepaint();
  }

  /** El año del deslizador. */
  actualizar(t) { this.anio = t; }

  /** ¿Están ya todas las teselas de la vista? (Para las pruebas.) */
  get listo() { return !this.cola.length && !this.hilo?.ocupado; }

  // ── Las teselas ──

  /** Las teselas de la vista ampliada `margen` píxeles y una parte `parte` de ella: [{z, x, y, vuelta}], las del centro primero. */
  teselasDe(zoom, margen, parte) {
    const z = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.floor(zoom))), n = 2 ** z;
    const limites = this.map.getBounds(), centro = this.map.getCenter();
    let [x0, x1] = [mercX(limites.getWest()), mercX(limites.getEast())];
    const [y0, y1] = [mercY(limites.getNorth()), mercY(limites.getSouth())];
    if (x1 < x0) x1 += 1;
    if (x1 - x0 > 1) [x0, x1] = [mercX(centro.lng) - 0.5, mercX(centro.lng) + 0.5 - 1e-9];
    const mundo = 512 * 2 ** zoom, [mx, my] = [margen / mundo + parte * (x1 - x0), margen / mundo + parte * (y1 - y0)];
    const [cx, cy] = [(x0 + x1) / 2 * n - 0.5, (y0 + y1) / 2 * n - 0.5];
    const lista = [];
    const [i0, i1] = [Math.floor((x0 - mx) * n), Math.min(Math.floor((x1 + mx) * n), Math.floor((x0 - mx) * n) + n - 1)];
    for (let y = Math.max(0, Math.floor((y0 - my) * n)); y <= Math.min(n - 1, Math.floor((y1 + my) * n)); y++) {
      for (let i = i0; i <= i1; i++) {
        const vuelta = Math.floor(i / n);
        lista.push({ z, x: i - vuelta * n, y, vuelta, lejos: Math.hypot(i - cx, y - cy) });
      }
    }
    return lista.sort((a, b) => a.lejos - b.lejos).slice(0, MAXIMO);
  }

  /**
   * Las teselas que se ven con el mapa inclinado: las que caen en la pantalla, que ya no es un rectángulo del mapa, y las de
   * lejos, de menos zoom. Las de más zoom, que son las de cerca, primero.
   */
  inclinadas() {
    const { coseno } = camara(this.map);
    // MapLibre da lo que dista la esquina más cercana de la tesela, en línea recta; lo que se mide en el shader es algo menos.
    const calculateTileZoom = (zoom, plano, alto, centro) => Math.max(ZOOM_MIN, zoom - raleo(0.9 * Math.hypot(plano, alto) / centro, coseno));
    return this.map.coveringTiles({ tileSize: 512, minzoom: ZOOM_MIN, maxzoom: ZOOM_MAX, calculateTileZoom })
      .map(({ canonical: { z, x, y }, wrap }) => ({ z, x, y, vuelta: wrap })).slice(0, MAXIMO);
  }

  /** Las que rodean a las más cercanas de una lista, para tenerlas preparadas. */
  alrededorDe(lista) {
    const salida = new Map(), suyas = new Set(lista.map(t => claveDe(t.z, t.x, t.y)));
    for (const { z, x, y } of lista.slice(0, 12)) {
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, 1], [0, -1]]) {
        const otra = { z, x: (x + dx + 2 ** z) % 2 ** z, y: y + dy }, clave = claveDe(otra.z, otra.x, otra.y);
        if (otra.y >= 0 && otra.y < 2 ** z && !suyas.has(clave)) salida.set(clave, otra);
      }
    }
    return [...salida.values()];
  }

  /** Las teselas que se pintan con la vista de ahora, y a la cola las que faltan. Solo se mira otra vez si algo ha cambiado. */
  mirarVista() {
    const zoom = this.map.getZoom(), { lng, lat } = this.map.getCenter(), inclinacion = this.map.getPitch();
    const clave = [zoom, lng, lat, inclinacion, this.medida.ancho, this.medida.alto, this.version, this.llegadas].join();
    if (clave === this.vista.clave) return;
    const pintar = [], vistas = inclinacion > 0 ? this.inclinadas() : this.teselasDe(zoom, ASOMA, 0);
    const recorte = (k, dx, dy) => [dx / k, dy / k, (dx + 1) / k, (dy + 1) / k].map(v => v * LADO);
    for (const { z, x, y, vuelta } of vistas) {
      const suya = this.usar(z, x, y);
      if (suya) { pintar.push({ tesela: suya, z, x, y, vuelta, recorte: [-1, -1, LADO + 1, LADO + 1] }); continue; }
      // Aún no está: la de un zoom anterior, solo en su sitio; o las cuatro del siguiente, las que haya.
      let otra = null;
      for (let k = 1; k <= ABUELOS && z - k >= ZOOM_MIN && !otra; k++) {
        const [px, py] = [x >> k, y >> k], tesela = this.usar(z - k, px, py);
        if (tesela) otra = { tesela, z: z - k, x: px, y: py, vuelta, recorte: recorte(2 ** k, x - px * 2 ** k, y - py * 2 ** k) };
      }
      if (otra) { pintar.push(otra); continue; }
      for (let k = 0; k < 4; k++) {
        const [hx, hy] = [2 * x + (k & 1), 2 * y + (k >> 1)], tesela = this.usar(z + 1, hx, hy);
        if (tesela) pintar.push({ tesela, z: z + 1, x: hx, y: hy, vuelta, recorte: [-1, -1, LADO + 1, LADO + 1] });
      }
    }
    this.vista = { clave, pintar: pintar.sort((a, b) => a.y / 2 ** a.z - b.y / 2 ** b.z) }; // de norte a sur
    this.cola = [...vistas, ...(inclinacion > 0 ? this.alrededorDe(vistas) : this.teselasDe(zoom, ASOMA, ALREDEDOR))].filter(t => !this.vigente(t));
    this.siguiente();
  }

  /** ¿Está ya esa tesela, con los datos de ahora? */
  vigente({ z, x, y }) { return this.teselas.get(claveDe(z, x, y))?.version === this.version; }

  /** Una tesela guardada (y pasa a ser la usada más recientemente), o null. */
  usar(z, x, y) {
    const clave = claveDe(z, x, y), tesela = this.teselas.get(clave);
    if (!tesela) return null;
    this.teselas.delete(clave);
    this.teselas.set(clave, tesela);
    return tesela;
  }

  /** Pide la siguiente tesela de la cola, si no hay otra en marcha. */
  async siguiente() {
    this.hilo ??= new Hilo(new URL('./signos-hilo.js', import.meta.url), atender, 'Signos');
    if (this.hilo.ocupado) return;
    while (this.cola.length && this.vigente(this.cola[0])) this.cola.shift(); // una que ha llegado entre tanto
    if (!this.cola.length) return;
    for (const [parte, datos] of this.porMandar) this.hilo.mandar({ datos: { [parte]: datos() } }, parte);
    this.porMandar.clear();
    const { z, x, y } = this.cola.shift(), { version } = this;
    try {
      const { signos, tandas } = await this.hilo.hacer({ z, x, y });
      const antes = this.teselas.get(claveDe(z, x, y));
      if (antes) (this.sobran ??= []).push(antes);
      this.teselas.set(claveDe(z, x, y), { version, signos, tandas });
      this.llegadas++;
      this.map.triggerRepaint();
    } catch (error) {
      console.warn(`Signos: no se pudo calcular la tesela ${claveDe(z, x, y)}`, error);
    }
    this.siguiente();
  }

  // ── La tarjeta gráfica ──

  /** Lo que comparten todas las teselas: la imagen con los dibujos, las esquinas de un signo y los programas (uno por proyección). */
  prepararGpu(gl) {
    if (this.gpu?.gl === gl) return;
    const esquinas = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, esquinas);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), gl.STATIC_DRAW);
    this.gpu = { gl, esquinas, imagen: gl.createTexture(), programas: new Map() };
    this.sinSubir = true;
  }

  subirDibujos(gl) {
    const imagenes = [...this.dibujos.values()].flatMap(({ desde, imagenes: lista }) => lista.map((datos, k) => [desde + k, datos]));
    const filas = Math.max(FILAS_MINIMAS, ...imagenes.map(([k]) => Math.floor(k / COLUMNAS) + 1));
    const [ancho, alto] = [COLUMNAS * (ANCHO + 2 * AIRE), filas * (ALTO + 2 * AIRE)];
    const lienzo = document.createElement('canvas');
    lienzo.width = ancho;
    lienzo.height = alto;
    const c = lienzo.getContext('2d');
    for (const [k, datos] of imagenes) c.putImageData(datos, (k % COLUMNAS) * (ANCHO + 2 * AIRE) + AIRE, Math.floor(k / COLUMNAS) * (ALTO + 2 * AIRE) + AIRE);
    gl.bindTexture(gl.TEXTURE_2D, this.gpu.imagen);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, lienzo);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.gpu.medidas = [ancho, alto];
    this.sinSubir = false;
  }

  /** El programa para la proyección de ahora (globo o plano), con el sitio de sus uniforms. */
  programa(gl, { variantName, vertexShaderPrelude, define }) {
    const { programas } = this.gpu;
    if (programas.has(variantName)) return programas.get(variantName);
    const programa = gl.createProgram();
    for (const [tipo, fuente] of [[gl.VERTEX_SHADER, vertices(vertexShaderPrelude, define)], [gl.FRAGMENT_SHADER, FRAGMENTOS]]) {
      const shader = gl.createShader(tipo);
      gl.shaderSource(shader, fuente);
      gl.compileShader(shader);
      gl.attachShader(programa, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(programa);
    let hecho = null;
    if (gl.getProgramParameter(programa, gl.LINK_STATUS)) {
      const u = {};
      for (let k = 0; k < gl.getProgramParameter(programa, gl.ACTIVE_UNIFORMS); k++) {
        const { name } = gl.getActiveUniform(programa, k);
        u[name] = gl.getUniformLocation(programa, name);
      }
      hecho = { programa, u };
    } else if (!gl.isContextLost()) {
      console.error('Signos: el shader no compila; no se verán', gl.getProgramInfoLog(programa), ...gl.getAttachedShaders(programa).map(s => gl.getShaderInfoLog(s)));
    }
    programas.set(variantName, hecho);
    return hecho;
  }

  /** Los signos de una tanda de una tesela, listos para pintar (la primera vez se suben a la tarjeta gráfica). */
  vao(gl, tesela, tanda) {
    if (!tesela.buffer) {
      tesela.buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, tesela.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, tesela.signos, gl.STATIC_DRAW);
      tesela.signos = null;
      tesela.vaos = {};
    }
    if (!tesela.vaos[tanda]) {
      const vao = tesela.vaos[tanda] = gl.createVertexArray();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.gpu.esquinas);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, tesela.buffer);
      const paso = 4 * CAMPOS, primero = paso * tesela.tandas[tanda][0];
      for (const [sitio, cuantos, desde] of [[1, 2, 0], [2, 4, 2], [3, 2, 6]]) {
        gl.enableVertexAttribArray(sitio);
        gl.vertexAttribPointer(sitio, cuantos, gl.FLOAT, false, paso, primero + 4 * desde);
        gl.vertexAttribDivisor(sitio, 1); // uno por signo, y no por vértice
      }
    }
    return tesela.vaos[tanda];
  }

  soltar(gl, tesela) {
    if (tesela.buffer) gl.deleteBuffer(tesela.buffer);
    for (const vao of Object.values(tesela.vaos || {})) gl.deleteVertexArray(vao);
  }

  /** Pinta una capa: MapLibre lo llama en cada fotograma, cuando le toca a la capa. */
  pintar(gl, { shaderData, getProjectionData }, { clase, tanda }) {
    const { separacion, desde, hasta, opacidad, tamanos } = CLASES[clase], zoom = this.map.getZoom();
    if (zoom <= desde || !this.dibujos.has(clase)) return;
    this.prepararGpu(gl);
    this.mirarVista();
    for (const tesela of this.sobran || []) this.soltar(gl, tesela);
    this.sobran = null;
    while (this.teselas.size > GUARDADAS) {
      const [clave, tesela] = this.teselas.entries().next().value;
      this.soltar(gl, tesela);
      this.teselas.delete(clave);
    }
    const lista = this.vista.pintar.filter(({ tesela }) => tesela.tandas[tanda]?.[1]);
    if (!lista.length) return;
    if (this.sinSubir) this.subirDibujos(gl);
    const programa = this.programa(gl, shaderData);
    if (!programa) return;

    const { u } = programa, tamano = enZoom(tamanos, zoom), { centro, coseno } = camara(this.map);
    gl.useProgram(programa.programa);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.gpu.imagen);
    gl.uniform1i(u.u_imagen, 0);
    gl.uniform1f(u.u_zoom, zoom);
    gl.uniform1f(u.u_entero, nivelEntero(separacion, zoom));
    gl.uniform1f(u.u_anio, this.anio);
    gl.uniform1f(u.u_centro, centro);
    gl.uniform1f(u.u_coseno, coseno);
    gl.uniform1f(u.u_opacidad, opacidad * Math.min(1, (zoom - desde) / (hasta - desde)));
    gl.uniform2f(u.u_tamano, ANCHO / 2 * tamano, ALTO / 2 * tamano); // los dibujos van al doble, para las pantallas densas
    gl.uniform2f(u.u_pantalla, 2 / this.medida.ancho, -2 / this.medida.alto);
    gl.uniform2f(u.u_dibujos, ...this.gpu.medidas);
    for (const { tesela, z, x, y, vuelta, recorte } of lista) {
      const p = getProjectionData({ tileID: { canonical: { z, x, y }, wrap: vuelta }, applyGlobeMatrix: true });
      gl.uniformMatrix4fv(u.u_projection_matrix, false, p.mainMatrix);
      if (u.u_projection_fallback_matrix) { // en el globo (y mientras se aplana)
        gl.uniformMatrix4fv(u.u_projection_fallback_matrix, false, p.fallbackMatrix);
        gl.uniform4f(u.u_projection_tile_mercator_coords, ...p.tileMercatorCoords);
        gl.uniform4f(u.u_projection_clipping_plane, ...p.clippingPlane);
        gl.uniform1f(u.u_projection_transition, p.projectionTransition);
        gl.uniform4f(u.u_projection_tile_origin, ...p.tileOrigin);
        gl.uniform2f(u.u_projection_tile_origin_position, ...p.tileOriginPosition);
      }
      gl.uniform4f(u.u_recorte, ...recorte);
      gl.bindVertexArray(this.vao(gl, tesela, tanda));
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, tesela.tandas[tanda][1]);
    }
    gl.bindVertexArray(null);
  }
}
