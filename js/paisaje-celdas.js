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
 * Las celdas marcadas en `pendientes` que no tienen grupo y tienen alguna
 * vecina con grupo (de las ocho de alrededor) toman el que más se repite entre
 * ellas: así lo rellenado crece igual en todas las direcciones (tomar siempre
 * la de arriba, si la hay, alargaba los biomas en rayas de norte a sur). La
 * rejilla da la vuelta al mundo en longitud. Devuelve cuántas se han llenado.
 */
function crecer(celdas, pendientes, filas, columnas) {
  const nuevas = [];
  const cuenta = new Uint8Array(SIN_GRUPO);
  const vistos = [];
  for (let f = 0; f < filas; f++) {
    for (let c = 0; c < columnas; c++) {
      const i = f * columnas + c;
      if (!pendientes[i] || celdas[i] !== SIN_GRUPO) continue;
      let mejor = SIN_GRUPO, maximo = 0;
      for (let df = -1; df <= 1; df++) {
        const ff = f + df;
        if (ff < 0 || ff >= filas) continue;
        for (let dc = -1; dc <= 1; dc++) {
          if (!df && !dc) continue;
          const g = celdas[ff * columnas + (c + dc + columnas) % columnas];
          if (g === SIN_GRUPO) continue;
          if (!cuenta[g]) vistos.push(g);
          // Las de los lados (no en diagonal) pesan el doble: desempatan.
          cuenta[g] += df && dc ? 1 : 2;
          if (cuenta[g] > maximo) { maximo = cuenta[g]; mejor = g; }
        }
      }
      for (const g of vistos) cuenta[g] = 0;
      vistos.length = 0;
      if (mejor !== SIN_GRUPO) nuevas.push(i, mejor);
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

const SIGMA = 0.6; // anchura de la campana con la que cada píxel pesa las celdas cercanas, en celdas (de norte a sur)
const MEDIO_MAX = 8; // como mucho, cuántas columnas se miran a cada lado

/**
 * Anchura de la campana de este a oeste, en columnas, a la latitud `lat`. Las
 * celdas de la rejilla miden lo mismo de norte a sur en todas partes, pero de
 * este a oeste se estrechan hacia los polos: a 72° N, una mide unos 17 km de
 * ancho y 55 de alto, y las manchas de dos o tres celdas del modelo salían
 * como rayas hacia el polo. Desde 45° la campana se va ensanchando hasta medir
 * lo mismo en km en las dos direcciones; más al sur, como siempre.
 */
function sigmaColumnas(lat) {
  const a = Math.abs(lat);
  if (a <= 45) return SIGMA;
  const transicion = Math.min(1, (a - 45) / 15);
  const suave = transicion * transicion * (3 - 2 * transicion);
  const ancha = SIGMA / Math.max(Math.cos(a * Math.PI / 180), 0.1);
  return Math.min(SIGMA + suave * (ancha - SIGMA), MEDIO_MAX / 2.5);
}

/**
 * Pinta un mapa ya preparado (prepararCeldas) en una imagen de Mercator
 * (posicionesMercator). Cada celda pintada tal cual sale como un cuadro, y
 * los bordes entre biomas en escalera; aquí cada píxel mira las celdas más
 * cercanas (4 filas y, de este a oeste, más columnas hacia los polos) y toma
 * el grupo que más pesa entre ellas, con un peso que baja con la distancia
 * (una campana de SIGMA celdas de norte a sur y de sigmaColumnas() de este a
 * oeste): los bordes salen curvos y pasan entre las celdas. Devuelve los
 * píxeles (RGBA en un Uint32Array).
 */
export function pintarMapa(celdas, rejilla, posiciones, colorDe) {
  const { filas, columnas, norte, paso } = rejilla;
  const { ancho, alto, gx, gy } = posiciones;
  const pixeles = new Uint32Array(ancho * alto);
  const pesos = new Float32Array(SIN_GRUPO + 1);
  const campana = (d, s) => Math.exp(-(d * d) / (2 * s * s));
  // Las columnas de cada x y sus pesos solo cambian con la anchura de la campana: se rehacen cuando cambia.
  const columnaDe = new Int32Array(ancho * 2 * MEDIO_MAX), wx = new Float32Array(ancho * 2 * MEDIO_MAX);
  let sigmaHecha = -1, ancha = 0;
  const wy = new Float32Array(4), bases = new Int32Array(4);
  for (let y = 0; y < alto; y++) {
    const fy = gy[y];
    if (fy < -1.5 || fy > filas + 0.5) continue; // fuera de la rejilla (al norte o al sur)
    const sx = Math.round(sigmaColumnas(norte - (fy + 0.5) * paso) * 20) / 20;
    if (sx !== sigmaHecha) {
      sigmaHecha = sx;
      const medio = Math.max(2, Math.ceil(2.5 * sx));
      ancha = 2 * medio;
      for (let x = 0; x < ancho; x++) {
        const i0 = Math.floor(gx[x]) - (medio - 1);
        for (let b = 0; b < ancha; b++) {
          columnaDe[x * ancha + b] = (i0 + b + columnas) % columnas; // la rejilla da la vuelta al mundo
          wx[x * ancha + b] = campana(i0 + b - gx[x], sx);
        }
      }
    }
    const j0 = Math.floor(fy) - 1;
    for (let a = 0; a < 4; a++) {
      const fila = j0 + a;
      wy[a] = fila >= 0 && fila < filas ? campana(fila - fy, SIGMA) : 0;
      bases[a] = Math.min(filas - 1, Math.max(0, fila)) * columnas;
    }
    for (let x = 0; x < ancho; x++) {
      let mejor = SIN_GRUPO, maximo = 0;
      const x0 = x * ancha;
      for (let a = 0; a < 4; a++) {
        if (wy[a] === 0) continue;
        for (let b = 0; b < ancha; b++) {
          const g = celdas[bases[a] + columnaDe[x0 + b]];
          if (g === SIN_GRUPO) continue;
          const p = (pesos[g] += wy[a] * wx[x0 + b]);
          if (p > maximo) { maximo = p; mejor = g; }
        }
      }
      if (mejor !== SIN_GRUPO) {
        pixeles[y * ancho + x] = colorDe[mejor];
        // Deja los pesos a cero para el píxel siguiente (solo los que se han tocado).
        for (let a = 0; a < 4; a++) for (let b = 0; b < ancha; b++) pesos[celdas[bases[a] + columnaDe[x0 + b]]] = 0;
      }
    }
  }
  return pixeles;
}

/**
 * El grupo que pintarMapa() pinta en un punto cualquiera (lon, lat) de un mapa
 * ya preparado (prepararCeldas): el mismo voto, con la misma campana, que se
 * hace para cada píxel. Para poner encima algo que case con la imagen (los
 * signos de signos-teselas.js). SIN_GRUPO si ahí no hay nada.
 */
export function grupoEn(celdas, rejilla, lon, lat) {
  const { filas, columnas, norte, oeste, paso } = rejilla;
  const fx = (lon - oeste) / paso - 0.5, fy = (norte - lat) / paso - 0.5;
  if (fy < -1.5 || fy > filas + 0.5) return SIN_GRUPO;
  const campana = (d, s) => Math.exp(-(d * d) / (2 * s * s));
  const sx = Math.round(sigmaColumnas(lat) * 20) / 20;
  const medio = Math.max(2, Math.ceil(2.5 * sx));
  const i0 = Math.floor(fx) - (medio - 1), j0 = Math.floor(fy) - 1;
  let mejor = SIN_GRUPO, maximo = 0;
  tocados.length = 0;
  for (let a = 0; a < 4; a++) {
    const fila = j0 + a;
    if (fila < 0 || fila >= filas) continue;
    const wy = campana(fila - fy, SIGMA);
    for (let b = 0; b < 2 * medio; b++) {
      const g = celdas[fila * columnas + (((i0 + b) % columnas) + columnas) % columnas];
      if (g === SIN_GRUPO) continue;
      if (pesosPunto[g] === 0) tocados.push(g);
      const p = (pesosPunto[g] += wy * campana(i0 + b - fx, sx));
      if (p > maximo) { maximo = p; mejor = g; }
    }
  }
  for (const g of tocados) pesosPunto[g] = 0;
  return mejor;
}
const pesosPunto = new Float64Array(SIN_GRUPO + 1), tocados = []; // de grupoEn(), para no crearlos en cada punto

/**
 * El grupo que grupoEn() da en toda una caja ([oeste, norte, este, sur]) si en
 * ella, y en las celdas de alrededor que votan, solo hay uno (o ninguno:
 * SIN_GRUPO); undefined si hay varios.
 */
export function grupoComun(celdas, rejilla, [oeste, norte, este, sur]) {
  const { filas, columnas, paso } = rejilla;
  const columna = lon => Math.floor((lon - rejilla.oeste) / paso - 0.5), fila = lat => Math.floor((rejilla.norte - lat) / paso - 0.5);
  const medio = Math.max(2, Math.ceil(2.5 * Math.max(sigmaColumnas(norte), sigmaColumnas(sur)) + 0.1));
  const [i0, i1, j0, j1] = [columna(oeste) - medio + 1, columna(este) + medio, fila(norte) - 1, fila(sur) + 2];
  if (j0 < 0 || j1 >= filas) return undefined;
  const g = celdas[j0 * columnas + ((i0 % columnas) + columnas) % columnas];
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (celdas[j * columnas + ((i % columnas) + columnas) % columnas] !== g) return undefined;
  return g;
}

const PESOS_DESENFOQUE = [1, 4, 6, 4, 1]; // una campana de un píxel (binomial: suman 16)

/**
 * Desenfoca un mapa pintado (los píxeles RGBA de pintarMapa, en el sitio) con
 * una campana de un píxel en las dos direcciones: de un bioma al otro se pasa
 * en unos pocos píxeles y no en escalón, y al ampliar el mapa los bordes salen
 * suaves. Se hace aquí y no con el filtro del canvas (`ctx.filter = 'blur()'`),
 * porque no todos los navegadores lo aplican (Firefox para Android no lo hacía,
 * y los bordes salían en escalera al acercarse).
 *
 * Los colores se mezclan multiplicados por su opacidad, como hace el canvas:
 * junto a los píxeles transparentes (el mar lejos de la costa) el color no se
 * oscurece, solo se vuelve más transparente. La imagen da la vuelta al mundo,
 * así que de lado a lado el borde izquierdo sigue en el derecho; arriba y
 * abajo se repite la última fila.
 */
export function desenfocar(pixeles, ancho, alto) {
  const bytes = new Uint8Array(pixeles.buffer, pixeles.byteOffset, pixeles.byteLength);
  // Las filas ya desenfocadas de lado a lado, en un anillo de cinco: la fila y sale de las filas y - 2 … y + 2.
  // Así se puede escribir el resultado en el sitio: cuando se escribe la fila y, la y + 2 ya está en el anillo.
  const anillo = Array.from({ length: 5 }, () => new Uint16Array(ancho * 4));
  const horizontal = (y, destino) => {
    const fila = Math.min(alto - 1, Math.max(0, y)) * ancho;
    for (let x = 0; x < ancho; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = 0; k < 5; k++) {
        const i = (fila + (x + k - 2 + ancho) % ancho) * 4;
        const alfa = bytes[i + 3];
        if (!alfa) continue;
        const w = PESOS_DESENFOQUE[k];
        if (alfa === 255) {
          r += w * bytes[i]; g += w * bytes[i + 1]; b += w * bytes[i + 2];
        } else { // (pintarMapa solo deja píxeles opacos o transparentes; esto es por si acaso)
          r += w * Math.round(bytes[i] * alfa / 255); g += w * Math.round(bytes[i + 1] * alfa / 255); b += w * Math.round(bytes[i + 2] * alfa / 255);
        }
        a += w * alfa;
      }
      const j = x * 4;
      destino[j] = r; destino[j + 1] = g; destino[j + 2] = b; destino[j + 3] = a;
    }
  };
  for (let k = -2; k <= 1; k++) horizontal(k, anillo[(k + 5) % 5]);
  for (let y = 0; y < alto; y++) {
    horizontal(y + 2, anillo[(y + 2) % 5]);
    const filas = [anillo[(y + 3) % 5], anillo[(y + 4) % 5], anillo[y % 5], anillo[(y + 1) % 5], anillo[(y + 2) % 5]];
    const salida = y * ancho * 4;
    for (let j = 0; j < ancho * 4; j += 4) {
      let a = 0;
      for (let k = 0; k < 5; k++) a += PESOS_DESENFOQUE[k] * filas[k][j + 3];
      if (!a) {
        bytes[salida + j] = bytes[salida + j + 1] = bytes[salida + j + 2] = bytes[salida + j + 3] = 0;
        continue;
      }
      let r = 0, g = 0, b = 0;
      for (let k = 0; k < 5; k++) {
        const w = PESOS_DESENFOQUE[k], f = filas[k];
        r += w * f[j]; g += w * f[j + 1]; b += w * f[j + 2];
      }
      // De multiplicado por la opacidad a RGBA normal (el de ImageData). Las sumas van multiplicadas por 16 × 16.
      bytes[salida + j] = Math.min(255, Math.round(r * 255 / a));
      bytes[salida + j + 1] = Math.min(255, Math.round(g * 255 / a));
      bytes[salida + j + 2] = Math.min(255, Math.round(b * 255 / a));
      bytes[salida + j + 3] = Math.round(a / 256);
    }
  }
  return pixeles;
}
