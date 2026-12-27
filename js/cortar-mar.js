/**
 * El mar, cortado en trozos.
 *
 * El mar del mundo es un solo polígono con las tierras como agujeros. Al
 * partirlo en teselas, el agujero de un continente queda pegado al contorno de
 * la tesela a lo largo de su borde, y el programa con el que MapLibre rellena
 * los polígonos (earcut) a veces se pierde ahí y rellena también la tierra: en
 * el zoom 5, Cuba, Jamaica y La Española desaparecían bajo el mar, y pasaba en
 * unas 130 teselas hasta el zoom 9. Con el mar cortado por unos meridianos y
 * un paralelo, la costa de un continente es el contorno de un trozo, y no un
 * agujero. Los cortes no se ven: el mar es de un solo color.
 *
 * Se hace al leerlo, en los hilos de MapLibre (maplibre-hilo.mjs): el de hoy,
 * que se les pide con `direccionDelMar`, y los que llegan como blobs con la
 * marca `mar` (el de una época, el recortado por una zona).
 */

import { cajaDe } from './recorte.js';
import { preguntarA } from './trozos.js';

/**
 * Por dónde se corta: el eje (0, la longitud; 1, la latitud) y en qué grado. Cada uno parte un continente o un sitio que
 * fallaba (Célebes, el Ártico canadiense). Son los mejores de unos cientos de juegos probados al azar: con el mar de hoy,
 * hasta el zoom 10, y con el de cuatro épocas de la prehistoria, hasta el 8, no queda ninguna tesela en la que se note.
 */
const CORTES = [[0, 120.823], [0, -91.847], [0, -162.377], [0, -44.637], [1, 13.283]];

/** El doble del área con signo de un anillo: positiva si va en sentido antihorario. */
function sentido(anillo) {
  let a = 0;
  for (let i = 1; i < anillo.length; i++) a += anillo[i - 1][0] * anillo[i][1] - anillo[i][0] * anillo[i - 1][1];
  return a;
}

/** Lo que queda de un polígono a un lado de una recta: `eje` y `c` dicen cuál, y `signo`, a qué lado. */
function mitad(poligono, eje, c, signo) {
  const dentro = p => (p[eje] - c) * signo > 0, otro = 1 - eje;
  const cruce = (a, b) => {
    const p = [0, 0], k = (c - a[eje]) / (b[eje] - a[eje]);
    p[eje] = c;
    p[otro] = a[otro] + k * (b[otro] - a[otro]);
    return p;
  };
  const enteros = [], tramos = [];
  for (const [i, anillo] of poligono.entries()) {
    const n = anillo.length - 1, estan = anillo.map(dentro);
    if (estan.every(Boolean)) {
      if (i === 0) return [poligono];
      enteros.push(anillo);
      continue;
    }
    if (i === 0 && !estan.some(Boolean)) return [];
    for (let k = 0; k < n; k++) {
      if (estan[k] || !estan[k + 1]) continue;
      const tramo = [cruce(anillo[k], anillo[k + 1])];
      let j = k + 1;
      for (; estan[j % n]; j++) tramo.push(anillo[j % n]);
      tramo.push(cruce(anillo[(j - 1) % n], anillo[j % n]));
      tramos.push(tramo);
    }
  }
  // A lo largo de la recta, el polígono entra y sale por turnos: donde sale un tramo sigue el que entra a su lado.
  const puntas = tramos.flatMap((tramo, k) => [{ t: tramo[0][otro], k, entra: true }, { t: tramo.at(-1)[otro], k, entra: false }]).sort((a, b) => a.t - b.t);
  const sigue = new Map();
  for (let i = 0; i < puntas.length; i += 2) {
    const [a, b] = [puntas[i], puntas[i + 1]];
    if (a.entra === b.entra) throw new Error('el contorno del mar se cruza en el corte');
    sigue.set((a.entra ? b : a).k, (a.entra ? a : b).k);
  }
  const trozos = [], usados = new Set();
  for (const k of tramos.keys()) {
    if (usados.has(k)) continue;
    const anillo = [];
    for (let j = k; !usados.has(j); j = sigue.get(j)) {
      usados.add(j);
      anillo.push(...tramos[j]);
    }
    trozos.push([[...anillo, anillo[0]]]);
  }
  // Las islas que no toca el corte, cada una en su trozo.
  const contiene = trozos.length > 1 ? trozos.map(([borde]) => preguntarA([borde], cajaDe([borde]))) : [() => true];
  for (const isla of enteros) trozos[contiene.findIndex(si => si(isla[0]))]?.push(isla);
  return trozos;
}

/** Unos polígonos cortados por todos los CORTES. */
function enTrozos(poligonos) {
  // El exterior en un sentido y los agujeros en el otro: así lo de dentro queda siempre a la izquierda.
  let salida = poligonos.map(p => p.map((anillo, i) => ((sentido(anillo) > 0) === (i === 0) ? anillo : [...anillo].reverse())));
  for (const [eje, grado] of CORTES) {
    salida = salida.flatMap(p => {
      let c = grado; // que no haya ningún punto justo en la recta
      while (p.some(anillo => anillo.some(q => q[eje] === c))) c += 1e-6;
      return [1, -1].flatMap(signo => mitad(p, eje, c, signo));
    });
  }
  return salida;
}

/** La dirección del GeoJSON del mar (si lo es: puede ser un blob o el GeoJSON mismo), para que quien lo lea lo corte. */
export const direccionDelMar = mar => (typeof mar === 'string' && /^https?:/.test(mar) ? `mar:${mar}` : mar);
/** Los protocolos de esas direcciones, tal como los distingue MapLibre. */
export const PROTOCOLOS_DEL_MAR = ['mar:http', 'mar:https'];

/** Lee el mar de una de esas direcciones y lo corta. */
export async function leerMar(direccion, signal) {
  const respuesta = await fetch(direccion.replace(/^mar:/, ''), { signal });
  if (!respuesta.ok) throw new Error(`${direccion}: ${respuesta.status}`);
  return cortarMar(await respuesta.json());
}

/** El GeoJSON del mar, con sus polígonos cortados. Si algo no cuadra, tal como estaba. */
export function cortarMar(datos) {
  try {
    const features = datos.features.map(f => {
      const { type, coordinates } = f.geometry || {};
      return type === 'Polygon' || type === 'MultiPolygon' ? { ...f, geometry: { type: 'MultiPolygon', coordinates: enTrozos(type === 'Polygon' ? [coordinates] : coordinates) } } : f;
    });
    return { ...datos, features };
  } catch (error) {
    console.warn('No se ha podido cortar el mar', error);
    return datos;
  }
}
