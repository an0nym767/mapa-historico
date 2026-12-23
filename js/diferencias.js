/**
 * Comparar textos: qué cambia de una versión a otra, palabra a palabra (para
 * enseñarlo), y juntar dos cambios hechos por separado sobre el mismo texto
 * cuando no tocan los mismos párrafos.
 *
 * Todo sale de alinear(): qué piezas (párrafos o palabras) de una lista siguen
 * en la otra, en el mismo orden (la subsecuencia común más larga).
 */

const MAXIMO = 4e6; // celdas de la tabla de alinear(); con más, el trozo se da por cambiado entero

/** Las líneas de un texto, cada una con su salto (en Markdown, un párrafo es una línea). */
const lineas = texto => texto.match(/[^\n]*\n|[^\n]+$/g) || [];
/** Palabras, espacios y signos, cada uno por su lado. */
const palabras = texto => texto.match(/\s+|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) || [];

/**
 * Las parejas [i, j] de piezas iguales de `a` y `b`, en orden: la subsecuencia
 * común más larga. El principio y el final iguales, que suelen ser casi todo,
 * se quitan antes.
 */
export function alinear(a, b) {
  const parejas = [];
  let desde = 0, finA = a.length, finB = b.length;
  while (desde < finA && desde < finB && a[desde] === b[desde]) parejas.push([desde, desde++]);
  const cola = [];
  while (finA > desde && finB > desde && a[finA - 1] === b[finB - 1]) cola.push([--finA, --finB]);
  const n = finA - desde, m = finB - desde;
  if (n && m && n * m <= MAXIMO) {
    // largo[i][j]: lo que tienen en común a[i…] y b[j…].
    const largo = new Uint32Array((n + 1) * (m + 1)), ancho = m + 1;
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        largo[i * ancho + j] = a[desde + i] === b[desde + j]
          ? largo[(i + 1) * ancho + j + 1] + 1
          : Math.max(largo[(i + 1) * ancho + j], largo[i * ancho + j + 1]);
      }
    }
    for (let i = 0, j = 0; i < n && j < m;) {
      if (a[desde + i] === b[desde + j]) parejas.push([desde + i++, desde + j++]);
      else if (largo[(i + 1) * ancho + j] >= largo[i * ancho + j + 1]) i++;
      else j++;
    }
  }
  return parejas.concat(cola.reverse());
}

/** Los tramos entre parejas: [desdeA, hastaA, desdeB, hastaB, igual]. */
function tramos(a, b) {
  const salida = [];
  let i = 0, j = 0;
  for (const [x, y] of [...alinear(a, b), [a.length, b.length]]) {
    if (x > i || y > j) salida.push([i, x, j, y, false]);
    if (x < a.length) salida.push([x, x + 1, y, y + 1, true]);
    [i, j] = [x + 1, y + 1];
  }
  return salida;
}

/**
 * Qué cambia de `antes` a `ahora`.
 * @returns {{tipo: 'igual'|'quitado'|'puesto', texto: string}[]} los trozos, en orden
 */
export function diferencias(antes, ahora) {
  const salida = [];
  const poner = (tipo, texto) => {
    if (!texto) return;
    const ultimo = salida[salida.length - 1];
    if (ultimo?.tipo === tipo) ultimo.texto += texto;
    else salida.push({ tipo, texto });
  };
  const comparar = (a, b, porPalabras) => {
    for (const [i0, i1, j0, j1, igual] of tramos(a, b)) {
      const quitado = a.slice(i0, i1).join(''), puesto = b.slice(j0, j1).join('');
      if (igual) poner('igual', quitado);
      else if (!porPalabras && quitado && puesto) comparar(palabras(quitado), palabras(puesto), true);
      else { poner('quitado', quitado); poner('puesto', puesto); }
    }
  };
  comparar(lineas(antes), lineas(ahora), false);
  return unir(salida);
}

/**
 * Entre dos cambios separados solo por un espacio o un signo, ese trocito se
 * da también por cambiado: «los ~~tres~~ __cuatro__ reyes» se lee mejor que un
 * salpicado de letras y espacios sueltos.
 */
function unir(trozos) {
  const salida = [];
  for (let k = 0; k < trozos.length; k++) {
    const t = trozos[k];
    const suelto = t.tipo === 'igual' && salida.length && k < trozos.length - 1 && t.texto.length < 3 && !t.texto.includes('\n');
    for (const tipo of suelto ? ['quitado', 'puesto'] : [t.tipo]) {
      // Seguidos, primero todo lo quitado y luego todo lo puesto.
      const [previo, ultimo] = [salida[salida.length - 2], salida[salida.length - 1]];
      if (ultimo?.tipo === tipo) ultimo.texto += t.texto;
      else if (tipo === 'quitado' && ultimo?.tipo === 'puesto') {
        if (previo?.tipo === 'quitado') previo.texto += t.texto;
        else salida.splice(salida.length - 1, 0, { tipo, texto: t.texto });
      } else salida.push({ tipo, texto: t.texto });
    }
  }
  return salida;
}

/**
 * Junta dos cambios hechos por separado sobre el mismo texto, párrafo a
 * párrafo: cada uno queda como lo dejó el que lo ha tocado. Donde los dos han
 * tocado el mismo párrafo (o dos seguidos) de forma distinta, hay que elegir.
 * @returns {{choques: {base, mio, suyo}[], mio: string, suyo: string}}  los párrafos en los que chocan, y el texto
 *   entero con lo mío o con lo suyo en ellos (sin choques, los dos son el mismo)
 */
export function fusionarTextos(base, mio, suyo) {
  if (mio === suyo || suyo === base) return { choques: [], mio, suyo: mio };
  if (mio === base) return { choques: [], mio: suyo, suyo };
  const [b, m, s] = [base, mio, suyo].map(t => lineas(t.endsWith('\n') ? t : `${t}\n`));
  const [aMio, aSuyo] = [m, s].map(otro => new Map(alinear(b, otro)));
  const piezas = [];
  let [i, j, k] = [0, 0, 0];
  for (let x = 0; x <= b.length; x++) {
    // El siguiente párrafo que está en los tres: lo de antes es un trozo que alguno ha cambiado.
    if (x < b.length && !(aMio.has(x) && aSuyo.has(x))) continue;
    const y = x < b.length ? aMio.get(x) : m.length, z = x < b.length ? aSuyo.get(x) : s.length;
    const trozo = { base: b.slice(i, x).join(''), mio: m.slice(j, y).join(''), suyo: s.slice(k, z).join('') };
    if (trozo.mio === trozo.base) piezas.push(trozo.suyo);
    else if (trozo.suyo === trozo.base || trozo.suyo === trozo.mio) piezas.push(trozo.mio);
    else piezas.push(trozo);
    if (x < b.length) piezas.push(b[x]);
    [i, j, k] = [x + 1, y + 1, z + 1];
  }
  const con = quien => {
    const junto = piezas.map(p => (typeof p === 'string' ? p : p[quien])).join('');
    return base.endsWith('\n') ? junto : junto.replace(/\n$/, '');
  };
  return { choques: piezas.filter(p => typeof p !== 'string'), mio: con('mio'), suyo: con('suyo') };
}
