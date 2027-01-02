/**
 * El mapa muy inclinado: hasta dónde llega, el cielo, la bruma del fondo y lo que
 * cambia con la distancia.
 *
 * La cámara ve 18 grados por encima del centro de la pantalla, así que a partir de
 * unos 72° de inclinación entra el horizonte, y encima de él hace falta un cielo.
 * Lo pone MapLibre (CIELO, en el estilo del mapa); la bruma que funde el suelo con
 * él, no, salvo con el relieve en 3D: por eso es una capa propia (Bruma). De lejos,
 * el globo sigue rodeado de espacio; entre uno y otro se pasa con el zoom, mientras
 * el globo se aplana (ponerFondo).
 *
 * Lo lejos que está algo se mide en distancias al centro de la pantalla: 1 es lo
 * que hay en él, 2 lo que está al doble de lejos. A 60° lo de arriba del todo está
 * a 2,4; a 80°, MapLibre pinta el suelo hasta 6,7.
 */

/** Cuánto se puede inclinar el mapa, en grados. MapLibre llega a más, pero entonces del mapa solo queda una raya. */
export const INCLINACION_MAXIMA = 80;

const HORIZONTE = '#efe8d8'; // el papel, un poco más claro
export const CIELO = { 'sky-color': '#a9c4d6', 'horizon-color': HORIZONTE, 'fog-color': HORIZONTE, 'sky-horizon-blend': 0.6, 'atmosphere-blend': 0 };

const ACABA = 0.85;                   // dónde deja MapLibre de pintar el suelo: a esa parte de la altura a la que está el horizonte
const BRUMA = { desde: 0.42, fuerza: 1.5 }; // desde dónde se nota (lo de arriba del todo con el mapa a 60°) y cómo crece
const RALEO = 0.7;                    // cuánto se aclaran los signos con la distancia: con 1 habría siempre los mismos por centímetro de pantalla

/**
 * Lo que hay detrás del mapa (el fondo de #mapa, en app.css): el espacio o, al acercarse, el color del horizonte. Con el globo a
 * medio aplanar, el cielo de MapLibre no llega hasta el borde del suelo, y entre los dos se vería una franja oscura.
 * @param {number} plano  el zoom desde el que el mapa es plano; empieza a aplanarse uno antes
 */
export function ponerFondo(map, plano) {
  const cerca = Math.max(0, Math.min(1, (map.getZoom() - plano + 1.4) / 0.8)), cielo = (cerca * cerca * (3 - 2 * cerca)).toFixed(2);
  const { style } = map.getContainer();
  if (style.getPropertyValue('--cielo') !== cielo) style.setProperty('--cielo', cielo);
}

const rad = grados => grados * Math.PI / 180;

/** La cámara de ahora: `centro`, los píxeles que hay hasta el centro del mapa, y el coseno y la tangente de su inclinación. */
export function camara(map) {
  const inclinacion = rad(map.getPitch());
  return { centro: map.getCanvas().clientHeight / 2 / Math.tan(rad(map.getVerticalFieldOfView()) / 2), coseno: Math.cos(inclinacion), tangente: Math.tan(inclinacion) };
}

/**
 * Cuántos niveles de signos (signos.js) sobran a esa distancia, con esa inclinación; muy cerca, faltan (es negativo). Lo lejano
 * se ve más pequeño y, además, más aplastado: en el mismo trozo de pantalla cabe mucho más suelo, y se amontonarían.
 */
export const raleo = (lejos, coseno) => RALEO * (1.5 * Math.log2(lejos) - 0.5 * Math.log2(coseno));
/** Lo mismo, en el shader de los signos: con `lejos` y el uniform u_coseno. */
export const RALEO_EN_SHADER = `${RALEO.toFixed(3)} * (1.5 * log2(lejos) - 0.5 * log2(u_coseno))`;

/**
 * Dónde está en la pantalla un lugar [lon, lat]: {x, y}, o null si no se ve porque queda detrás de la cámara o en la otra
 * cara del globo. MapLibre le da entonces un sitio que es el de otro lugar: por eso se mira si al volver se llega al mismo.
 */
