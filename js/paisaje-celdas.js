/**
 * Las cuentas de los mapas de biomas que hacen falta tanto en el hilo
 * principal (paisaje.js) como en el que los pinta (paisaje-pintor.js).
 */

export const SIN_GRUPO = 255;
const DILATAR_MAR = 3; // celdas que se extiende la tierra sobre el mar antes de pintar

/**
 * De los códigos de bioma de un mapa a los grupos que se pintan, listos para
 * pintar:
 * - el hielo no se pinta aquí (lo pone la capa de hielo, hielo.js): sus celdas
 *   toman el grupo de la vecina más cercana que no es hielo, así que debajo
 *   del hielo, y donde las dos fuentes no coinciden, hay un bioma y no un hueco;
 * - las celdas de mar junto a la tierra toman el bioma de su vecina unas
 *   veces, para que los biomas lleguen hasta la costa del mapa, que no es la de
 *   esta rejilla de celdas grandes (el mar, encima, los recorta).
 * @param {Uint8Array} capa  códigos de BIOME4 (filas × columnas)
 * @param rejilla  {filas, columnas}
 * @param {Uint8Array} grupoDe  código → grupo (SIN_GRUPO para el mar y lo que no se pinta)
 * @param {number} grupoHielo  el grupo del hielo
 */
export function prepararCeldas(capa, rejilla, grupoDe, grupoHielo) {
  const { filas, columnas } = rejilla;
  const n = filas * columnas;
  const celdas = new Uint8Array(n);
  const hielo = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const g = grupoDe[capa[i]];
    if (g === grupoHielo) { celdas[i] = SIN_GRUPO; hielo[i] = 1; } else celdas[i] = g;
  }
  // Hielo: hasta que no quede ninguna celda por llenar (o ninguna pueda llenarse).
  let pendientes = hielo;
  for (let vuelta = 0; vuelta < Math.max(filas, columnas); vuelta++) {
    const llenas = crecer(celdas, pendientes, filas, columnas);
    if (!llenas) break;
  }
  // Mar: unas pocas veces.
  const mar = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (celdas[i] === SIN_GRUPO && !hielo[i]) mar[i] = 1;
  for (let vuelta = 0; vuelta < DILATAR_MAR; vuelta++) crecer(celdas, mar, filas, columnas);
  return celdas;
}

/**
 * Las celdas marcadas en `pendientes` que no tienen grupo y tienen una vecina
 * con grupo toman el de una vecina (la rejilla da la vuelta al mundo en
 * longitud). Devuelve cuántas se han llenado.
 */
function crecer(celdas, pendientes, filas, columnas) {
  const nuevas = [];
  for (let f = 0; f < filas; f++) {
    for (let c = 0; c < columnas; c++) {
      const i = f * columnas + c;
      if (!pendientes[i] || celdas[i] !== SIN_GRUPO) continue;
      const vecinas = [
        f > 0 ? celdas[i - columnas] : SIN_GRUPO,
        f < filas - 1 ? celdas[i + columnas] : SIN_GRUPO,
        celdas[f * columnas + (c + columnas - 1) % columnas],
        celdas[f * columnas + (c + 1) % columnas],
      ];
      for (const g of vecinas) {
        if (g !== SIN_GRUPO) { nuevas.push(i, g); break; }
      }
    }
  }
  for (let k = 0; k < nuevas.length; k += 2) celdas[nuevas[k]] = nuevas[k + 1];
  return nuevas.length / 2;
}

const RAD = Math.PI / 180;
export const mercator = lat => Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2));

/**
 * Para cada columna y cada fila de una imagen de Mercator (de `norte` a `sur`
 * y de -180 a 180), su posición en la rejilla en celdas, con 0 en el centro
 * de la primera.
 */
export function posicionesMercator(rejilla, ancho, alto, norte, sur) {
  const { oeste, este, paso } = rejilla;
  const gx = new Float64Array(ancho), gy = new Float64Array(alto);
  for (let x = 0; x < ancho; x++) gx[x] = ((x + 0.5) / ancho * (este - oeste)) / paso - 0.5;
  for (let y = 0; y < alto; y++) {
    const m = mercator(norte) - (y + 0.5) / alto * (mercator(norte) - mercator(sur));
    const lat = Math.atan(Math.sinh(m)) / RAD;
    gy[y] = (rejilla.norte - lat) / paso - 0.5;
  }
  return { ancho, alto, gx, gy };
}

const SIGMA = 0.6; // anchura de la campana con la que cada píxel pesa las celdas cercanas, en celdas

/**
 * Pinta un mapa ya preparado (prepararCeldas) en una imagen de Mercator
 * (posicionesMercator). Cada celda pintada tal cual sale como un cuadro, y
 * los bordes entre biomas en escalera; aquí cada píxel mira las 4 × 4 celdas
 * más cercanas y toma el grupo que más pesa entre ellas, con un peso que baja
 * con la distancia (una campana de SIGMA celdas): los bordes salen curvos y
 * pasan entre las celdas. Devuelve los píxeles (RGBA en un Uint32Array).
 */
export function pintarMapa(celdas, rejilla, posiciones, colorDe) {
  const { filas, columnas } = rejilla;
  const { ancho, alto, gx, gy } = posiciones;
  const pixeles = new Uint32Array(ancho * alto);
  const pesos = new Float32Array(SIN_GRUPO + 1);
  const campana = d => Math.exp(-(d * d) / (2 * SIGMA * SIGMA));
  // Las 4 columnas de cada x y sus pesos no dependen de la fila: se calculan una vez.
  const columnaDe = new Int32Array(ancho * 4), wx = new Float32Array(ancho * 4);
  for (let x = 0; x < ancho; x++) {
    const i0 = Math.floor(gx[x]) - 1;
    for (let b = 0; b < 4; b++) {
      columnaDe[x * 4 + b] = (i0 + b + columnas) % columnas; // la rejilla da la vuelta al mundo
      wx[x * 4 + b] = campana(i0 + b - gx[x]);
    }
  }
  const wy = new Float32Array(4), bases = new Int32Array(4);
  for (let y = 0; y < alto; y++) {
    const fy = gy[y];
    if (fy < -1.5 || fy > filas + 0.5) continue; // fuera de la rejilla (al norte o al sur)
    const j0 = Math.floor(fy) - 1;
    for (let a = 0; a < 4; a++) {
      const fila = j0 + a;
      wy[a] = fila >= 0 && fila < filas ? campana(fila - fy) : 0;
      bases[a] = Math.min(filas - 1, Math.max(0, fila)) * columnas;
    }
    for (let x = 0; x < ancho; x++) {
      let mejor = SIN_GRUPO, maximo = 0;
      for (let a = 0; a < 4; a++) {
        if (wy[a] === 0) continue;
        for (let b = 0; b < 4; b++) {
          const g = celdas[bases[a] + columnaDe[x * 4 + b]];
          if (g === SIN_GRUPO) continue;
          const p = (pesos[g] += wy[a] * wx[x * 4 + b]);
          if (p > maximo) { maximo = p; mejor = g; }
        }
      }
      if (mejor !== SIN_GRUPO) {
        pixeles[y * ancho + x] = colorDe[mejor];
        // Deja los pesos a cero para el píxel siguiente (solo los que se han tocado).
        for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) pesos[celdas[bases[a] + columnaDe[x * 4 + b]]] = 0;
      }
    }
  }
  return pixeles;
}
