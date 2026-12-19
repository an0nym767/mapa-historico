/**
 * Geometría plana para las zonas de las correcciones de las fronteras y para
 * exportar una zona: si un punto cae en un polígono, quitar de una línea lo que
 * cae dentro de unos polígonos, saber si un tramo va por el borde de un
 * polígono, y recortar formas y líneas a una caja. Coordenadas [lon, lat], en
 * grados, sin proyectar: para zonas de un país o una región basta.
 */

/** La caja [oeste, sur, este, norte] de una lista de anillos o líneas (arrays de [lon, lat]). */
export function cajaDe(lineas) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const linea of lineas) {
    for (const [x, y] of linea) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return [x0, y0, x1, y1];
}

export const cajasSeTocan = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/** Los polígonos de una geometría (Polygon o MultiPolygon) como [[exterior, agujeros…], …]. */
export function poligonosDe(geometria) {
  if (!geometria) return [];
  if (geometria.type === 'Polygon') return [geometria.coordinates];
  if (geometria.type === 'MultiPolygon') return geometria.coordinates;
  return [];
}

/** Si el punto está dentro del anillo (regla par-impar). */
function enAnillo(x, y, anillo) {
  let dentro = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i], [xj, yj] = anillo[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

/** Si el punto cae dentro de alguno de los polígonos ([[exterior, agujeros…], …]). */
export function puntoEnPoligonos(x, y, poligonos) {
  return poligonos.some(([exterior, ...agujeros]) => enAnillo(x, y, exterior) && !agujeros.some(a => enAnillo(x, y, a)));
}

/**
 * Una zona preparada para las cuentas: sus polígonos, su caja y sus lados
 * (cada uno, [x0, y0, x1, y1]).
 */
export function prepararZona(geometria) {
  const poligonos = poligonosDe(geometria);
  const lados = [];
  for (const poligono of poligonos) {
    for (const anillo of poligono) {
      for (let i = 1; i < anillo.length; i++) lados.push([...anillo[i - 1], ...anillo[i]]);
    }
  }
  return { poligonos, lados, caja: cajaDe(poligonos.flat()) };
}

export const puntoEnZona = (x, y, zona) => x >= zona.caja[0] && x <= zona.caja[2] && y >= zona.caja[1] && y <= zona.caja[3] && puntoEnPoligonos(x, y, zona.poligonos);

/** Dónde corta el segmento p→q al segmento a→b: el parámetro t de p→q (0–1), o null. */
function corte(px, py, qx, qy, ax, ay, bx, by) {
  const rx = qx - px, ry = qy - py, sx = bx - ax, sy = by - ay;
  const d = rx * sy - ry * sx;
  if (d === 0) return null; // paralelos: si van uno encima del otro, los cortes de los extremos bastan
  const t = ((ax - px) * sy - (ay - py) * sx) / d;
  const u = ((ax - px) * ry - (ay - py) * rx) / d;
  return t > 0 && t < 1 && u >= 0 && u <= 1 ? t : null;
}

/**
 * Una línea ([[lon, lat], …]) sin lo que cae dentro de las zonas: los trozos
 * que quedan fuera. Cada segmento se parte donde cruza el borde de una zona, y
 * cada trozo se queda si su punto medio está fuera de todas.
 */
export function lineaFueraDe(linea, zonas) {
  const caja = cajaDe([linea]);
  const cerca = zonas.filter(z => cajasSeTocan(z.caja, caja));
  if (!cerca.length) return [linea];
  const trozos = [];
  let actual = null;
  const fuera = (x, y) => !cerca.some(z => puntoEnZona(x, y, z));
  for (let i = 1; i < linea.length; i++) {
    const [px, py] = linea[i - 1], [qx, qy] = linea[i];
    const ts = [0, 1];
    const cajaSeg = [Math.min(px, qx), Math.min(py, qy), Math.max(px, qx), Math.max(py, qy)];
    for (const z of cerca) {
      if (!cajasSeTocan(z.caja, cajaSeg)) continue;
      for (const [ax, ay, bx, by] of z.lados) {
        if (Math.max(ax, bx) < cajaSeg[0] || Math.min(ax, bx) > cajaSeg[2] || Math.max(ay, by) < cajaSeg[1] || Math.min(ay, by) > cajaSeg[3]) continue;
        const t = corte(px, py, qx, qy, ax, ay, bx, by);
        if (t !== null) ts.push(t);
      }
    }
    ts.sort((a, b) => a - b);
    for (let k = 1; k < ts.length; k++) {
      const [t0, t1] = [ts[k - 1], ts[k]];
      if (t1 - t0 < 1e-12) continue;
      const a = [px + (qx - px) * t0, py + (qy - py) * t0], b = [px + (qx - px) * t1, py + (qy - py) * t1];
      if (fuera((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) {
        if (!actual) {
          actual = [a];
          trozos.push(actual);
        }
        actual.push(b);
      } else {
        actual = null;
      }
    }
  }
  return trozos.filter(t => t.length > 1);
}

/** Distancia (en grados) de un punto a un segmento. */
function aSegmento(x, y, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0;
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
}

/** Si el tramo p→q va por el borde de la zona (sus extremos y su medio, a menos de `tolerancia` grados de un lado). */
export function tramoEnBorde(p, q, zona, tolerancia = 2e-5) {
  const puntos = [p, q, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]];
  return puntos.every(([x, y]) => zona.lados.some(([ax, ay, bx, by]) => aSegmento(x, y, ax, ay, bx, by) <= tolerancia));
}

// ── Recortar a una caja (para exportar una zona) ──────────────────────────

/** Un anillo recortado a la caja (Sutherland–Hodgman): puede quedar vacío. */
function anilloEnCaja(anillo, [x0, y0, x1, y1]) {
  let puntos = anillo.slice(0, -1);
  const bordes = [
    [p => p[0] >= x0, (a, b) => [x0, a[1] + ((b[1] - a[1]) * (x0 - a[0])) / (b[0] - a[0])]],
    [p => p[0] <= x1, (a, b) => [x1, a[1] + ((b[1] - a[1]) * (x1 - a[0])) / (b[0] - a[0])]],
    [p => p[1] >= y0, (a, b) => [a[0] + ((b[0] - a[0]) * (y0 - a[1])) / (b[1] - a[1]), y0]],
    [p => p[1] <= y1, (a, b) => [a[0] + ((b[0] - a[0]) * (y1 - a[1])) / (b[1] - a[1]), y1]],
  ];
  for (const [dentro, cruce] of bordes) {
    if (!puntos.length) break;
    const salida = [];
    for (let i = 0; i < puntos.length; i++) {
      const a = puntos[(i + puntos.length - 1) % puntos.length], b = puntos[i];
      if (dentro(b)) {
        if (!dentro(a)) salida.push(cruce(a, b));
        salida.push(b);
      } else if (dentro(a)) {
        salida.push(cruce(a, b));
      }
    }
    puntos = salida;
  }
  return puntos.length >= 3 ? [...puntos, puntos[0]] : [];
}

/** Un Polygon o MultiPolygon recortado a la caja, o null si no queda nada. */
export function poligonoEnCaja(geometria, caja) {
  const poligonos = [];
  for (const [exterior, ...agujeros] of poligonosDe(geometria)) {
    if (!cajasSeTocan(cajaDe([exterior]), caja)) continue;
    const fuera = anilloEnCaja(exterior, caja);
    if (!fuera.length) continue;
    poligonos.push([fuera, ...agujeros.map(a => anilloEnCaja(a, caja)).filter(a => a.length)]);
  }
  if (!poligonos.length) return null;
  return poligonos.length === 1 ? { type: 'Polygon', coordinates: poligonos[0] } : { type: 'MultiPolygon', coordinates: poligonos };
}

/** Una línea recortada a la caja (Liang–Barsky en cada segmento): los trozos que quedan dentro. */
function lineaEnCaja(linea, [x0, y0, x1, y1]) {
  const trozos = [];
  let actual = null;
  for (let i = 1; i < linea.length; i++) {
    const [px, py] = linea[i - 1], [qx, qy] = linea[i];
    const dx = qx - px, dy = qy - py;
    let t0 = 0, t1 = 1, vale = true;
    for (const [p, q] of [[-dx, px - x0], [dx, x1 - px], [-dy, py - y0], [dy, y1 - py]]) {
      if (p === 0) {
        if (q < 0) vale = false;
      } else {
        const r = q / p;
        if (p < 0) t0 = Math.max(t0, r);
        else t1 = Math.min(t1, r);
      }
    }
    if (!vale || t0 > t1) {
      actual = null;
      continue;
    }
    const a = [px + dx * t0, py + dy * t0], b = [px + dx * t1, py + dy * t1];
    if (!actual || t0 > 0) {
      actual = [a];
      trozos.push(actual);
    }
    actual.push(b);
    if (t1 < 1) actual = null;
  }
  return trozos.filter(t => t.length > 1);
}

/** Un LineString o MultiLineString recortado a la caja, o null si no queda nada. */
export function lineasEnCaja(geometria, caja) {
  const lineas = geometria?.type === 'LineString' ? [geometria.coordinates] : geometria?.type === 'MultiLineString' ? geometria.coordinates : [];
  const trozos = lineas.filter(l => cajasSeTocan(cajaDe([l]), caja)).flatMap(l => lineaEnCaja(l, caja));
  if (!trozos.length) return null;
  return trozos.length === 1 ? { type: 'LineString', coordinates: trozos[0] } : { type: 'MultiLineString', coordinates: trozos };
}

/** Cualquier geometría recortada a la caja (los puntos, si caen dentro), o null. */
export function geometriaEnCaja(geometria, caja) {
  if (!geometria) return null;
  if (geometria.type === 'Point') {
    const [x, y] = geometria.coordinates;
    return x >= caja[0] && x <= caja[2] && y >= caja[1] && y <= caja[3] ? geometria : null;
  }
  if (geometria.type === 'Polygon' || geometria.type === 'MultiPolygon') return poligonoEnCaja(geometria, caja);
  return lineasEnCaja(geometria, caja);
}