export function enPantalla(map, lugar) {
  const punto = map.project(lugar), { lng, lat } = map.unproject(punto), lejos = Math.hypot(((lng - lugar[0] + 540) % 360) - 180, lat - lugar[1]);
  return lejos < 5 * 360 / (512 * 2 ** map.getZoom()) ? punto : null; // cinco píxeles, en grados
}

/**
 * La caja de lo que se ve, [oeste, sur, este, norte], sin lo que está más lejos que lo de arriba del todo con el mapa a 60°. Con
 * el horizonte a la vista, lo demás es medio continente aplastado en una franja, y quien pide «esta zona» no piensa en él.
 */
export function zonaALaVista(map) {
  const limites = map.getBounds(), caja = [limites.getWest(), limites.getSouth(), limites.getEast(), limites.getNorth()];
  const { centro, tangente } = camara(map), { clientWidth: ancho, clientHeight: alto } = map.getCanvas();
  const arriba = alto / 2 - centro * (1 - BRUMA.desde) / tangente; // a qué altura de la pantalla está lo que está a esa distancia
  if (!(arriba > 0)) return caja;
  const [a, b] = [map.unproject([0, arriba]), map.unproject([ancho, arriba])];
  return [Math.max(caja[0], a.lng), caja[1], Math.min(caja[2], b.lng), Math.min(caja[3], Math.max(a.lat, b.lat))];
}

/** Si en un punto de la pantalla hay mapa, y no cielo (o el espacio que rodea al globo). */
export function haySuelo(map, punto) {
  const { centro, tangente } = camara(map), arriba = (map.getCanvas().clientHeight / 2 - punto.y) / centro;
  if (arriba * tangente > ACABA) return false;
  const vuelta = map.project(map.unproject(punto));
  return Math.hypot(vuelta.x - punto.x, vuelta.y - punto.y) < 2;
}

const RADIO = 6371008, VUELTA = 2 * Math.PI * RADIO; // de la Tierra, en metros

/**
 * Mientras el globo se aplana, MapLibre pinta el suelo entre el globo y el plano, pero elige las teselas como si aún fuera un
 * globo. Lejos del centro el suelo ya está por encima de él, y con el mapa muy inclinado, en el borde de abajo, faltaban
 * teselas que sí se ven: en el mar salía la tierra de debajo. MapLibre sabe contar con lo que sobresale del suelo (es para
 * los edificios): aquí se le dice cuánto sobresale el propio suelo.
 */
export function contarConElSuelo(map, plano) {
  const suyo = Object.getPrototypeOf(Object.values(map.style.tileManagers)[0]), sobresale = suyo._updateMaxContentElevation;
  if (!sobresale || sobresale.delSuelo) return;
  suyo._updateMaxContentElevation = Object.assign(function () { return Math.max(sobresale.call(this), realce(map, plano)); }, { delSuelo: true });
}

/** Cuántos metros está el suelo a medio aplanar por encima del globo en el borde de abajo de la pantalla (y un poco más allá). */
export function realce(map, plano) {
  const zoom = map.getZoom(), aplanado = zoom - (plano - 1), inclinacion = rad(map.getPitch());
  if (aplanado <= 0 || aplanado >= 1 || !inclinacion) return 0; // un globo o un plano del todo
  const hastaAbajo = camara(map).centro * (Math.sin(inclinacion) - Math.cos(inclinacion) * Math.tan(inclinacion - rad(map.getVerticalFieldOfView()) / 2));
  const metros = 1.3 * hastaAbajo * VUELTA * Math.cos(rad(map.getCenter().lat)) / (512 * 2 ** zoom);
  return aplanado * metros ** 2 / (2 * RADIO);
}

