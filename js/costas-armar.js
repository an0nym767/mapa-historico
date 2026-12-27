/**
 * El mar y la costa de una época, armados con sus piezas y con el mar de hoy
 * (ver costas.js y base/costas/FUENTES.md). Son varios MB: se hace en otro hilo
 * (costas-hilo.js), y al principal solo le llegan los blobs, sin copiar nada.
 */

const ESCALA = 1000;     // las piezas van en milésimas de grado
let anillosDeHoy = null; // la promesa de los anillos del mar de hoy, como los lee el importador

async function leer(ruta, base) {
  const r = await fetch(new URL(ruta, base));
  if (!r.ok) throw new Error(`${ruta}: ${r.status}`);
  return r.json();
}

/** Los anillos del mar de hoy, en el mismo orden que el importador (rasgo, polígono, anillo), sin el punto repetido. */
async function leerAnillos(base) {
  const { features } = await leer('base/fisica/oceano.geojson', base);
  return features.flatMap(({ geometry: g }) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).flatMap(p => p.map(anillo => anillo.slice(0, -1))));
}

/** Un anillo a partir de sus piezas (cerrado, como pide GeoJSON). */
function anilloDe(piezas, anillos) {
  const puntos = [];
  for (const pieza of piezas) {
    if (pieza[0] >= 0) {
      const [r, i, n] = pieza;
      const anillo = anillos[r], m = anillo.length, paso = n > 0 ? 1 : -1;
      for (let k = 0; k < Math.abs(n); k++) puntos.push(anillo[((i + paso * k) % m + m) % m]);
    } else {
      let x = 0, y = 0;
      for (let k = 1; k < pieza.length; k += 2) {
        x += pieza[k];
        y += pieza[k + 1];
        puntos.push([x / ESCALA, y / ESCALA]);
      }
    }
  }
  if (puntos.length) puntos.push(puntos[0]);
  return puntos;
}

/** La costa de un mar: el borde de sus polígonos, sin los tramos que van por el borde del mundo (el antimeridiano y los polos). */
function lineasDeCosta(poligonos) {
  const borde = ([x, y]) => Math.abs(x) >= 179.9999 || Math.abs(y) >= 89.9999;
  const lineas = [];
  for (const poligono of poligonos) {
    for (const anillo of poligono) {
      let linea = [];
      for (let k = 0; k < anillo.length; k++) {
        const p = anillo[k];
        if (linea.length && borde(p) && borde(linea[linea.length - 1])) {
          if (linea.length > 1) lineas.push(linea);
          linea = [p];
        } else linea.push(p);
      }
      if (linea.length > 1) lineas.push(linea);
    }
  }
  return lineas;
}

/**
 * Un anillo sin los puntos que se apartan menos de `tolerancia` (en grados de longitud) de la línea que hacen los demás
 * (Douglas y Peucker), o null si no queda nada de él.
 */
function simplificar(puntos, tolerancia) {
  const quedan = new Uint8Array(puntos.length), pendientes = [0, puntos.length - 1];
  quedan[0] = quedan[puntos.length - 1] = 1;
  while (pendientes.length) {
    const b = pendientes.pop(), a = pendientes.pop(), [ax, ay] = puntos[a], [bx, by] = puntos[b];
    const k = 1 / Math.max(0.2, Math.cos(((ay + by) / 2) * Math.PI / 180)); // en Mercator, un grado de latitud mide más hacia los polos
    const dx = bx - ax, dy = (by - ay) * k, largo = dx * dx + dy * dy;
    let lejos = tolerancia * tolerancia, cual = 0;
    for (let i = a + 1; i < b; i++) {
      let x = puntos[i][0] - ax, y = (puntos[i][1] - ay) * k;
      const t = largo ? Math.max(0, Math.min(1, (x * dx + y * dy) / largo)) : 0;
      x -= t * dx;
      y -= t * dy;
      if (x * x + y * y > lejos) { lejos = x * x + y * y; cual = i; }
    }
    if (cual) { quedan[cual] = 1; pendientes.push(a, cual, cual, b); }
  }
  const salida = puntos.filter((_, i) => quedan[i]);
  return salida.length > 3 ? salida : null;
}

/**
 * Lo que hace el hilo (ver hilo.js): {n, base, geojson, tolerancia} → {mar,
 * costa} de la costa número n (base/costas/costa-<n>.json), como blobs o, con
 * `geojson`, tal cual. Con `tolerancia` (en grados), sin los detalles menores.
 */
export async function atender({ n, base, geojson, tolerancia = 0 }) {
  anillosDeHoy ??= leerAnillos(base);
  anillosDeHoy.catch(() => { anillosDeHoy = null; }); // otra vez la próxima (sin conexión, por ejemplo)
  const [anillos, datos] = await Promise.all([anillosDeHoy, leer(`base/costas/costa-${n}.json`, base)]);
  let poligonos = datos.mar.map(p => p.map(piezas => anilloDe(piezas, anillos)));
  if (tolerancia) {
    poligonos = poligonos.map(([exterior, ...huecos]) => [simplificar(exterior, tolerancia), ...huecos.map(h => simplificar(h, tolerancia)).filter(Boolean)])
      .filter(([exterior]) => exterior);
  }
  const coleccion = (type, coordinates) => ({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type, coordinates } }] });
  const [mar, costa] = [{ ...coleccion('MultiPolygon', poligonos), mar: true }, coleccion('MultiLineString', lineasDeCosta(poligonos))]; // la marca: ver cortar-mar.js
  const blob = x => new Blob([JSON.stringify(x)], { type: 'application/json' });
  return geojson ? { mar, costa } : { mar: blob(mar), costa: blob(costa) };
}
