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
  const n = rejilla.filas * rejilla.columnas;
  const celdas = new Uint8Array(n);
  const hielo = [], mar = [];
  for (let i = 0; i < n; i++) {
    const g = celdas[i] = grupoDe[capa[i]];
    if (g === grupoHielo) { celdas[i] = SIN_GRUPO; hielo.push(i); } else if (g === SIN_GRUPO) mar.push(i);
  }
  crecer(celdas, hielo, Infinity, rejilla); // hasta que no quede ninguna por llenar (o ninguna pueda llenarse)
  crecer(celdas, mar, DILATAR_MAR, rejilla);
  return celdas;
}

/**
 * Llena unas celdas sin grupo (`faltan`, sus números) en tantas vueltas: en cada
 * una, las que tienen alguna vecina con grupo (de las ocho de alrededor) toman
 * el que más se repite entre ellas. Así lo rellenado crece igual en todas las
 * direcciones (tomar siempre la de arriba, si la hay, alargaba los biomas en
 * rayas de norte a sur). La rejilla da la vuelta al mundo en longitud.
 */
function crecer(celdas, faltan, vueltas, { filas, columnas }) {
  const falta = new Uint8Array(celdas.length), cuenta = new Uint8Array(SIN_GRUPO), vistos = [];
  const cadaVecina = (i, f) => {
    const fila = Math.floor(i / columnas), c = i - fila * columnas, oeste = c ? -1 : columnas - 1, este = c === columnas - 1 ? 1 - columnas : 1;
    for (let v = fila ? i - columnas : i; v <= i + columnas && v < celdas.length; v += columnas) {
      f(v + oeste, v !== i);
      if (v !== i) f(v, false);
      f(v + este, v !== i);
    }
  };
  let mejor, maximo;
  const votar = (v, diagonal) => {
    const g = celdas[v];
    if (g === SIN_GRUPO) return;
    if (!cuenta[g]) vistos.push(g);
    cuenta[g] += diagonal ? 1 : 2; // las de los lados pesan el doble: desempatan
    if (cuenta[g] > maximo) { maximo = cuenta[g]; mejor = g; }
  };
  for (const i of faltan) falta[i] = 1;
  // Después de la primera vuelta solo pueden llenarse las vecinas de las que se han llenado en la anterior.
  for (let vuelta = 0; vuelta < vueltas && faltan.length; vuelta++) {
    const nuevas = [], siguientes = [];
    for (const i of faltan) {
      mejor = SIN_GRUPO;
      maximo = 0;
      cadaVecina(i, votar);
      for (const g of vistos) cuenta[g] = 0;
      vistos.length = 0;
      if (mejor !== SIN_GRUPO) nuevas.push(i, mejor);
    }
    for (let k = 0; k < nuevas.length; k += 2) { celdas[nuevas[k]] = nuevas[k + 1]; falta[nuevas[k]] = 0; }
    for (let k = 0; k < nuevas.length; k += 2) cadaVecina(nuevas[k], v => { if (falta[v] === 1) { falta[v] = 2; siguientes.push(v); } });
    for (const i of siguientes) falta[i] = 1;
    faltan = siguientes;
  }
}

const RAD = Math.PI / 180;
export const mercator = lat => Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2));

/**
 * Para cada columna y cada fila de una imagen de Mercator (de `norte` a `sur`
 * y de -180 a 180), su posición en la rejilla en celdas, con 0 en el centro
 * de la primera. `ancho` es un múltiplo de las columnas de la rejilla.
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
const VARIOS = SIN_GRUPO - 1; // en vez de un grupo: hay más de uno (nunca hay tantos)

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
 *
 * Los píxeles seguidos que miran las mismas celdas van juntos: un tramo de una
 * fila, en una banda de varias. En más de la mitad de los tramos todas las celdas
 * son de un grupo (o de ninguno) y no hay nada que pesar. En los demás, lo que
 * suma cada grupo en cada fila de celdas vale para toda la banda.
 */