const VERTICES = `#version 300 es
in vec2 a_esquina;
out float v_altura;
void main() { v_altura = a_esquina.y; gl_Position = vec4(a_esquina, 0.0, 1.0); }`;
// En un suelo plano, lo que se ve a una altura de la pantalla está a 1 / cerca del centro: 1 en el centro y 0 en el horizonte.
// Donde acaba el suelo, la bruma lo tapa del todo con el color con el que empieza el cielo: así no se ve dónde acaba.
const FRAGMENTOS = `#version 300 es
precision highp float;
uniform float u_pendiente, u_fuerza;
uniform vec3 u_color;
in float v_altura;
out vec4 color;
void main() {
  float cerca = 1.0 - v_altura * u_pendiente;
  float bruma = cerca < ${(1 - ACABA - 0.002).toFixed(3)} ? 0.0 : pow(clamp((${BRUMA.desde} - cerca) / ${(BRUMA.desde - (1 - ACABA)).toFixed(3)}, 0.0, 1.0), ${BRUMA.fuerza.toFixed(2)}) * u_fuerza;
  color = vec4(u_color, 1.0) * bruma;
}`;

/** La bruma: aclara el suelo hacia el horizonte hasta el color del cielo que tiene encima. Solo en el mapa plano: el borde del globo se ve. */
export class Bruma {
  /** @param {string} antesDe  la capa debajo de la que va: los nombres y los símbolos no se aclaran */
  constructor(map, antesDe) {
    Object.assign(this, { map, antesDe });
    this.anadir();
    // Si la tarjeta gráfica pierde el mapa, MapLibre lo rehace sin las capas propias (como en signos-capa.js).
    map.on('webglcontextlost', () => { this.gpu = null; });
    map.on('webglcontextrestored', () => map.once('style.load', () => this.anadir()));
  }

  anadir() {
    if (this.map.getLayer('bruma')) return;
    this.map.addLayer({ id: 'bruma', type: 'custom', render: (gl, datos) => this.pintar(gl, datos) }, this.antesDe);
  }

  preparar(gl) {
    if (this.gpu?.gl === gl) return this.gpu;
    const programa = gl.createProgram();
    for (const [tipo, fuente] of [[gl.VERTEX_SHADER, VERTICES], [gl.FRAGMENT_SHADER, FRAGMENTOS]]) {
      const shader = gl.createShader(tipo);
      gl.shaderSource(shader, fuente);
      gl.compileShader(shader);
      gl.attachShader(programa, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(programa);
    const bien = gl.getProgramParameter(programa, gl.LINK_STATUS);
    if (!bien && !gl.isContextLost()) console.error('Bruma: el shader no compila; no se verá', gl.getProgramInfoLog(programa));
    const vao = gl.createVertexArray(), esquinas = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, esquinas);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const sitio = gl.getAttribLocation(programa, 'a_esquina');
    if (bien) { gl.enableVertexAttribArray(sitio); gl.vertexAttribPointer(sitio, 2, gl.FLOAT, false, 0, 0); }
    gl.bindVertexArray(null);
    const u = Object.fromEntries(['u_pendiente', 'u_fuerza', 'u_color'].map(n => [n, bien ? gl.getUniformLocation(programa, n) : null]));
    this.gpu = { gl, programa: bien ? programa : null, vao, u };
    return this.gpu;
  }

  pintar(gl, { defaultProjectionData }) {
    const { map } = this, pendiente = Math.tan(rad(map.getVerticalFieldOfView()) / 2) * camara(map).tangente;
    const fuerza = 1 - 5 * (defaultProjectionData?.projectionTransition ?? 0); // 1, en el mapa plano; 0, mientras se aplana
    if (1 - pendiente >= BRUMA.desde || fuerza <= 0) return; // no llega a verse tan lejos
    const { programa, vao, u } = this.preparar(gl);
    if (!programa) return;
    gl.useProgram(programa);
    gl.uniform1f(u.u_pendiente, pendiente);
    gl.uniform1f(u.u_fuerza, fuerza);
    gl.uniform3f(u.u_color, ...[1, 3, 5].map(k => parseInt(HORIZONTE.slice(k, k + 2), 16) / 255));
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }
}