export function pintarMapa(celdas, rejilla, posiciones, colorDe) {
  const { filas, columnas, norte, paso } = rejilla;
  const { ancho, alto, gx, gy } = posiciones;
  const pixeles = new Uint32Array(ancho * alto);
  const campana = (d, s) => Math.exp(-(d * d) / (2 * s * s));
  const tramos = [0]; // el primer píxel de cada uno
  for (let x = 1; x < ancho; x++) if (Math.floor(gx[x]) !== Math.floor(gx[x - 1])) tramos.push(x);
  const cuantos = tramos.length;
  tramos.push(ancho);
  // De cada tramo, en la banda de ahora: su grupo (o VARIOS) y, si hay varios, dónde empiezan los suyos en `grupos` y sus
  // sumas en `sumas`, que van por píxeles, grupos y las cuatro filas de celdas.
  const unico = new Uint8Array(cuantos), desde = new Int32Array(cuantos + 1), sumasDesde = new Int32Array(cuantos);
  let grupos = new Uint8Array(cuantos * 4), sumas = new Float64Array(cuantos * 4 * 16);
  const puesto = new Int16Array(SIN_GRUPO + 1).fill(-1); // grupo → el sitio que le toca en su tramo
  const wy = new Float64Array(4), bases = new Int32Array(4);
  // Los pesos de las columnas de celdas para cada píxel de un tramo entero: son los mismos en todos.
  const porCelda = ancho / columnas, entero = porCelda - (tramos[1] % porCelda);
  let wx = null, medio = 0, sigma = -1, banda = NaN;

  // Cuántas celdas de cada grupo hay en las que mira un tramo, y de cuántos grupos: de un tramo al siguiente entra una
  // columna de celdas y sale otra.
  const cuenta = new Uint8Array(SIN_GRUPO + 1);
  let distintos = 0;
  const enRejilla = i => (i < 0 ? i + columnas : i >= columnas ? i - columnas : i); // da la vuelta al mundo
  const columna = (i, signo) => {
    const c = enRejilla(i);
    for (let a = 0; a < 4; a++) {
      const g = bases[a] < 0 ? SIN_GRUPO : celdas[bases[a] + c];
      if (g === SIN_GRUPO) continue;
      if (signo > 0) { if (!cuenta[g]++) distintos++; } else if (!--cuenta[g]) distintos--;
    }
  };

  const prepararBanda = () => {
    let g0 = 0, s0 = 0;
    cuenta.fill(0);
    distintos = 0;
    for (let k = 0; k < cuantos; k++) {
      desde[k] = g0;
      sumasDesde[k] = s0;
      const x0 = tramos[k], n = tramos[k + 1] - x0, i0 = Math.floor(gx[x0]) - (medio - 1);
      if (k) { columna(i0 - 1, -1); columna(i0 + 2 * medio - 1, 1); } else for (let b = 0; b < 2 * medio; b++) columna(i0 + b, 1);
      if (!distintos) { unico[k] = SIN_GRUPO; continue; }
      if (distintos === 1 && k && unico[k - 1] < VARIOS && cuenta[unico[k - 1]]) { unico[k] = unico[k - 1]; continue; } // el mismo que el de antes
      if (grupos.length < g0 + 64) { const mas = new Uint8Array(grupos.length * 2); mas.set(grupos); grupos = mas; }
      for (let a = 0; a < 4; a++) {
        if (bases[a] < 0) continue;
        for (let b = 0; b < 2 * medio; b++) {
          const g = celdas[bases[a] + enRejilla(i0 + b)];
          if (g === SIN_GRUPO || puesto[g] >= 0) continue;
          puesto[g] = g0 - desde[k];
          grupos[g0++] = g;
        }
      }
      const suyos = g0 - desde[k];
      unico[k] = !suyos ? SIN_GRUPO : suyos === 1 ? grupos[desde[k]] : VARIOS;
      if (suyos > 1) {
        const total = n * suyos * 4;
        if (sumas.length < s0 + total) { const mas = new Float64Array((s0 + total) * 2); mas.set(sumas); sumas = mas; }
        sumas.fill(0, s0, s0 + total);
        const w0 = ((x0 + entero) % porCelda) * 2 * medio;
        for (let a = 0; a < 4; a++) {
          if (bases[a] < 0) continue;
          for (let b = 0; b < 2 * medio; b++) {
            const g = celdas[bases[a] + enRejilla(i0 + b)];
            if (g === SIN_GRUPO) continue;
            for (let s = s0 + puesto[g] * 4 + a, w = w0 + b; s < s0 + total; s += suyos * 4, w += 2 * medio) sumas[s] += wx[w];
          }
        }
        s0 += total;
      }
      for (let q = desde[k]; q < g0; q++) puesto[grupos[q]] = -1;
    }
    desde[cuantos] = g0;
  };

  for (let y = 0; y < alto; y++) {
    const fy = gy[y];
    if (fy < -1.5 || fy > filas + 0.5) continue; // fuera de la rejilla (al norte o al sur)
    const j0 = Math.floor(fy) - 1, sx = Math.round(sigmaColumnas(norte - (fy + 0.5) * paso) * 20) / 20;
    if (sx !== sigma) { // los pesos de las columnas solo cambian con la anchura de la campana
      sigma = sx;
      medio = Math.max(2, Math.ceil(2.5 * sx));
      wx = new Float64Array(porCelda * 2 * medio);
      for (let q = 0; q < porCelda; q++) {
        const x = tramos[1] + q, i0 = Math.floor(gx[x]) - (medio - 1);
        for (let b = 0; b < 2 * medio; b++) wx[q * 2 * medio + b] = campana(i0 + b - gx[x], sx);
      }
      banda = NaN;
    }
    if (j0 !== banda) {
      banda = j0;
      for (let a = 0; a < 4; a++) bases[a] = j0 + a >= 0 && j0 + a < filas ? (j0 + a) * columnas : -1;
      prepararBanda();
    }
    for (let a = 0; a < 4; a++) wy[a] = campana(j0 + a - fy, SIGMA);
    const [w0, w1, w2, w3] = wy, salida = y * ancho;
    for (let k = 0; k < cuantos; k++) {
      const g = unico[k];
      if (g === SIN_GRUPO) continue; // no hay nada
      if (g !== VARIOS) { const color = colorDe[g]; for (let x = tramos[k]; x < tramos[k + 1]; x++) pixeles[salida + x] = color; continue; }
      const primero = desde[k], suyos = desde[k + 1] - primero;
      let i = sumasDesde[k];
      for (let x = tramos[k]; x < tramos[k + 1]; x++) {
        let mejor = 0, maximo = 0;
        for (let q = 0; q < suyos; q++, i += 4) {
          const p = w0 * sumas[i] + w1 * sumas[i + 1] + w2 * sumas[i + 2] + w3 * sumas[i + 3];
          if (p > maximo) { maximo = p; mejor = q; }
        }
        pixeles[salida + x] = colorDe[grupos[primero + mejor]];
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
const MEZCLA = 1; // en desenfocar(): un color que no puede ser (transparente, pero con algo de rojo)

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
 *
 * Lejos de los bordes, que es casi todo el mapa, los veinticinco píxeles que se
 * mezclarían son iguales, y el de en medio ya está bien: solo se busca dónde no.
 */
export function desenfocar(pixeles, ancho, alto) {
  const bytes = new Uint8Array(pixeles.buffer, pixeles.byteOffset, pixeles.byteLength);
  // Las filas ya desenfocadas de lado a lado, en un anillo de cinco: la fila y sale de las filas y - 2 … y + 2.
  // Así se puede escribir el resultado en el sitio: cuando se escribe la fila y, la y + 2 ya está en el anillo.
  // De cada una, en `lisos`, el color de los cinco píxeles que se mezclan en cada sitio, si es el mismo; si no, MEZCLA
  // (y la mezcla, en `anillo`).
  const anillo = Array.from({ length: 5 }, () => new Uint16Array(ancho * 4)), lisos = Array.from({ length: 5 }, () => new Uint32Array(ancho));
  const horizontal = (y, destino, liso) => {
    const fila = Math.min(alto - 1, Math.max(0, y)) * ancho;
    let previo = pixeles[fila + ancho - 2], iguales = 0; // cuántos seguidos son como el último mirado
    for (let x = -2; x < 2; x++) {
      const color = pixeles[fila + (x + ancho) % ancho];
      if (color === previo) iguales++; else { iguales = 1; previo = color; }
    }
    for (let x = 0; x < ancho; x++) {
      const color = pixeles[fila + (x + 2 < ancho ? x + 2 : x + 2 - ancho)];
      if (color === previo) iguales++; else { iguales = 1; previo = color; }
      if (iguales >= 5) { liso[x] = color; continue; }
      liso[x] = MEZCLA;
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
  for (let k = -2; k <= 1; k++) horizontal(k, anillo[(k + 5) % 5], lisos[(k + 5) % 5]);
  for (let y = 0; y < alto; y++) {
    horizontal(y + 2, anillo[(y + 2) % 5], lisos[(y + 2) % 5]);
    const orden = [(y + 3) % 5, (y + 4) % 5, y % 5, (y + 1) % 5, (y + 2) % 5];
    const [l0, l1, l2, l3, l4] = orden.map(k => lisos[k]);
    const salida = y * ancho * 4;
    for (let x = 0; x < ancho; x++) {
      const color = l2[x];
      if (color !== MEZCLA && l0[x] === color && l1[x] === color && l3[x] === color && l4[x] === color) continue; // ya está bien
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = 0; k < 5; k++) {
        const w = PESOS_DESENFOQUE[k], liso = lisos[orden[k]][x];
        if (liso === MEZCLA) {
          const f = anillo[orden[k]], j = x * 4;
          r += w * f[j]; g += w * f[j + 1]; b += w * f[j + 2]; a += w * f[j + 3];
        } else if (liso) { // cinco iguales: 16 veces el suyo (en memoria, y en el entero al revés: R, G, B, A)
          r += w * 16 * (liso & 255); g += w * 16 * (liso >>> 8 & 255); b += w * 16 * (liso >>> 16 & 255); a += w * 16 * (liso >>> 24);
        }
      }
      const j = salida + x * 4;
      if (!a) { bytes[j] = bytes[j + 1] = bytes[j + 2] = bytes[j + 3] = 0; continue; }
      // De multiplicado por la opacidad a RGBA normal (el de ImageData). Las sumas van multiplicadas por 16 × 16.
      bytes[j] = Math.min(255, Math.round(r * 255 / a));
      bytes[j + 1] = Math.min(255, Math.round(g * 255 / a));
      bytes[j + 2] = Math.min(255, Math.round(b * 255 / a));
      bytes[j + 3] = Math.round(a / 256);
    }
  }
  return pixeles;
}
